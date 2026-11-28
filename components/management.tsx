'use client';

import { useState, type FormEvent } from 'react';
import { Check, Plus, Search, UserPlus } from 'lucide-react';
import { categories, pickupBranch } from '@/shared/seed.mjs';
import type { Branch, Product, Staff } from '@/shared/types';
import { api, body, message, money } from './platform';
import { Button } from './ui/button';

type Context = { branches: Branch[]; token: string; reload: () => Promise<void> };
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function MenuManager({ branches, products, token, reload }: Context & { products: Product[] }) {
  const [query, setQuery] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const [savingNewItem, setSavingNewItem] = useState(false);
  const [branch, setBranch] = useState(pickupBranch.id);

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSavingNewItem(true);
    setAddError('');
    setAnnouncement('');
    try {
      const item = await api<Product>('/ops/products', { method: 'POST', body: body(menuItemDetails(form)) }, token);
      setQuery(item.name);
      setAdding(false);
      setAnnouncement(`${item.name} added to the menu.`);
      await reload();
    } catch (problem) {
      setAddError(message(problem));
    } finally {
      setSavingNewItem(false);
    }
  }

  return <section className="surface ops-panel">
    <div className="panel-heading">
      <h2>Menu items</h2>
      <Button onClick={() => { setAddError(''); setAdding(true); }} disabled={adding}><Plus size={17} /> Add menu item</Button>
    </div>
    <p className="muted">Manage menu prices and availability by shop.</p>
    {adding && <form className="order-form staff-editor" aria-label="New menu item" onSubmit={addItem}>
      <p className="muted">New items are available at all shops. You can change availability after saving.</p>
      <MenuItemFields />
      {addError && <p role="alert" className="form-error">{addError}</p>}
      <div className="order-actions">
        <Button type="submit" disabled={savingNewItem}>{savingNewItem ? 'Adding item…' : 'Save new item'}</Button>
        <Button variant="outline" disabled={savingNewItem} onClick={() => setAdding(false)}>Cancel</Button>
      </div>
    </form>}
    <div className="ops-filters">
      <label className="field">Shop<select value={branch} onChange={(event) => setBranch(event.target.value)}>{branches.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></label>
      <label className="field search-ops">Search<span className="search-field"><Search size={17} /><input placeholder="Menu item" value={query} onChange={(event) => setQuery(event.target.value)} /></span></label>
    </div>
    <p role="status" className="saved">{announcement}</p>
    <div className="settings-list">{products.filter((entry) => entry.name.toLowerCase().includes(query.trim().toLowerCase())).map((item) =>
      <MenuRow key={`${item.id}:${branch}`} item={item} branch={branch} token={token} reload={reload} announce={setAnnouncement} />
    )}</div>
  </section>;
}

function menuItemDetails(form: FormData) {
  return {
    name: form.get('name'),
    category: form.get('category'),
    price: Math.round(Number(form.get('basePrice')) * 100),
    description: form.get('description'),
  };
}

function MenuItemFields({ item }: { item?: Product }) {
  return <>
    <label className="field">Item name<input name="name" required minLength={2} maxLength={100} defaultValue={item?.name} /></label>
    <label className="field">Category<select name="category" defaultValue={item?.category}>{categories.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label className="field">Base price €<input name="basePrice" type="number" required min="0.01" max="500" step="0.01" defaultValue={item ? (item.price / 100).toFixed(2) : undefined} /></label>
    <label className="field">Ingredients or menu details <span className="muted">(optional)</span><textarea name="description" maxLength={300} rows={3} defaultValue={item?.description} /></label>
  </>;
}

function MenuRow({ item, branch, token, reload, announce }: { item: Product; branch: string; token: string; reload: () => Promise<void>; announce: (message: string) => void }) {
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const rule = item.overrides?.[branch];
  async function changeDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/ops/products/${item.id}/details`, { method: 'PATCH', body: body(menuItemDetails(form)) }, token);
      setEditing(false);
      setNotice('Item updated');
      await reload();
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }

  async function removeItem() {
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/ops/products/${item.id}`, { method: 'DELETE' }, token);
      announce(`${item.name} removed from the menu.`);
      await reload();
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const raw = form.get('price');
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/ops/products/${item.id}`, { method: 'PATCH', body: body({ branchId: branch, available: form.has('available'), price: raw ? Math.round(Number(raw) * 100) : undefined }) }, token);
      setNotice('Saved');
      await reload();
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }
  return <div>
    <form className="settings-row" onSubmit={save}>
    <div className="setting-item"><img src={item.image} alt="" /><div><strong>{item.name}</strong><small>{categories.find(({ id }) => id === item.category)?.short} · Base {money(item.price)}</small></div></div>
    <label className="field inline-price"><span>Override €</span><input name="price" type="number" min="0.01" max="500" step="0.01" placeholder={`${item.price / 100}`} defaultValue={rule?.price === undefined ? '' : (rule.price / 100).toFixed(2)} /></label>
    <label className="check-field"><input type="checkbox" name="available" defaultChecked={rule?.available ?? true} /> Available</label>
    <Button variant="outline" disabled={busy} type="submit">Save</Button>
    </form>
    <div className="order-actions">
      <Button variant="outline" disabled={busy} onClick={() => { setEditing(!editing); setConfirmDelete(false); setError(''); }} aria-label={`Edit ${item.name}`}>{editing ? 'Close editor' : 'Edit item'}</Button>
      <Button variant="outline" disabled={busy} onClick={() => { setConfirmDelete(true); setEditing(false); setError(''); }} aria-label={`Delete ${item.name}`}>Delete item</Button>
    </div>
    {editing && <form className="order-form staff-editor" onSubmit={changeDetails}>
      <MenuItemFields item={item} />
      <Button disabled={busy} type="submit">Save item</Button>
    </form>}
    {confirmDelete && <div className="staff-editor">
      <p>Remove {item.name} from the pickup menu? Existing orders keep their original items.</p>
      <div className="order-actions"><Button disabled={busy} onClick={removeItem}>Delete from menu</Button><Button disabled={busy} variant="outline" onClick={() => setConfirmDelete(false)}>Cancel</Button></div>
    </div>}
    {notice && <span role="status" className="saved"><Check size={15} /> {notice}</span>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </div>;
}

export function BranchManager({ branches, token, reload }: Context) {
  return <>
    <p className="muted">Show a shop to let customers select it. Hide it to stop new online orders. Existing orders stay in the shop’s queue.</p>
    <div className="settings-panels">{branches.map((branch) => <BranchSettings key={branch.id} branch={branch} token={token} reload={reload} />)}</div>
  </>;
}

function BranchSettings({ branch, token, reload }: { branch: Branch; token: string; reload: () => Promise<void> }) {
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  async function toggleVisibility() {
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      await api(`/ops/branches/${branch.id}/visibility`, {
        method: 'PATCH', body: body({ visibleOnline: !branch.visibleOnline }),
      }, token);
      await reload();
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const hours: Branch['hours'] = {};
    setError(''); setSaved(false);
    for (const day of weekdays) {
      const open = String(data.get(`open-${day}`) ?? '');
      const close = String(data.get(`close-${day}`) ?? '');
      if (!open && !close) continue;
      if (!open || !close || close <= open) { setError(`${day} needs an opening time and a later closing time.`); return; }
      hours[day] = { open, close };
    }
    setBusy(true);
    try {
      await api(`/ops/branches/${branch.id}`, { method: 'PATCH', body: body({
        name: data.get('name'), address: data.get('address'), terminal: data.get('terminal'),
        collectionEnabled: data.has('collection'), leadMinutes: Number(data.get('lead')), hours,
      }) }, token);
      setSaved(true);
      await reload();
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }
  return <section className="surface ops-panel">
    <div className="panel-heading">
      <div><h2>{branch.name}</h2><p className="muted" role="status">{branch.visibleOnline ? (branch.collectionEnabled ? 'Visible online' : 'Visible online · Orders paused') : 'Hidden online'}</p></div>
      <Button variant={branch.visibleOnline ? 'outline' : 'primary'} disabled={busy} onClick={toggleVisibility} aria-label={`${branch.visibleOnline ? 'Hide' : 'Show'} ${branch.name} online`}>
        {branch.visibleOnline ? 'Hide online' : 'Show online'}
      </Button>
    </div>
    <form onSubmit={save} className="order-form">
      <label className="field">Branch name<input name="name" required defaultValue={branch.name} /></label>
      <label className="field">Address<input name="address" required defaultValue={branch.address} /></label>
      <label className="field">Assigned terminal ID<input name="terminal" required pattern="[A-Za-z0-9_\-]+" defaultValue={branch.terminal} /></label>
      <label className="field">Collection lead time in minutes<input name="lead" type="number" required min="5" max="180" defaultValue={branch.leadMinutes} /></label>
      <label className="check-field"><input type="checkbox" name="collection" defaultChecked={branch.collectionEnabled} /> Accept collection orders</label>
      <h3>Collection hours · Europe/Dublin</h3>
      <p className="muted">With no hours entered, demo collection is available all day. Once a schedule is set, blank days are closed.</p>
      {weekdays.map((day) => <div key={day} className="hours-row"><strong>{day}</strong><label><span className="sr-only">{day} opens</span><input type="time" name={`open-${day}`} defaultValue={branch.hours[day]?.open} /></label><label><span className="sr-only">{day} closes</span><input type="time" name={`close-${day}`} defaultValue={branch.hours[day]?.close} /></label></div>)}
      {error && <p role="alert" className="form-error">{error}</p>}
      {saved && <p role="status" className="saved"><Check size={17} /> Branch settings saved</p>}
      <Button type="submit" disabled={busy}>Save branch settings</Button>
    </form>
  </section>;
}

export function StaffManager({ branches, staff, userId, token, reload }: Context & { staff: Staff[]; userId: string }) {
  const [editor, setEditor] = useState<Staff | 'new' | null>(null);
  return <section className="surface ops-panel">
    <div className="panel-heading"><h2>Staff accounts</h2><Button variant="outline" onClick={() => setEditor('new')}><UserPlus size={17} /> Add account</Button></div>
    {editor && <StaffEditor key={typeof editor === 'string' ? editor : editor.id} person={editor === 'new' ? undefined : editor} branches={branches} token={token} reload={reload} close={() => setEditor(null)} />}
    <div className="table-scroll"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Branch</th><th>Access</th><th /></tr></thead><tbody>
      {staff.map((row) => <tr key={row.id}><td>{row.name}</td><td>{row.username}</td><td>{row.role}</td><td>{branches.find(({ id }) => id === row.branchId)?.name ?? 'All branches'}</td><td>{row.active ? 'Active' : 'Disabled'}</td><td>{row.id !== 'bootstrap' && row.id !== userId && <button className="link-button" onClick={() => setEditor(row)}>Edit</button>}</td></tr>)}
    </tbody></table></div>
  </section>;
}

function StaffEditor({ person, branches, token, reload, close }: Context & { person?: Staff; close: () => void }) {
  const [role, setRole] = useState<Staff['role']>(person?.role ?? 'staff');
  const [branch, setBranch] = useState(person?.branchId ?? branches[0]?.id ?? pickupBranch.id);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const location = branches.find(({ id }) => id === branch);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      await api(`/ops/staff${person ? `/${person.id}` : ''}`, { method: person ? 'PATCH' : 'POST', body: body({
        name: data.get('name'), username: data.get('username') || undefined, password: data.get('password') || undefined,
        active: data.has('active'), role, branchId: role === 'admin' ? undefined : branch,
        terminalId: role === 'terminal' ? location?.terminal : undefined,
      }) }, token);
      await reload();
      close();
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }
  return <form onSubmit={save} className="order-form staff-editor">
    <h3>{person ? `Edit ${person.username}` : 'Add staff account'}</h3>
    <div className="staff-fields">
      <label className="field">Display name<input name="name" required defaultValue={person?.name} /></label>
      {!person && <label className="field">Username<input name="username" required minLength={3} /></label>}
      <label className="field">{person ? 'New password (optional)' : 'Password'}<input name="password" type="password" minLength={12} autoComplete="new-password" required={!person} /></label>
      <label className="field">Role<select value={role} onChange={(event) => setRole(event.target.value as Staff['role'])}><option value="staff">Staff</option><option value="terminal">Terminal</option><option value="admin">Administrator</option></select></label>
      {role !== 'admin' && <label className="field">Pickup location<select value={branch} onChange={(event) => setBranch(event.target.value)}>{branches.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></label>}
      {role === 'terminal' && <label className="field">Terminal ID<input readOnly value={location?.terminal ?? ''} /></label>}
    </div>
    <label className="check-field"><input type="checkbox" name="active" defaultChecked={person?.active ?? true} /> Active account</label>
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="order-actions"><Button type="submit" disabled={busy}>Save account</Button><Button onClick={close} variant="outline" type="button">Cancel</Button></div>
  </form>;
}
