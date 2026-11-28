import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { randomBytes, randomUUID, createHmac } from 'node:crypto';
import { io } from 'socket.io-client';
import { createPlatform } from './index.mjs';
import { createStore } from './store.mjs';
import { menuEdition, products, trackingBranches } from '../shared/seed.mjs';

let folder, platform, address, auth;
const secret = 'fixture-webhook-key';
const testUri = process.env.TEST_MONGODB_URI;
const { visibleOnline: _visibility, ...oldBranch } = trackingBranches.find(({ id }) => id === 'ardkeen');
const oldOrder = { id: randomUUID(), branchId: oldBranch.id, code: `AP-${randomBytes(4).toString('hex').toUpperCase()}`, trackToken: randomBytes(24).toString('base64url'), status: 'completed', createdAt: new Date().toISOString() };
const environment = {
  ALLOW_LOCAL_STORE: '1', WORLDLINE_WEBHOOK_KEY_ID: 'fixture', WORLDLINE_WEBHOOK_SECRET: secret,
  ADMIN_PASSWORD: 'angelo-demo-2026', JWT_SECRET: 'integration-test-jwt-secret-32-characters',
};
before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'angelos-test-'));
  environment.DATA_FILE = join(folder, 'data.json');
  if (testUri) environment.MONGODB_URI = testUri;
  const store = await createStore({ uri: testUri, file: environment.DATA_FILE });
  try {
    await store.insert('branches', oldBranch);
    await store.insert('orders', oldOrder);
    const margherita = products.find(({ id }) => id === 'roman-margherita');
    await store.insert('products', {
      ...margherita, price: 690, menuEdition: 'older-menu', description: 'Old menu text',
      overrides: { phoenix: { available: false } },
    });
    const pepperoni = products.find(({ id }) => id === 'roman-pepperoni');
    await store.insert('products', { ...pepperoni, description: 'Updated in the dashboard' });
  } finally {
    await store.close();
  }
  platform = await createPlatform(environment);
  platform.server.listen(0, '127.0.0.1');
  await once(platform.server, 'listening');
  address = `http://127.0.0.1:${platform.server.address().port}`;
  auth = { admin: await login('admin', 'angelo-demo-2026') };
  const username = `test-phoenix-${randomUUID().slice(0, 8)}`;
  const result = await call('/ops/staff', {
    method: 'POST', token: auth.admin,
    data: { username, name: 'Test terminal', password: 'test-terminal-password', role: 'terminal', branchId: 'phoenix', terminalId: 'DX-PHOENIX-01', active: true },
  });
  assert.equal(result.status, 201);
  auth.phoenix = await login(username, 'test-terminal-password');
});
after(async () => {
  await platform?.close();
  if (folder) await rm(folder, { recursive: true, force: true });
});

async function call(path, { method = 'GET', data, token, key } = {}) {
  const headers = {};
  if (data) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (key) headers['Idempotency-Key'] = key;
  const response = await fetch(`${address}/api${path}`, { method, headers, body: data ? JSON.stringify(data) : undefined });
  return { status: response.status, data: await response.json() };
}
async function login(username, password) {
  const result = await call('/session', { method: 'POST', data: { username, password } });
  assert.equal(result.status, 200);
  return result.data.token;
}
async function connect(authArgs) {
  const socket = io(address, { auth: authArgs, transports: ['websocket'], forceNew: true });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('Socket session did not become ready')), 4000);
    socket.once('session:ready', () => { clearTimeout(timeout); resolve(); });
    socket.once('connect_error', (error) => { clearTimeout(timeout); reject(error); });
  });
  return socket;
}
function nextEvent(socket, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(`No ${event} event`)), 4000);
    socket.once(event, (data) => { clearTimeout(timer); resolve(data); });
  });
}
const checkout = (branchId) => ({
  branchId, items: [{ productId: 'slices-margherita', quantity: 2, unitPrice: 1 }],
  customer: { name: 'Test Customer', phone: '087 000 0000' }, paymentMethod: 'demo',
});

async function placeOrder({ data, key }) {
  const start = await call('/orders', { method: 'POST', data, key });
  if (start.status !== 200 && start.status !== 201) return start;
  return call(`/checkout/${start.data.checkoutId}/payment`, {
    method: 'POST', token: start.data.paymentToken, data: { outcome: 'approved' },
  });
}

test('published menu seed references local images', async () => {
  assert.equal(products.length, 40);
  for (const product of products) await access(join('public', product.image));
});

test('the PDF menu updates existing products while preserving branch overrides and later admin edits', async () => {
  const result = await call('/catalog');
  const find = (id) => result.data.products.find((product) => product.id === id);
  const margherita = find('roman-margherita');
  assert.equal(margherita.price, 890);
  assert.equal(margherita.available, false);
  assert.equal(margherita.menuEdition, menuEdition);
  assert.match(margherita.description, /Grana Padano/);
  assert.equal(find('roman-pepperoni').description, 'Updated in the dashboard');
  assert.equal(find('slices-good-fella').price, 650);
  assert.equal(find('roman-good-fella').price, 1290);
  assert.deepEqual(find('dip-garlic').allergens, [3, 7]);
  assert.deepEqual(find('dip-pesto-mayo').allergens, [3, 7, 8]);
  assert.equal(find('slices-marinara-7').allergens, null);
  assert.deepEqual(find('water').variants, ['Still', 'Sparkling']);
});

test('Phoenix orders charge server prices and synchronize tracking', async (context) => {
  const phoenix = await connect({ token: auth.phoenix });
  context.after(() => phoenix.disconnect());
  const seenPhoenix = [];
  phoenix.on('orders:changed', (event) => seenPhoenix.push(event.code));
  const phoenixEvent = nextEvent(phoenix, 'orders:changed');
  const key = randomUUID();
  const [initial, retry] = await Promise.all([
    placeOrder({ data: checkout('phoenix'), key }),
    placeOrder({ data: checkout('phoenix'), key }),
  ]);
  assert.deepEqual([initial.status, retry.status].sort(), [200, 201]);
  assert.equal(initial.data.order.code, retry.data.order.code);
  assert.equal(initial.data.trackingToken, retry.data.trackingToken);
  assert.equal(initial.data.order.branchId, 'phoenix');
  assert.equal(initial.data.order.total, 980);
  assert.equal(initial.data.order.customer, undefined);
  assert.equal(initial.data.order.trackToken, undefined);
  assert.equal((await phoenixEvent).code, initial.data.order.code);
  assert.deepEqual(seenPhoenix, [initial.data.order.code]);
  const conflict = await placeOrder({ data: { ...checkout('phoenix'), customer: { name: 'Different Customer' } }, key });
  assert.equal(conflict.status, 409);
  assert.equal((await call(`/tracking/${initial.data.order.code}`)).status, 404);

  const tracking = await connect({ code: initial.data.order.code, trackingToken: initial.data.trackingToken });
  context.after(() => tracking.disconnect());
  const path = `/ops/orders/${initial.data.order.id}`;
  assert.equal((await call(path, { method: 'PATCH', token: auth.phoenix, data: { status: 'ready' } })).status, 409);
  for (const status of ['accepted', 'preparing', 'ready', 'completed']) {
    const event = nextEvent(tracking, 'order:status');
    assert.equal((await call(path, { method: 'PATCH', token: auth.phoenix, data: { status } })).status, 200);
    assert.equal((await event).status, status);
  }
  const tracked = await call(`/tracking/${initial.data.order.code}`, { token: initial.data.trackingToken });
  assert.equal(tracked.data.status, 'completed');
  assert.equal(tracked.data.history.length, 5);
  if (!testUri) {
    const disk = JSON.parse(await readFile(environment.DATA_FILE, 'utf8'));
    assert.equal(disk.orders[key].status, 'completed');
  }
});

test('admins can show and hide a shop without affecting previously paid orders', async (context) => {
  const catalog = await call('/catalog');
  assert.deepEqual(catalog.data.branches.map(({ id }) => id), ['phoenix']);
  assert.equal((await call('/catalog?branch=ardkeen')).data.branchId, 'phoenix');
  const settings = await call('/ops/branches', { token: auth.admin });
  assert.deepEqual(settings.data.map(({ id, visibleOnline }) => [id, visibleOnline]), [['phoenix', true], ['ardkeen', false]]);
  assert.equal((await call('/ops/orders?branch=ardkeen', { token: auth.phoenix })).status, 403);
  assert.equal((await call('/ops/orders?branch=ardkeen', { token: auth.admin })).data.some(({ id }) => id === oldOrder.id), true);
  assert.equal((await call(`/tracking/${oldOrder.code}`, { token: oldOrder.trackToken })).data.branchId, oldBranch.id);
  assert.equal((await placeOrder({ data: checkout('ardkeen'), key: randomUUID() })).status, 409);
  const path = '/ops/branches/ardkeen/visibility';
  const toggle = (visibleOnline, token = auth.admin) => call(path, { method: 'PATCH', token, data: { visibleOnline } });
  assert.equal((await toggle(true, auth.phoenix)).status, 403);
  const guest = await connect({});
  context.after(() => guest.disconnect());
  const changed = nextEvent(guest, 'catalog:changed');
  assert.equal((await toggle(true)).data.visibleOnline, true);
  await changed;
  const active = await call('/catalog?branch=ardkeen');
  assert.equal(active.data.branchId, 'ardkeen');
  assert.deepEqual(active.data.branches.map(({ id }) => id), ['phoenix', 'ardkeen']);
  const paid = await placeOrder({ data: checkout('ardkeen'), key: randomUUID() });
  assert.equal(paid.status, 201);
  assert.equal(paid.data.order.branchId, 'ardkeen');
  const pendingKey = randomUUID();
  const start = await call('/orders', { method: 'POST', data: checkout('ardkeen'), key: pendingKey });
  assert.equal(start.status, 201);
  assert.equal((await toggle(false)).data.visibleOnline, false);
  assert.equal((await call('/orders', { method: 'POST', data: checkout('ardkeen'), key: pendingKey })).status, 409);
  const payment = await call(`/checkout/${start.data.checkoutId}/payment`, { method: 'POST', token: start.data.paymentToken, data: { outcome: 'approved' } });
  assert.equal(payment.status, 409);
  assert.match(payment.data.error, /no longer available online/);
  assert.equal((await call(`/tracking/${paid.data.order.code}`, { token: paid.data.trackingToken })).status, 200);
  assert.equal((await call('/ops/branches/phoenix/visibility', { method: 'PATCH', token: auth.admin, data: { visibleOnline: false } })).status, 200);
  const closed = await call('/catalog');
  assert.deepEqual(closed.data.branches, []);
  assert.equal(closed.data.branchId, null);
  assert.equal((await placeOrder({ data: checkout('phoenix'), key: randomUUID() })).status, 409);
  assert.equal((await call('/ops/branches/phoenix/visibility', { method: 'PATCH', token: auth.admin, data: { visibleOnline: true } })).status, 200);
});

test('branch menu, pricing, collection and staff controls apply on the server', async () => {
  const route = '/ops/products/slices-margherita';
  const setting = { branchId: 'phoenix', available: false, price: 525 };
  assert.equal((await call(route, { method: 'PATCH', token: auth.phoenix, data: setting })).status, 403);
  assert.equal((await call(route, { method: 'PATCH', token: auth.admin, data: setting })).status, 200);
  assert.equal((await placeOrder({ data: checkout('phoenix'), key: randomUUID() })).status, 409);
  await call(route, { method: 'PATCH', token: auth.admin, data: { ...setting, available: true } });
  const phoenix = await call('/catalog?branch=phoenix');
  assert.equal(phoenix.data.products.find(({ id }) => id === 'slices-margherita').price, 525);
  const setup = (await call('/ops/branches', { token: auth.admin })).data.find(({ id }) => id === 'phoenix');
  await call('/ops/branches/phoenix', { method: 'PATCH', token: auth.admin, data: { ...setup, collectionEnabled: false } });
  assert.equal((await placeOrder({ data: checkout('phoenix'), key: randomUUID() })).status, 409);
  await call('/ops/branches/phoenix', { method: 'PATCH', token: auth.admin, data: setup });
  await call(route, { method: 'PATCH', token: auth.admin, data: { branchId: 'phoenix', available: true } });
});

test('only admins can create, edit or delete menu items and guest checkout remains public', async () => {
  const username = `staff-${randomUUID().slice(0, 8)}`;
  const staff = await call('/ops/staff', {
    method: 'POST', token: auth.admin,
    data: { username, name: 'Test staff', password: 'test-staff-password', role: 'staff', branchId: 'phoenix', active: true },
  });
  assert.equal(staff.status, 201);
  const staffToken = await login(username, 'test-staff-password');
  const menuRoute = '/ops/products';
  const seededRoute = `${menuRoute}/slices-margherita`;
  const newItem = { name: 'Test Garlic Dip', category: 'dips', price: 150 };
  for (const token of [undefined, staffToken, auth.phoenix]) {
    const status = token ? 403 : 401;
    assert.equal((await call(menuRoute, { token })).status, status);
    assert.equal((await call(menuRoute, { method: 'POST', token, data: newItem })).status, status);
    assert.equal((await call(`${seededRoute}/details`, { method: 'PATCH', token, data: newItem })).status, status);
    assert.equal((await call(seededRoute, { method: 'PATCH', token, data: { branchId: 'phoenix', available: false } })).status, status);
    assert.equal((await call(seededRoute, { method: 'DELETE', token })).status, status);
  }
  assert.equal((await call(menuRoute, { method: 'POST', token: auth.admin, data: { ...newItem, price: 0 } })).status, 400);
  const created = await call(menuRoute, { method: 'POST', token: auth.admin, data: newItem });
  assert.equal(created.status, 201);
  const productId = created.data.id;
  assert.ok(productId);
  assert.equal((await call(menuRoute, { token: auth.admin })).data.some(({ id }) => id === productId), true);
  const storefront = await call('/catalog');
  const item = storefront.data.products.find(({ id }) => id === productId);
  assert.deepEqual({ name: item.name, category: item.category, price: item.price }, newItem);
  assert.equal(item.available, true);
  const route = `${menuRoute}/${productId}`;
  const details = { ...newItem, name: 'Test Roasted Garlic Dip', price: 175 };
  const changed = await call(`${route}/details`, { method: 'PATCH', token: auth.admin, data: details });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.name, details.name);

  const guest = { ...checkout('phoenix'), items: [{ productId, quantity: 1 }], customer: { name: 'Guest Customer' } };
  const order = await placeOrder({ data: guest, key: randomUUID() });
  assert.equal(order.status, 201);
  assert.equal(order.data.order.items[0].name, details.name);
  assert.equal(order.data.order.items[0].unitPrice, details.price);
  assert.equal((await call(route, { method: 'DELETE', token: auth.admin })).status, 200);
  const catalog = await call('/catalog');
  assert.equal(catalog.data.products.some(({ id }) => id === productId), false);
  assert.equal((await placeOrder({ data: guest, key: randomUUID() })).status, 409);
  const tracking = await call(`/tracking/${order.data.order.code}`, { token: order.data.trackingToken });
  assert.equal(tracking.data.items[0].name, details.name);
});

test('payment must succeed before creating an order or issuing a pickup reference', async () => {
  const key = randomUUID();
  const start = await call('/orders', { method: 'POST', data: { ...checkout('phoenix'), items: [{ productId: 'slices-pepperoni', quantity: 2 }] }, key });
  assert.equal(start.status, 201);
  assert.equal(start.data.total, 1180);
  assert.equal(start.data.order, undefined);
  const payment = `/checkout/${start.data.checkoutId}/payment`;
  const approve = { method: 'POST', data: { outcome: 'approved' } };
  assert.equal((await call(payment, approve)).status, 404);
  const declined = await call(payment, {
    method: 'POST', token: start.data.paymentToken, data: { outcome: 'declined' },
  });
  assert.equal(declined.status, 402);
  const before = await call('/ops/orders?branch=phoenix', { token: auth.phoenix });
  assert.equal(before.data.some((entry) => entry.id === key), false);

  const success = await call(payment, { ...approve, token: start.data.paymentToken });
  assert.equal(success.status, 201);
  assert.equal(success.data.order.payment.state, 'demo_paid');
  assert.match(success.data.order.code, /^AP-[A-F0-9]{8}$/);
  const retry = await call(payment, { ...approve, token: start.data.paymentToken });
  assert.equal(retry.status, 200);
  assert.equal(retry.data.order.code, success.data.order.code);
});

test('Worldline webhook requires exact signature and deduplicates repeated deliveries', async () => {
  const payload = JSON.stringify({ type: 'payment.captured', payment: { id: randomUUID() } });
  const uri = `${address}/api/payments/worldline/webhook`;
  const signature = createHmac('sha256', secret).update(payload).digest('base64');
  const send = (value) => fetch(uri, { method: 'POST', body: payload, headers: { 'Content-Type': 'application/json', 'X-GCS-KeyId': 'fixture', 'X-GCS-Signature': value } });
  assert.equal((await send('invalid')).status, 401);
  assert.equal((await send(signature)).status, 204);
  assert.equal((await send(signature)).status, 204);
  if (!testUri) {
    const disk = JSON.parse(await readFile(environment.DATA_FILE, 'utf8'));
    assert.equal(Object.keys(disk.payment_events).length, 1);
  }
});
