import express from 'express';
import helmet from 'helmet';
import { Server } from 'socket.io';
import { createServer } from 'node:http';
import { randomBytes, randomUUID, createHash, createHmac, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import { pickupBranch, trackingBranches, products, categories, statuses, transitions } from '../shared/seed.mjs';
import { createStore } from './store.mjs';
import { demoPayments, verifyWorldlineWebhook } from './payments.mjs';

const derive = promisify(scrypt);
const username = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const branchId = z.enum(trackingBranches.map(({ id }) => id));
const menuPrice = z.number().int().min(1).max(50000);
const menuDetails = z.object({
  name: z.string().trim().min(2).max(100),
  category: z.enum(categories.map(({ id }) => id)),
  price: menuPrice,
  description: z.string().trim().max(300).optional(),
}).strict();
const rowStatus = z.enum(Object.keys(statuses));
const orderCode = z.string().regex(/^AP-[A-F0-9]{8}$/);
const day = z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const orderSchema = z.object({
  branchId,
  items: z.array(z.object({ productId: id, quantity: z.number().int().min(1).max(20), variant: z.string().max(60).optional() })).min(1).max(50),
  customer: z.object({
    name: z.string().trim().min(2).max(80),
    phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,22}$/).refine((value) => value.replace(/\D/g, '').length >= 7).optional(),
    email: z.email().max(120).optional(),
    note: z.string().trim().max(240).optional(),
  }),
  paymentMethod: z.literal('demo'),
  quotedTotal: z.number().int().min(1).optional(),
});
const credentialSchema = z.object({
  name: z.string().trim().min(2).max(80),
  role: z.enum(['admin', 'staff', 'terminal']),
  branchId: branchId.optional(),
  terminalId: id.optional(),
  active: z.boolean(),
});
const dayTime = new Intl.DateTimeFormat('en-IE', {
  timeZone: 'Europe/Dublin', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const invalid = (status, message) => Object.assign(new Error(message), { status });
const without = ({ passwordHash, ...user }) => user;
const branchIsVisible = (branch) => branch.visibleOnline ?? (branch.id === pickupBranch.id);
const branchSettings = (branch) => ({ ...branch, hours: branch.hours ?? {}, visibleOnline: branchIsVisible(branch) });
const publicBranch = ({ terminal, ...branch }) => branchSettings(branch);
const staffOrder = ({ trackToken, fingerprint, ...order }) => order;
const publicOrder = ({ customer, ...order }) => order;
const hash = (value) => createHash('sha256').update(value).digest('hex');

function collectionAt(branch, now) {
  if (!branch.collectionEnabled) throw invalid(409, 'Collection is paused at this branch.');
  const eta = new Date(now.getTime() + branch.leadMinutes * 60_000);
  if (Object.keys(branch.hours ?? {}).length) {
    const parts = (date) => Object.fromEntries(dayTime.formatToParts(date).map(({ type, value }) => [type, value]));
    const from = parts(now);
    const to = parts(eta);
    const shift = branch.hours[from.weekday];
    if (!shift || from.weekday !== to.weekday || `${from.hour}:${from.minute}` < shift.open || `${to.hour}:${to.minute}` >= shift.close) {
      throw invalid(409, 'Collection is closed at this branch for the selected collection window.');
    }
  }
  return eta.toISOString();
}

function forBranch(product, branch) {
  const rule = product.overrides?.[branch];
  return { ...product, price: rule?.price ?? product.price, available: rule?.available ?? true };
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt, 64)).toString('hex')}`;
}
async function verifyPassword(password, stored) {
  const [salt, digest] = stored.split(':');
  return timingSafeEqual(await derive(password, salt, 64), Buffer.from(digest, 'hex'));
}

export async function createPlatform(env = process.env) {
  const uri = env.MONGODB_URI;
  if (!uri && env.ALLOW_LOCAL_STORE !== '1') throw Error('Set MONGODB_URI or explicitly enable the local demo store.');
  if (uri && ((env.JWT_SECRET ?? '').length < 32 || (env.ADMIN_PASSWORD ?? '').length < 12)) {
    throw Error('MongoDB deployments require JWT_SECRET (32+ characters) and ADMIN_PASSWORD (12+).');
  }
  const store = await createStore({ uri, file: resolve(env.DATA_FILE || '.data/demo.json') });
  const app = express();
  const server = createServer(app);
  const localhost = !uri && env.ALLOW_LOCAL_STORE === '1';
  const origins = new Set([env.FRONTEND_ORIGIN, ...(localhost ? ['http://localhost:3000', 'http://127.0.0.1:3000'] : [])].filter(Boolean));
  const corsOrigin = (origin, callback) => callback(null, Boolean(origin && origins.has(origin)));
  const io = new Server(server, { cors: { origin: corsOrigin }, maxHttpBufferSize: 10_000 });
  const jwtKey = Buffer.from(env.JWT_SECRET || randomBytes(32));
  const adminName = username.parse(env.ADMIN_USERNAME || 'admin');

  for (const branch of trackingBranches) if (!(await store.get('branches', branch.id))) await store.insert('branches', branch);
  const knownBranches = () => Promise.all(trackingBranches.map(({ id }) => store.get('branches', id)));
  for (const product of products) {
    const current = await store.get('products', product.id);
    if (!current) {
      await store.insert('products', product);
    } else if (product.menuEdition && current.menuEdition !== product.menuEdition && !current.deletedAt) {
      const { id, image, overrides, ...publishedDetails } = product;
      await store.update('products', id, {}, publishedDetails);
    }
  }
  if (!(await store.get('users', 'bootstrap'))) {
    await store.insert('users', {
      id: 'bootstrap', username: adminName, name: 'Restaurant Admin', role: 'admin', active: true,
      passwordHash: await hashPassword(env.ADMIN_PASSWORD || 'angelo-demo-2026'),
    });
  }
  const dummyHash = await hashPassword(randomUUID());
  if (localhost) {
    for (const branch of trackingBranches) {
      const terminalUser = `terminal-${branch.id}`;
      if (!(await store.get('users', terminalUser))) await store.insert('users', {
        id: terminalUser, username: branch.id, name: branch.terminal, role: 'terminal', active: true,
        branchId: branch.id, terminalId: branch.terminal, passwordHash: await hashPassword('angelo-demo-2026'),
      });
    }
  }

  const throttles = new Map();
  function rateLimit(max, windowMs, scope) {
    return (req, res, next) => {
      const now = Date.now();
      const key = `${scope ?? req.path}:${req.ip}`;
      if (throttles.size > 10_000) {
        for (const [stored, entry] of throttles) if (entry.until < now) throttles.delete(stored);
        if (throttles.size > 10_000) return res.status(429).json({ error: 'Too many requests. Try again shortly.' });
      }
      let entry = throttles.get(key);
      if (!entry || entry.until < now) {
        entry = { count: 0, until: now + windowMs };
        throttles.set(key, entry);
      }
      if (++entry.count > max) return res.status(429).json({ error: 'Too many attempts. Try again shortly.' });
      next();
    };
  }

  async function sessionUser(token) {
    try {
      const { payload } = await jwtVerify(token ?? '', jwtKey, { issuer: 'angelos-demo', audience: 'angelos-ops', algorithms: ['HS256'] });
      const current = await store.get('users', payload.sub);
      if (!current?.active || (current.role !== 'admin' && !branchId.safeParse(current.branchId).success)) return null;
      if (current.role === 'terminal') {
        const branch = await store.get('branches', current.branchId);
        if (!branch || branch.terminal !== current.terminalId) return null;
      }
      return { ...current, expiresAt: payload.exp };
    } catch {
      return null;
    }
  }

  async function requireOps(req, _res, next) {
    req.operator = await sessionUser(req.get('authorization')?.replace(/^Bearer /, ''));
    if (!req.operator) throw invalid(401, 'Sign in to continue.');
    next();
  }

  function adminOnly(req, _res, next) {
    if (req.operator.role !== 'admin') throw invalid(403, 'Administrator access is required.');
    next();
  }

  app.disable('x-powered-by');
  if (env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  const endpoint = (value) => {
    if (!value) return [];
    const url = new URL(value);
    return [url.origin, `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}`];
  };
  app.use(helmet({
    strictTransportSecurity: localhost ? false : undefined,
    contentSecurityPolicy: { directives: {
      scriptSrc: ["'self'", "'unsafe-inline'"],
      connectSrc: ["'self'", ...endpoint(env.NEXT_PUBLIC_API_ORIGIN), ...endpoint(env.NEXT_PUBLIC_SOCKET_URL)],
      frameSrc: ['https://www.google.com/maps/embed', 'https://www.google.com/maps'],
      upgradeInsecureRequests: localhost ? null : [],
    } },
  }));
  app.use((req, res, next) => {
    const origin = req.get('origin');
    res.vary('Origin');
    if (origin && origins.has(origin)) res.set('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS' && origin && origins.has(origin)) {
      res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      return res.sendStatus(204);
    }
    next();
  });
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.post('/api/payments/worldline/webhook', express.raw({ type: 'application/json', limit: '64kb' }), async (req, res) => {
    const keyId = env.WORLDLINE_WEBHOOK_KEY_ID;
    const secret = env.WORLDLINE_WEBHOOK_SECRET;
    if (!keyId || !secret) return res.sendStatus(404);
    if (!verifyWorldlineWebhook(req.body, req.headers, { keyId, secret })) return res.sendStatus(401);
    if (!req.body.length) return res.sendStatus(204);
    let payload;
    try { payload = JSON.parse(req.body.toString('utf8')); }
    catch { throw invalid(400, 'Invalid webhook body.'); }
    const event = z.object({ type: z.string().max(100), payment: z.object({ id: z.string().max(100) }) }).safeParse(payload);
    if (!event.success) return res.sendStatus(204);
    const { type, payment } = event.data;
    await store.insert('payment_events', { id: hash(`${payment.id}:${type}`), type, providerPaymentId: payment.id, receivedAt: new Date().toISOString() });
    return res.sendStatus(204);
  });
  app.use(express.json({ limit: '64kb' }));
  app.get('/api/health', (_req, res) => res.json({ status: 'ok', storage: uri ? 'mongodb' : 'local', payment: 'demo' }));
  app.get('/api/catalog', async (req, res) => {
    const requested = branchId.optional().parse(req.query.branch);
    const branches = (await knownBranches()).filter(branchIsVisible);
    const selected = branches.find(({ id }) => id === requested) ?? branches[0];
    res.json({
      branches: branches.map(publicBranch),
      branchId: selected?.id ?? null,
      products: (await store.find('products')).filter((product) => !product.deletedAt).map((product) => {
        const { overrides, ...publicProduct } = forBranch(product, selected?.id);
        return publicProduct;
      }),
      categories,
    });
  });

  function broadcast(order) {
    io.to('ops:all').to(`ops:${order.branchId}`).emit('orders:changed', { code: order.code, status: order.status, branchId: order.branchId });
    io.to(`tracking:${order.trackToken}`).emit('order:status', publicOrder(staffOrder(order)));
  }

  const checkoutToken = ({ id, fingerprint }) => createHmac('sha256', jwtKey)
    .update(`checkout:${id}:${fingerprint}`).digest('base64url');

  function paymentStep(checkout) {
    return {
      checkoutId: checkout.id, paymentToken: checkoutToken(checkout),
      total: checkout.total, branchId: checkout.input.branchId, mode: 'demo',
    };
  }

  async function orderableBranch(id) {
    const branch = await store.get('branches', id);
    if (!branch || !branchIsVisible(branch)) throw invalid(409, 'This pickup location is no longer available online. Choose another location.');
    return branch;
  }

  async function priceCheckout(input) {
    const branch = await orderableBranch(input.branchId);
    const now = new Date();
    const eta = collectionAt(branch, now);
    const items = new Map();
    for (const requested of input.items) {
      const stored = await store.get('products', requested.productId);
      const product = stored && !stored.deletedAt && forBranch(stored, branch.id);
      if (!product?.available) throw invalid(409, 'An item in the bag is unavailable. Refresh the menu and try again.');
      if (product.variants.length ? !product.variants.includes(requested.variant) : requested.variant !== undefined) {
        throw invalid(400, `Choose a listed option for ${product.name}.`);
      }
      const itemKey = `${product.id}:${requested.variant ?? ''}`;
      const quantity = (items.get(itemKey)?.quantity ?? 0) + requested.quantity;
      if (quantity > 20) throw invalid(400, 'Order up to 20 of each menu item.');
      items.set(itemKey, {
        productId: product.id, name: product.name, unitPrice: product.price, category: product.category,
        variant: requested.variant, quantity,
      });
    }
    const lines = [...items.values()];
    const total = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
    if (input.quotedTotal !== undefined && input.quotedTotal !== total) throw invalid(409, 'Menu prices changed. Refresh your bag total and try again.');
    return { branch, now, eta, lines, total };
  }

  app.post('/api/orders', rateLimit(45, 60000), async (req, res) => {
    const key = z.uuid().parse(req.get('idempotency-key'));
    const input = orderSchema.parse(req.body);
    const fingerprint = hash(JSON.stringify(input));
    let checkout = await store.get('checkouts', key);
    if (!checkout) {
      const { total } = await priceCheckout(input);
      checkout = {
        id: key, fingerprint, input: { ...input, quotedTotal: total }, total,
        expiresAt: new Date(Date.now() + 15 * 60_000),
      };
      if (await store.insert('checkouts', checkout)) return res.status(201).json(paymentStep(checkout));
      checkout = await store.get('checkouts', key);
    }
    if (!checkout || checkout.fingerprint !== fingerprint) throw invalid(409, 'This checkout identifier belongs to a different order.');
    if (new Date(checkout.expiresAt).getTime() <= Date.now()) throw invalid(410, 'This checkout expired. Restart checkout to continue.');
    await orderableBranch(input.branchId);
    res.json(paymentStep(checkout));
  });

  app.post('/api/checkout/:checkoutId/payment', rateLimit(45, 60000, '/checkout/payment'), async (req, res) => {
    const key = z.uuid().parse(req.params.checkoutId);
    const supplied = req.get('authorization')?.replace(/^Bearer /, '');
    const checkout = await store.get('checkouts', key);
    const proof = checkout && checkoutToken(checkout);
    if (!proof || !supplied || !/^[A-Za-z0-9_-]{43}$/.test(supplied) ||
        !timingSafeEqual(Buffer.from(supplied), Buffer.from(proof))) {
      throw invalid(404, 'This payment session could not be found.');
    }
    const prior = await store.get('orders', key);
    if (prior) return res.json({ order: publicOrder(staffOrder(prior)), trackingToken: prior.trackToken });
    if (new Date(checkout.expiresAt).getTime() <= Date.now()) throw invalid(410, 'This checkout expired. Restart checkout to continue.');
    const { outcome } = z.object({ outcome: z.enum(['approved', 'declined']) }).strict().parse(req.body);
    const { input, fingerprint } = checkout;
    const { branch, now, eta, lines, total } = await priceCheckout(input);
    const payment = await demoPayments.authorize({ orderId: key, outcome });
    if (!payment) throw invalid(402, 'The test payment was declined. You can try again.');
    const createdAt = now.toISOString();
    const order = {
      id: key, code: `AP-${randomBytes(4).toString('hex').toUpperCase()}`, branchId: branch.id,
      fingerprint, trackToken: randomBytes(24).toString('base64url'), customer: input.customer,
      items: lines, total, payment, createdAt, collectionAt: eta, status: 'new', history: [{ status: 'new', at: createdAt }],
    };
    for (let attempt = 0; attempt < 4; attempt++) {
      if (await store.insert('orders', order)) {
        broadcast(order);
        return res.status(201).json({ order: publicOrder(staffOrder(order)), trackingToken: order.trackToken });
      }
      const duplicate = await store.get('orders', key);
      if (duplicate) {
        if (duplicate.fingerprint !== fingerprint) throw invalid(409, 'This checkout identifier belongs to a different order.');
        return res.json({ order: publicOrder(staffOrder(duplicate)), trackingToken: duplicate.trackToken });
      }
      order.code = `AP-${randomBytes(4).toString('hex').toUpperCase()}`;
    }
    throw invalid(503, 'Could not create an order reference. Please retry.');
  });

  async function findTracking(code, token) {
    if (!orderCode.safeParse(code).success || typeof token !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
    const [order] = await store.find('orders', { code, trackToken: token }, 1);
    return order;
  }
  app.get('/api/tracking/:code', async (req, res) => {
    const order = await findTracking(req.params.code, req.get('authorization')?.replace(/^Bearer /, ''));
    if (!order) throw invalid(404, 'This tracking link could not be found.');
    res.json(publicOrder(staffOrder(order)));
  });

  app.post('/api/session', rateLimit(15, 60000), async (req, res) => {
    const input = z.object({ username, password: z.string().max(200) }).parse(req.body);
    const [user] = await store.find('users', { username: input.username }, 1);
    if (!(await verifyPassword(input.password, user?.passwordHash ?? dummyHash)) || !user?.active) {
      throw invalid(401, 'Check your username and password.');
    }
    if (user.role !== 'admin' && !branchId.safeParse(user.branchId).success) throw invalid(403, 'This account needs a pickup location assignment.');
    if (user.role === 'terminal') {
      const branch = await store.get('branches', user.branchId);
      if (branch?.terminal !== user.terminalId) throw invalid(403, 'This terminal is no longer assigned.');
    }
    const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(user.id)
      .setIssuer('angelos-demo').setAudience('angelos-ops').setIssuedAt().setExpirationTime('8h').sign(jwtKey);
    res.json({ token, user: without(user) });
  });
  app.get('/api/session', requireOps, (req, res) => res.json(without(req.operator)));
  app.get('/api/ops/branches', requireOps, async (req, res) => {
    const branches = req.operator.role === 'admin' ? await knownBranches() : [await store.get('branches', req.operator.branchId)];
    res.json(branches.map(branchSettings));
  });
  app.get('/api/ops/orders', requireOps, async (req, res) => {
    const filter = branchId.optional().parse(req.query.branch);
    if (req.operator.role !== 'admin' && filter && filter !== req.operator.branchId) throw invalid(403, 'This queue belongs to another branch.');
    const branch = req.operator.role === 'admin' ? filter : req.operator.branchId;
    res.json((await store.find('orders', branch ? { branchId: branch } : {}, 500)).map(staffOrder));
  });
  app.patch('/api/ops/orders/:orderId', requireOps, async (req, res) => {
    const { status } = z.object({ status: rowStatus }).parse(req.body);
    const order = await store.get('orders', id.parse(req.params.orderId));
    if (!order || (req.operator.role !== 'admin' && req.operator.branchId !== order.branchId)) throw invalid(404, 'Order not found.');
    if (order.status === status) return res.json(staffOrder(order));
    if (!transitions[order.status].includes(status)) throw invalid(409, 'This order cannot move to that status. Refresh the queue.');
    const updated = await store.update('orders', order.id, { status: order.status }, {
      status, history: [...order.history, { status, at: new Date().toISOString() }],
    });
    if (!updated) throw invalid(409, 'This order was just updated. Refresh the queue.');
    broadcast(updated);
    res.json(staffOrder(updated));
  });

  app.get('/api/ops/products', requireOps, adminOnly, async (_req, res) => {
    res.json((await store.find('products')).filter((product) => !product.deletedAt));
  });
  app.post('/api/ops/products', requireOps, adminOnly, async (req, res) => {
    const details = menuDetails.parse(req.body);
    const product = {
      id: randomUUID(),
      ...details,
      image: '/images/wings.png',
      allergens: null,
      variants: [],
      overrides: {},
    };
    if (!await store.insert('products', product)) throw invalid(409, 'Could not add this menu item. Please try again.');
    io.emit('catalog:changed');
    res.status(201).json(product);
  });
  app.patch('/api/ops/products/:productId/details', requireOps, adminOnly, async (req, res) => {
    const details = menuDetails.parse(req.body);
    const current = await store.get('products', id.parse(req.params.productId));
    if (!current || current.deletedAt) throw invalid(404, 'Menu item not found.');
    const result = await store.update('products', current.id, {}, details);
    io.emit('catalog:changed');
    res.json(result);
  });
  app.delete('/api/ops/products/:productId', requireOps, adminOnly, async (req, res) => {
    const current = await store.get('products', id.parse(req.params.productId));
    if (!current || current.deletedAt) throw invalid(404, 'Menu item not found.');
    await store.update('products', current.id, {}, { deletedAt: new Date().toISOString() });
    io.emit('catalog:changed');
    res.json({ deleted: true });
  });
  app.patch('/api/ops/products/:productId', requireOps, adminOnly, async (req, res) => {
    const change = z.object({ branchId, available: z.boolean(), price: menuPrice.optional() }).parse(req.body);
    const current = await store.get('products', id.parse(req.params.productId));
    if (!current || current.deletedAt) throw invalid(404, 'Menu item not found.');
    const rule = { available: change.available, ...(change.price === undefined ? {} : { price: change.price }) };
    const result = await store.update('products', current.id, {}, { [`overrides.${change.branchId}`]: rule });
    io.emit('catalog:changed');
    res.json(result);
  });
  app.patch('/api/ops/branches/:branchId', requireOps, adminOnly, async (req, res) => {
    const selected = branchId.parse(req.params.branchId);
    const options = z.object({
      name: z.string().trim().min(2).max(80), address: z.string().trim().min(5).max(200),
      terminal: id, collectionEnabled: z.boolean(), leadMinutes: z.number().int().min(5).max(180),
      hours: z.partialRecord(day, z.object({ open: time, close: time }).refine(({ open, close }) => open < close)),
    }).parse(req.body);
    const updated = await store.update('branches', selected, {}, options);
    io.to(`terminal:${selected}`).disconnectSockets(true);
    io.emit('catalog:changed');
    res.json(branchSettings(updated));
  });
  app.patch('/api/ops/branches/:branchId/visibility', requireOps, adminOnly, async (req, res) => {
    const selected = branchId.parse(req.params.branchId);
    const { visibleOnline } = z.object({ visibleOnline: z.boolean() }).strict().parse(req.body);
    const updated = await store.update('branches', selected, {}, { visibleOnline });
    io.emit('catalog:changed');
    res.json(branchSettings(updated));
  });
  app.get('/api/ops/staff', requireOps, adminOnly, async (_req, res) => res.json((await store.find('users')).map(without)));
  app.post('/api/ops/staff', requireOps, adminOnly, async (req, res) => {
    const { username: handle, password, ...user } = credentialSchema.extend({
      username, password: z.string().min(12).max(200),
    }).parse(req.body);
    await validateStaff(user);
    const record = { id: randomUUID(), username: handle, ...user, passwordHash: await hashPassword(password) };
    if (!(await store.insert('users', record))) throw invalid(409, 'This username is already taken.');
    res.status(201).json(without(record));
  });
  async function validateStaff(user) {
    if (user.role !== 'admin' && !user.branchId) throw invalid(400, 'Select a staff branch.');
    if (user.role === 'terminal') {
      const branch = await store.get('branches', user.branchId);
      if (branch?.terminal !== user.terminalId) throw invalid(400, 'Use the terminal ID assigned to this branch.');
    }
  }
  app.patch('/api/ops/staff/:userId', requireOps, adminOnly, async (req, res) => {
    const selected = id.parse(req.params.userId);
    if (selected === 'bootstrap' || selected === req.operator.id) throw invalid(409, 'This administrator account is managed through deployment configuration.');
    const { password, ...user } = credentialSchema.extend({ password: z.string().min(12).max(200).optional() }).parse(req.body);
    if (user.active) await validateStaff(user);
    const revised = await store.update('users', selected, {}, {
      ...user, branchId: user.branchId ?? null, terminalId: user.terminalId ?? null,
      ...(password ? { passwordHash: await hashPassword(password) } : {}),
    });
    if (!revised) throw invalid(404, 'Staff account not found.');
    io.to(`user:${selected}`).disconnectSockets(true);
    res.json(without(revised));
  });

  io.use(async (socket, next) => {
    try {
      const auth = socket.handshake.auth;
      const user = await sessionUser(auth.token);
      if (user) socket.data.operator = without(user);
      else if (auth.code && auth.trackingToken) {
        const order = await findTracking(auth.code, auth.trackingToken);
        if (order) socket.data.trackToken = order.trackToken;
        else throw Error('Invalid tracking link.');
      } else if (auth.token) throw Error('Sign in to continue.');
      next();
    } catch (error) {
      next(error);
    }
  });
  io.on('connection', async (socket) => {
    const user = socket.data.operator;
    if (user) {
      await socket.join([`user:${user.id}`, user.role === 'admin' ? 'ops:all' : `ops:${user.branchId}`]);
      if (user.role === 'terminal') await socket.join(`terminal:${user.branchId}`);
      const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, user.expiresAt * 1000 - Date.now()));
      socket.on('disconnect', () => clearTimeout(expiry));
    }
    if (socket.data.trackToken) await socket.join(`tracking:${socket.data.trackToken}`);
    socket.emit('session:ready');
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  if (existsSync(resolve('out/index.html'))) {
    app.use(express.static(resolve('out')));
    app.use((_req, res) => res.status(404).sendFile(resolve('out/404.html')));
  }
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues.map((issue) => issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message).join(' · ') });
    if (error.status && error.status < 500) return res.status(error.status).json({ error: error.message });
    console.error('Request error', error.name, error.code ?? '');
    res.status(error.status ?? 500).json({ error: error.status ? error.message : 'Something went wrong. Please retry.' });
  });
  return { server, async close() { await io.close(); await store.close(); } };
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const platform = await createPlatform();
  const port = Number(process.env.PORT || 4000);
  const host = process.env.BIND_HOST || (process.env.ALLOW_LOCAL_STORE === '1' && !process.env.MONGODB_URI ? '127.0.0.1' : '0.0.0.0');
  platform.server.listen(port, host, () => console.log(`Angelo’s API and built website at http://${host}:${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => platform.close());
}
