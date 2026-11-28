'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Activity, ArrowLeft, ArrowRight, Bell, Check, ClipboardList, Clock3, Euro, LayoutDashboard, LogOut, MapPin, MonitorSmartphone, Pizza, Radio, Search, Users } from 'lucide-react';
import { categories, statuses, transitions } from '@/shared/seed.mjs';
import type { Branch, Order, Product, Staff, Status } from '@/shared/types';
import { api, body, clock, connect, dateTime, message, money, statusLabel } from './platform';
import { Button } from './ui/button';
import { Dialog } from './storefront';
import { BranchManager, MenuManager, StaffManager } from './management';

type Mode = 'admin' | 'terminal';
type Session = { token: string; user: Staff };
type View = 'overview' | 'live' | 'history' | 'menu' | 'branches' | 'staff';
const tabs = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard }, { id: 'live', label: 'Live orders', Icon: Activity },
  { id: 'history', label: 'Order history', Icon: ClipboardList }, { id: 'menu', label: 'Manage menu', Icon: Pizza },
  { id: 'branches', label: 'Branches & terminals', Icon: MapPin }, { id: 'staff', label: 'Staff', Icon: Users },
] as const;
const actions: Partial<Record<Status, string>> = { accepted: 'Accept order', rejected: 'Decline order', preparing: 'Start preparing', ready: 'Mark ready', completed: 'Mark collected' };
const finalStatus = (order: Order) => order.status === 'completed' || order.status === 'rejected';
const dateKey = (date: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Dublin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(date));

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`badge status-${status}`}><i />{statusLabel(status)}</span>;
}

export function Operations({ mode }: { mode: Mode }) {
  const terminal = mode === 'terminal';
  const [session, setSession] = useState<Session | null>(null);
  const [initial, setInitial] = useState(false);
  const [tab, setTab] = useState<View>('overview');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [branch, setBranch] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const [newOrders, setNewOrders] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);

  const dismiss = useCallback(() => {
    sessionStorage.removeItem(`angelos-${mode}`);
    setSession(null);
    setOrders([]);
    setStaff([]);
    setProducts([]);
    setBranches([]);
    setOnline(false);
    setSelected(null);
    setNewOrders(0);
    setBranch('');
    setTab('overview');
  }, [mode]);

  useEffect(() => {
    const saved = sessionStorage.getItem(`angelos-${mode}`);
    if (saved) {
      api<Staff>('/session', {}, saved).then((user) => {
        if (mode === 'admin' && user.role === 'terminal') throw Error('Staff access is required.');
        setSession({ token: saved, user });
      }).catch(dismiss).finally(() => setInitial(true));
    } else setInitial(true);
    api<{ storage: string }>('/health').then(({ storage }) => {
      if (storage === 'local' && ['127.0.0.1', 'localhost'].includes(window.location.hostname)) setDemo(true);
    }).catch(() => {});
  }, [dismiss, mode]);

  const auth = session?.token;
  const role = session?.user.role;
  const userBranch = session?.user.branchId;
  const activeBranch = role === 'admin' ? branch : userBranch ?? '';
  useEffect(() => {
    if (!terminal && role === 'admin' && new URLSearchParams(window.location.search).get('view') === 'menu') {
      setTab('menu');
    }
  }, [terminal, role]);
  useEffect(() => {
    if (!terminal || role !== 'admin' || branch || !branches.length) return;
    setBranch(branches[0].id);
  }, [terminal, role, branch, branches]);

  const handleError = useCallback((problem: unknown) => {
    if ((problem as { status?: number })?.status === 401) dismiss();
    setError(message(problem));
  }, [dismiss]);

  const loadManagement = useCallback(async () => {
    if (!auth) return;
    try {
      const result = await api<Branch[]>('/ops/branches', {}, auth);
      setBranches(result);
      if (!terminal && role === 'admin') {
        const [menu, team] = await Promise.all([api<Product[]>('/ops/products', {}, auth), api<Staff[]>('/ops/staff', {}, auth)]);
        setProducts(menu);
        setStaff(team);
      }
    } catch (problem) { handleError(problem); }
  }, [auth, role, terminal, handleError]);

  useEffect(() => { loadManagement(); }, [loadManagement]);

  useEffect(() => {
    if (!auth || (terminal && !activeBranch)) return;
    let fresh = true;
    let latest = 0;
    const load = () => {
      const request = ++latest;
      api<Order[]>(`/ops/orders${activeBranch ? `?branch=${activeBranch}` : ''}`, {}, auth)
        .then((data) => { if (fresh && request === latest) setOrders(data); })
        .catch((problem) => { if (fresh && request === latest) handleError(problem); });
    };
    setOrders([]);
    setNewOrders(0);
    setSelected(null);
    const socket = connect({ token: auth });
    socket.on('session:ready', () => { setOnline(true); load(); });
    socket.on('orders:changed', (event: { status: Status; branchId: string }) => {
      if (activeBranch && event.branchId !== activeBranch) return;
      if (event.status === 'new') setNewOrders((value) => value + 1);
      load();
    });
    socket.on('catalog:changed', loadManagement);
    socket.on('disconnect', () => { setOnline(false); load(); });
    socket.on('connect_error', () => { setOnline(false); load(); });
    const timer = setInterval(() => { if (!socket.connected) load(); }, 9000);
    load();
    return () => { fresh = false; clearInterval(timer); socket.disconnect(); };
  }, [auth, activeBranch, terminal, handleError, loadManagement]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    setBusy(true);
    try {
      const result = await api<Session>('/session', { method: 'POST', body: body(form) });
      if (!terminal && result.user.role === 'terminal') throw Error('Staff access is required for the dashboard.');
      sessionStorage.setItem(`angelos-${mode}`, result.token);
      setSession(result);
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }

  async function advance(order: Order, next: Status) {
    if (!auth || busy) return;
    setBusy(true); setError('');
    try {
      const updated = await api<Order>(`/ops/orders/${order.id}`, { method: 'PATCH', body: body({ status: next }) }, auth);
      setOrders((current) => current.map((row) => row.id === updated.id && row.history.length <= updated.history.length ? updated : row));
    } catch (problem) { handleError(problem); }
    finally { setBusy(false); }
  }

  if (!initial) return <main className="ops-login"><p role="status">Opening Angelo’s workspace…</p></main>;
  if (!session || !auth) return <main className="ops-login">
    <section className="surface login-card">
      <Link href="/menu/" className="back-link"><ArrowLeft size={17} /> Order food as a guest</Link>
      <img src="/images/logo.png" alt="Angelo’s Pizza" className="ops-logo" />
      <p className="eyebrow"><span /> DEMO WORKSPACE</p>
      <h1>{terminal ? 'DX8000 simulator' : 'Restaurant dashboard'}</h1>
      <p className="muted">{terminal ? 'Sign in to the assigned branch’s order queue.' : 'Sign in to manage orders and collection settings.'}</p>
      <form onSubmit={login} className="order-form">
        <label className="field">Username<input name="username" autoComplete="username" required /></label>
        <label className="field">Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Button className="wide-button" disabled={busy} type="submit">{busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={17} /></Button>
      </form>
      {demo && <p className="demo-credentials">Local accounts <code>{terminal ? 'phoenix / ardkeen' : 'admin'}</code><br />Demo password <code>angelo-demo-2026</code></p>}
    </section>
  </main>;

  const privileges = role === 'admin';
  const shownTabs = tabs.filter((entry) => privileges || ['overview', 'live', 'history'].includes(entry.id));
  const currentTab = shownTabs.some(({ id }) => id === tab) ? tab : 'overview';
  const selectedBranch = branches.find((entry) => entry.id === activeBranch);
  const active = orders.filter((row) => !finalStatus(row));
  const chosen = orders.find((row) => row.id === selected);
  const list = (currentTab === 'live' ? active : orders.filter(finalStatus)).filter((row) => {
    const needle = query.trim().toLowerCase();
    const match = [row.code, row.customer?.name, row.customer?.phone, ...row.items.map(({ name }) => name)].some((value) => value?.toLowerCase().includes(needle));
    return match && (!status || row.status === status);
  });

  if (terminal) return <main className="terminal-page">
    <div className="wrap terminal-wrap">
      <div className="terminal-heading"><div><Link href="/" className="back-link"><ArrowLeft size={17} /> Storefront</Link><p className="eyebrow"><span /> COLLECTION OPERATIONS</p><h1>DX8000 simulator.</h1><p className="muted">Manage the assigned branch’s incoming demo orders.</p></div><Button variant="outline" onClick={dismiss}><LogOut size={17} /> Sign out</Button></div>
      {privileges && <label className="field terminal-branch">Branch assignment<select value={branch} onChange={(event) => setBranch(event.target.value)}>{branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="terminal-device">
        <div className="terminal-bezel"><MonitorSmartphone size={17} /> AXIUM DX8000 <span>SIMULATOR</span></div>
        <div className="terminal-screen">
          <header><img src="/images/logo.png" alt="Angelo’s Pizza" /><span className={`connection ${online ? 'online' : ''}`}><Radio size={14} /> {online ? 'Live' : 'Offline'}</span></header>
          <div className="device-content">
            <div className="device-branch"><small>{selectedBranch?.terminal ?? 'Terminal'}</small><strong>{selectedBranch?.name ?? 'Loading branch…'}</strong></div>
            {chosen ? <><Button variant="ghost" className="back-button" onClick={() => setSelected(null)}><ArrowLeft size={16} /> Queue</Button><OrderDetail order={chosen} branches={branches} advance={advance} busy={busy} /></> :
              <><div className="queue-title"><h2>Order queue</h2><span>{active.length} open</span></div>
                {newOrders > 0 && <button className="incoming" onClick={() => setNewOrders(0)}><Bell size={16} /> {newOrders} incoming {newOrders === 1 ? 'order' : 'orders'} <Check size={16} /></button>}
                <div className="terminal-queue">{active.length ? active.map((row) => <button key={row.id} className="device-order" onClick={() => setSelected(row.id)}><span><strong>{row.code}</strong><small>{clock(row.createdAt)} · {row.customer?.name}</small></span><span><StatusBadge status={row.status} /><strong>{money(row.total)}</strong></span></button>) : <div className="empty-state"><Bell size={27} /><h3>No open orders</h3><p>Incoming orders from this branch will appear here.</p></div>}</div>
              </>}
          </div>
        </div>
        <div className="terminal-bottom" />
      </div>
    </div>
  </main>;

  return <main className="ops-shell">
    <aside className="ops-sidebar">
      <Link href="/" className="sidebar-logo"><img src="/images/logo.png" alt="Angelo’s Pizza" /></Link>
      <p className="sidebar-caption">RESTAURANT OPERATIONS</p>
      <nav aria-label="Dashboard navigation">{shownTabs.map(({ id, label, Icon }) => <button key={id} type="button" aria-current={currentTab === id ? 'page' : undefined} onClick={() => { setTab(id); setStatus(''); setQuery(''); setSelected(null); if (id === 'live') setNewOrders(0); }}><Icon size={19} /> <span>{label}</span>{id === 'live' && newOrders > 0 && <b>{newOrders}</b>}</button>)}</nav>
      <div className="sidebar-footer"><Link href="/terminal/"><MonitorSmartphone size={18} /> DX8000 simulator</Link><Button variant="ghost" onClick={dismiss}><LogOut size={17} /> Sign out</Button></div>
    </aside>
    <div className="ops-content">
      <header className="ops-header"><div><p className="eyebrow"><span /> WATERFORD · DEMO WORKSPACE</p><h1>{shownTabs.find(({ id }) => id === currentTab)?.label}</h1></div><div className="ops-header-actions">
        {privileges && currentTab === 'overview' && <Button variant="outline" onClick={() => setTab('menu')}><Pizza size={16} /> Manage menu</Button>}
        <span className={`connection ${online ? 'online' : ''}`}><Radio size={15} /> {online ? 'Live connection' : 'Connecting'}</span>
      </div></header>
      {error && <p className="form-error" role="alert">{error}</p>}
      {['overview', 'live', 'history'].includes(currentTab) && <div className="ops-filters">
        {privileges && <label className="field">Branch<select value={branch} onChange={(event) => setBranch(event.target.value)}><option value="">All locations</option>{branches.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>}
        {currentTab !== 'overview' && <><label className="field">Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Any status</option>{Object.entries(statuses).filter(([key]) => (currentTab === 'history') === ['completed', 'rejected'].includes(key)).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label><label className="field search-ops">Search<span className="search-field"><Search size={17} /><input placeholder="Order, customer or item" value={query} onChange={(event) => setQuery(event.target.value)} /></span></label></>}
        {currentTab === 'history' && <Button variant="outline" onClick={() => exportReport(list, branches)} disabled={!list.length}>Export report</Button>}
      </div>}
      {currentTab === 'overview' && <Overview orders={orders} branches={activeBranch ? branches.filter((item) => item.id === activeBranch) : branches} select={setSelected} />}
      {(currentTab === 'live' || currentTab === 'history') && <section className="surface ops-panel"><h2>{currentTab === 'live' ? `Open orders (${list.length})` : `Closed orders (${list.length})`}</h2><OrdersTable rows={list} branches={branches} select={setSelected} /></section>}
      {privileges && currentTab === 'menu' && <MenuManager branches={branches} products={products} token={auth} reload={loadManagement} />}
      {currentTab === 'branches' && <BranchManager branches={branches} token={auth} reload={loadManagement} />}
      {currentTab === 'staff' && <StaffManager branches={branches} staff={staff} userId={session.user.id} token={auth} reload={loadManagement} />}
    </div>
    {chosen && <Dialog label={chosen.code} drawer onClose={() => setSelected(null)}>{error && <p className="form-error" role="alert">{error}</p>}<OrderDetail order={chosen} branches={branches} advance={advance} busy={busy} /></Dialog>}
  </main>;
}

function OrdersTable({ rows, branches, select }: { rows: Order[]; branches: Branch[]; select: (id: string) => void }) {
  if (!rows.length) return <div className="empty-state"><ClipboardList size={27} /><h3>No orders to show</h3><p>Matching demo orders will appear here.</p></div>;
  return <div className="table-scroll"><table><thead><tr><th>Order</th><th>Customer</th><th>Branch</th><th>Status</th><th>Payment</th><th>Total</th><th>Placed</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.id}><td><button className="link-button" onClick={() => select(row.id)}>{row.code}</button></td><td>{row.customer?.name}</td><td>{branches.find(({ id }) => row.branchId === id)?.name ?? row.branchId}</td><td><StatusBadge status={row.status} /></td><td>Demo paid</td><td><b>{money(row.total)}</b></td><td>{dateTime(row.createdAt)}</td></tr>)}</tbody>
  </table></div>;
}

function OrderDetail({ order, branches, advance, busy }: { order: Order; branches: Branch[]; advance: (order: Order, status: Status) => void; busy: boolean }) {
  return <div className="order-detail">
    <div className="order-detail-head"><strong>{order.code}</strong><StatusBadge status={order.status} /></div>
    <div className="pickup-note"><MapPin size={19} /><div><strong>{branches.find(({ id }) => id === order.branchId)?.name}</strong><small>Estimated collection {clock(order.collectionAt)}</small></div></div>
    {order.customer && <div className="customer-info"><strong>{order.customer.name}</strong>{(order.customer.phone || order.customer.email) && <span>{[order.customer.phone, order.customer.email].filter(Boolean).join(' · ')}</span>}{order.customer.note && <p>{order.customer.note}</p>}</div>}
    {order.items.map((item) => <div className="summary-line" key={`${item.productId}:${item.variant}`}><span>{item.quantity} × {item.name}{item.variant && <small>{item.variant}</small>}<small>{categories.find(({ id }) => id === item.category)?.short} · {money(item.unitPrice)} each</small></span><b>{money(item.unitPrice * item.quantity)}</b></div>)}
    <div className="bag-total"><span>Total</span><strong>{money(order.total)}</strong></div>
    <p className="muted">Payment · Demo paid</p>
    <div className="order-actions">{(transitions[order.status] as Status[]).map((next) => <Button key={next} variant={next === 'rejected' ? 'outline' : 'primary'} disabled={busy} onClick={() => advance(order, next)}>{actions[next]}</Button>)}</div>
  </div>;
}

function Overview({ orders, branches, select }: { orders: Order[]; branches: Branch[]; select: (id: string) => void }) {
  const today = orders.filter((row) => dateKey(row.createdAt) === dateKey(new Date()));
  const sales = today.filter((row) => row.status !== 'rejected');
  const revenue = sales.reduce((total, row) => total + row.total, 0);
  const popular = new Map<string, number>();
  for (const row of sales) for (const item of row.items) popular.set(item.name, (popular.get(item.name) ?? 0) + item.quantity);
  const top = [...popular].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const stats = [{ label: 'Demo revenue today', value: money(revenue), Icon: Euro }, { label: 'Orders today', value: today.length, Icon: ClipboardList }, { label: 'Pending orders', value: orders.filter((row) => !finalStatus(row)).length, Icon: Clock3 }, { label: 'Completed today', value: today.filter((row) => row.status === 'completed').length, Icon: Check }];
  return <>
    <div className="metrics">{stats.map(({ label, value, Icon }) => <article className="surface metric" key={label}><Icon size={20} /><small>{label}</small><strong>{value}</strong></article>)}</div>
    <div className="ops-charts">
      <section className="surface ops-panel"><h2>Orders by status today</h2>{Object.keys(statuses).map((key) => {
        const value = today.filter((row) => row.status === key).length;
        return <div className="bar-row" key={key}><span>{statusLabel(key as Status)}</span><div className="bar-track"><div style={{ width: `${today.length ? value / today.length * 100 : 0}%` }} /></div><b>{value}</b></div>;
      })}</section>
      <section className="surface ops-panel"><h2>Branch performance today</h2>{branches.map((entry) => {
        const rows = sales.filter((row) => row.branchId === entry.id);
        return <div className="summary-line" key={entry.id}><span>{entry.name}<small>{rows.length} orders</small></span><b>{money(rows.reduce((sum, row) => sum + row.total, 0))}</b></div>;
      })}<h3>Popular items today</h3>{top.length ? top.map(([name, qty]) => <div className="summary-line" key={name}><span>{name}</span><b>{qty}</b></div>) : <p className="muted">Popular items will appear after checkout.</p>}</section>
    </div>
    <section className="surface ops-panel"><h2>Recent orders</h2><OrdersTable rows={orders.slice(0, 8)} branches={branches} select={select} /></section>
  </>;
}

function exportReport(rows: Order[], branches: Branch[]) {
  const escape = (value: string | number) => {
    const safe = String(value);
    return `"${(/^[=+\-@\s]/.test(safe) ? "'" + safe : safe).replaceAll('"', '""')}"`;
  };
  const csv = [['Order', 'Branch', 'Status', 'Payment', 'Total EUR', 'Created (UTC)'], ...rows.map((row) => [
    row.code, branches.find(({ id }) => id === row.branchId)?.name ?? row.branchId,
    statusLabel(row.status), 'Demo paid', (row.total / 100).toFixed(2), row.createdAt,
  ])].map((line) => line.map(escape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: 'angelos-order-report.csv' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
