'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, Check, Clock3, CreditCard, CupSoda, IceCreamBowl, LocateFixed, MapPin, Minus, Pizza, Plus, Search, ShoppingBag, Soup, Utensils, X } from 'lucide-react';
import { allergenNames, categories, trackingBranches, products as seedProducts } from '@/shared/seed.mjs';
import type { Branch, Order, Product } from '@/shared/types';
import { api, body, clock, connect, message, money } from './platform';
import { Footer, Header } from './chrome';
import { Button } from './ui/button';

type Catalog = { branches: Branch[]; branchId: string | null; products: Product[] };
type Line = { id: string; variant?: string; quantity: number };
type Receipt = { order: Order; trackingToken: string };
type PaymentStep = { checkoutId: string; paymentToken: string; total: number; branchId: string };
type PickupDetails = { name?: string; phone?: string; email?: string; note?: string };
type Panel = 'bag' | 'checkout' | 'product' | null;
const icons = [Pizza, Pizza, Pizza, Soup, Utensils, IceCreamBowl, CupSoda];
const preferred = ['slices-margherita', 'slices-pepperoni', 'slices-meat-eater', 'slices-pesto-spud'];
// Google Maps share embed for Angelo’s Pizza at Phoenix Yard Market, published by the restaurant.
const pickupMap = 'https://www.google.com/maps/embed?pb=%211m18%211m12%211m3%211d2441.9609349306374%212d-7.118078660257476%213d52.26225442540635%212m3%211f0%212f0%213f0%213m2%211i1024%212i768%214f13.1%213m3%211m2%211s0x4842c7cdbe095a93%3A0xcd29710327f69b74%212sAngelo%27s+Pizza%215e0%213m2%211sit%212sit%214v1775226722395%215m2%211sit%212sit';
const ardkeenMap = 'https://www.google.com/maps?output=embed&q=Ardkeen+Quality+Food+Store%2C+Ardkeen+Shopping+Centre%2C+Dunmore+Rd%2C+Farranshoneen%2C+Waterford%2C+X91+HP9W%2C+Ireland';
const directions = (location: Branch) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${location.name}, ${location.address}`)}`;
const cartKey = (line: Line) => `${line.id}:${line.variant ?? ''}`;

const publishedAllergens: Record<number, string> = allergenNames;
const previewText = (item: Product) => item.description || item.variants.join(', ');
const detailLabel = (item: Product) => ['slices', 'roman', 'pies'].includes(item.category) ? 'Ingredients' : 'Menu details';
const optionChanged = (product: Product, option?: string) =>
  product.variants.length ? !option || !product.variants.includes(option) : option !== undefined;

export function Dialog({ label, children, onClose, drawer = false }: {
  label: string; children: ReactNode; onClose: () => void; drawer?: boolean;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    const former = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { dialog?.close(); document.body.style.overflow = former; };
  }, []);
  return <dialog ref={modal} className={drawer ? 'dialog drawer' : 'dialog'} aria-label={label}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-content">
      <div className="dialog-head"><h2>{label}</h2><Button variant="ghost" className="icon-button" onClick={onClose} aria-label="Close"><X size={21} /></Button></div>
      {children}
    </div>
  </dialog>;
}

export function Storefront({ home }: { home: boolean }) {
  const [catalog, setCatalog] = useState<Catalog>({ branches: [], branchId: null, products: seedProducts as Product[] });
  const [shop, setShop] = useState('');
  const [cart, setCart] = useState<Line[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [filter, setFilter] = useState('slices');
  const [query, setQuery] = useState('');
  const [panel, setPanel] = useState<Panel>(null);
  const [selected, setSelected] = useState<Product | null>(null);
  const [variant, setVariant] = useState('');
  const [notice, setNotice] = useState('');
  const [catalogError, setCatalogError] = useState('');
  const [catalogRequest, setCatalogRequest] = useState<string | null>(null);
  const [checkoutLocation, setCheckoutLocation] = useState<Branch | null>(null);
  const [checkoutError, setCheckoutError] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [payment, setPayment] = useState<PaymentStep | null>(null);
  const [pickup, setPickup] = useState<PickupDetails>({});
  const requestKey = useRef<{ key: string; input: string } | null>(null);
  const requestBusy = useRef(false);
  const noticeTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('angelos-cart') ?? 'null');
      if (Array.isArray(stored?.lines)) setCart(stored.lines);
      if (trackingBranches.some(({ id }) => id === stored?.branch)) setShop(stored.branch);
      const initial = new URLSearchParams(window.location.search).get('category');
      if (initial && categories.some(({ id }) => id === initial)) setFilter(initial);
    } catch {}
    setHydrated(true);
    return () => { if (noticeTimeout.current) clearTimeout(noticeTimeout.current); };
  }, []);

  useEffect(() => {
    if (hydrated) localStorage.setItem('angelos-cart', JSON.stringify({ branch: shop, lines: cart }));
  }, [cart, shop, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    let current = true;
    let latest = 0;
    const load = () => {
      const request = ++latest;
      api<Catalog>(shop ? `/catalog?branch=${encodeURIComponent(shop)}` : '/catalog').then((data) => {
        if (current && request === latest) {
          setCatalog(data);
          setCatalogRequest(shop);
          setCatalogError('');
          if (data.branchId !== (shop || null)) setShop(data.branchId ?? '');
        }
      }).catch(() => {
        if (current && request === latest) setCatalogError('The menu service is temporarily offline. Please refresh before checking out.');
      });
    };
    const socket = connect();
    socket.on('connect', load);
    socket.on('catalog:changed', load);
    load();
    return () => { current = false; socket.disconnect(); };
  }, [shop, hydrated]);

  const location = catalog.branches.find(({ id }) => id === (shop || catalog.branchId));
  const bag = cart.map((line) => ({ ...line, product: catalog.products.find(({ id }) => id === line.id) }));
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const total = bag.reduce((sum, line) => sum + (line.product?.price ?? 0) * line.quantity, 0);
  const waitingForMenu = catalogRequest === null || (catalogRequest !== shop && catalog.branchId !== (shop || null));
  const locationChanged = !!checkoutLocation && checkoutLocation.id !== location?.id;
  const unavailable = bag.some((line) => !line.product || line.product.available === false || optionChanged(line.product, line.variant));
  const term = query.trim().toLowerCase();
  const matching = catalog.products.filter((item) => term ? item.name.toLowerCase().includes(term) : item.category === filter);
  const visible = home && filter === 'slices' && !term
    ? preferred.flatMap((id) => matching.filter((item) => item.id === id))
    : home ? matching.slice(0, 4) : matching;
  const pickupSelector = location && catalog.branches.length > 1 && <label className="field pickup-selector">Pickup location
    <select value={location.id} onChange={(event) => setShop(event.target.value)}>
      {catalog.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}{branch.collectionEnabled ? '' : ' · Orders paused'}</option>)}
    </select>
  </label>;

  function flash(text: string) {
    if (noticeTimeout.current) clearTimeout(noticeTimeout.current);
    setNotice(text);
    noticeTimeout.current = setTimeout(() => setNotice(''), 2600);
  }

  function setQuantity(line: Line, amount: number) {
    setCart((current) => {
      const key = cartKey(line);
      const old = current.find((entry) => cartKey(entry) === key);
      const quantity = Math.max(0, Math.min(20, (old?.quantity ?? 0) + amount));
      if (!old && quantity > 0) return [...current, { ...line, quantity }];
      return current.flatMap((entry) => cartKey(entry) !== key ? [entry] : quantity ? [{ ...entry, quantity }] : []);
    });
  }

  function add(product: Product, option?: string) {
    if (product.variants.length && !option) {
      setSelected(product);
      setVariant(product.variants[0]);
      setPanel('product');
      return;
    }
    const line = { id: product.id, variant: option, quantity: 1 };
    if ((cart.find((item) => cartKey(item) === cartKey(line))?.quantity ?? 0) >= 20) {
      flash('Up to 20 of each item per order');
      return;
    }
    setQuantity(line, 1);
    setPanel(null);
    flash(`${product.name} added to your bag`);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestBusy.current || !bag.length || waitingForMenu || unavailable || locationChanged || !location?.collectionEnabled) return;
    requestBusy.current = true;
    setBusy(true);
    setCheckoutError('');
    const input = new FormData(event.currentTarget);
    const details = Object.fromEntries([...input].filter(([, value]) => String(value).trim())) as PickupDetails;
    setPickup(details);
    const payload = body({
      branchId: location.id, items: cart.map(({ id, quantity, variant: option }) => ({ productId: id, quantity, variant: option })),
      customer: details, paymentMethod: 'demo', quotedTotal: total,
    });
    try {
      const inputHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload)));
      const fingerprint = Array.from(inputHash, (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (!requestKey.current) {
        const pending = sessionStorage.getItem('angelos-checkout-attempt');
        if (pending) requestKey.current = JSON.parse(pending);
      }
      if (requestKey.current?.input !== fingerprint) {
        requestKey.current = { key: crypto.randomUUID(), input: fingerprint };
        sessionStorage.setItem('angelos-checkout-attempt', JSON.stringify(requestKey.current));
      }
      setPayment(await api<PaymentStep>('/orders', {
        method: 'POST', body: payload, headers: { 'Idempotency-Key': requestKey.current.key },
      }));
    } catch (error) { handleCheckoutError(error); }
    finally { requestBusy.current = false; setBusy(false); }
  }

  function handleCheckoutError(error: unknown) {
    const code = (error as { status?: number })?.status;
    if (code === 410 || code === 409) {
      sessionStorage.removeItem('angelos-checkout-attempt');
      requestKey.current = null;
      setPayment(null);
    }
    setCheckoutError(message(error));
  }

  async function pay(outcome: 'approved' | 'declined') {
    if (!payment || requestBusy.current) return;
    requestBusy.current = true;
    setBusy(true);
    setCheckoutError('');
    try {
      const result = await api<Receipt>(`/checkout/${payment.checkoutId}/payment`, {
        method: 'POST', body: body({ outcome }),
      }, payment.paymentToken);
      setReceipt(result);
      setPayment(null);
      setPickup({});
      localStorage.setItem('angelos-receipt', JSON.stringify({ code: result.order.code, token: result.trackingToken }));
      setCart([]);
      sessionStorage.removeItem('angelos-checkout-attempt');
      requestKey.current = null;
    } catch (error) { handleCheckoutError(error); }
    finally { requestBusy.current = false; setBusy(false); }
  }

  function close() {
    if (requestBusy.current) return;
    setPanel(null);
    setReceipt(null);
    setPayment(null);
  }

  return <>
    <Header active={home ? 'home' : 'menu'} count={count} bag={() => setPanel('bag')} />
    <main id="main">
      {home && <>
        <section className="hero">
          <div className="wrap hero-inner">
            <div className="hero-copy">
              <p className="eyebrow"><span /> ROMAN PIZZA IN WATERFORD</p>
              <h1>A little slice<br /><em>of heaven.</em></h1>
              <p className="hero-description">Roman-style pizza by the slice or the whole pie. Order as a guest for pickup in Waterford.</p>
              <div className="hero-actions">
                <Button asChild><a href="#menu">Order for pickup <ArrowDown size={17} /></a></Button>
                <Button asChild variant="outline"><a href="#pickup"><MapPin size={17} /> Pickup details</a></Button>
              </div>
            </div>
            <div className="hero-visual">
              <div className="hero-image"><img src="/images/hero.webp" alt="Angelo’s pizza topped with basil and shaved cheese" fetchPriority="high" /></div>
              <div className="hero-stamp"><img src="/images/wings.png" alt="" /><span>ROMA<br />WATERFORD</span></div>
            </div>
          </div>
        </section>
        <div className="collection-strip">
          <div className="wrap collection-inner">
            <div className="collection-location"><span className="collection-icon"><MapPin size={21} /></span><div><small>COLLECTING FROM</small><strong>{location?.name ?? (waitingForMenu ? 'Loading pickup locations…' : 'Online pickup unavailable')}</strong></div></div>
            {location && <span className="collection-time"><Clock3 size={17} /> {location.collectionEnabled ? `Allow about ${location.leadMinutes} min for demo collection` : 'Collection paused'}</span>}
          </div>
        </div>
      </>}
      <section className={`wrap menu-section ${home ? '' : 'menu-page'}`} id="menu">
        <div className="section-head">
          <div><p className="eyebrow"><span /> THE MENU</p><h2>{home ? 'Find your slice.' : 'The Angelo’s menu.'}</h2></div>
          {home ? <Link href="/menu/" className="text-link">View full menu <ArrowRight size={18} /></Link> :
            location && catalog.branches.length === 1 && <span className="tracking-branch"><MapPin size={16} /> Pickup at {location.name}</span>}
        </div>
        {pickupSelector}
        <div className="menu-tools">
          <nav className="category-scroller" aria-label="Menu categories">
            {categories.map(({ id, short }, index) => {
              const Icon = icons[index];
              return <button key={id} type="button" className={`category ${filter === id && !term ? 'category-active' : ''}`} aria-pressed={filter === id && !term}
                onClick={() => { setFilter(id); setQuery(''); }}><Icon size={17} /><span>{short}</span></button>;
            })}
          </nav>
          {!home && <label className="search-field"><Search size={18} /><input value={query} placeholder="Search the menu" onChange={(event) => setQuery(event.target.value)} /></label>}
        </div>
        {catalogError && <p className="form-error" role="status">{catalogError}</p>}
        {visible.length ? <div className="product-grid">
          {visible.map((item) => <article className="product-card" key={item.id}>
            <button className={`product-visual product-${item.category}`} onClick={() => { setSelected(item); setVariant(item.variants[0] ?? ''); setPanel('product'); }} aria-label={`View ${item.name} details`} aria-describedby={previewText(item) ? `details-${item.id}` : undefined}>
              <img src={item.image} alt="" loading="lazy" width="400" height="400" />
              {previewText(item) && <span className="product-image-details" id={`details-${item.id}`}><strong>{detailLabel(item)}</strong>{previewText(item)}</span>}
            </button>
            <div className="product-info">
              <small>{categories.find(({ id }) => id === item.category)?.short}</small><h3>{item.name}</h3>
              <div className="product-bottom"><strong>{money(item.price)}</strong><Button onClick={() => add(item)} disabled={item.available === false} aria-label={`Add ${item.name}`} className="add-button">{item.available === false ? 'Sold out' : <><Plus size={17} /><span>Add</span></>}</Button></div>
            </div>
          </article>)}
        </div> : <div className="empty-state"><Search size={28} /><h3>No menu items found</h3><Button variant="outline" onClick={() => setQuery('')}>Clear search</Button></div>}
        {home ? <div className="menu-more"><Button asChild variant="outline"><Link href={`/menu/?category=${filter}`}>See all {categories.find(({ id }) => id === filter)?.short.toLowerCase()} <ArrowRight size={17} /></Link></Button></div> :
          <details className="menu-allergens">
            <summary>Allergen key</summary>
            <ol>{Object.entries(allergenNames).map(([number, name]) => <li key={number} value={Number(number)}>{name}</li>)}</ol>
          </details>}
      </section>
      {home && <section className="locations" id="pickup"><div className="wrap">
        <p className="eyebrow"><span /> PICKUP {catalog.branches.length > 1 ? 'LOCATIONS' : 'LOCATION'}</p><h2>Pick up at Angelo’s.</h2>
        {catalog.branches.map((branch) => <div className="branch-grid" key={branch.id}>
          <article className="branch-card">
            <MapPin size={24} />
            <div>
              <h3>{branch.name}</h3>
              <p>{branch.address}</p>
              <div className="branch-actions">
                <Button asChild><a href={directions(branch)} target="_blank" rel="noreferrer">Get directions <ArrowUpRight size={16} /></a></Button>
                {branch.collectionEnabled ? <Button asChild variant="outline"><a href="#menu" onClick={() => setShop(branch.id)}>Order for pickup <ArrowRight size={16} /></a></Button> : <span className="muted">Orders paused</span>}
              </div>
            </div>
          </article>
          <iframe className="pickup-map" title={`Google Maps pin for ${branch.name}`}
            src={branch.id === 'ardkeen' ? ardkeenMap : pickupMap} loading="lazy" referrerPolicy="no-referrer" allowFullScreen />
        </div>)}
        {!catalog.branches.length && <p className="pickup-unavailable muted">{catalogError || (waitingForMenu ? 'Loading pickup locations…' : 'Online pickup is currently unavailable.')}</p>}
      </div></section>}
    </main>
    <Footer />
    {count > 0 && !panel && <div className="pickup-order-bar">
      <Button onClick={() => setPanel('bag')}><ShoppingBag size={18} /> Review pickup order <span>{count} {count === 1 ? 'item' : 'items'} · {money(total)}</span></Button>
    </div>}
    {notice && <div className={`toast ${count > 0 && !panel ? 'toast-above-order' : ''}`} role="status"><Check size={19} /> {notice}</div>}
    {panel === 'product' && selected && <Dialog label={selected.name} onClose={close}>
      <div className="detail-photo"><img src={selected.image} alt={selected.image === '/images/wings.png' ? '' : selected.name} /></div>
      <p className="muted">{categories.find(({ id }) => id === selected.category)?.label}</p>
      {selected.description && <p><strong>{detailLabel(selected)}.</strong> {selected.description}</p>}
      <p>{selected.allergens?.length ? `Published allergens: ${selected.allergens.map((code) => publishedAllergens[code] ?? code).join(', ')}.` : 'Ask the restaurant about allergens before ordering this item.'}</p>
      {!!selected.variants.length && <label className="field">Choose an option<select value={variant} onChange={(event) => setVariant(event.target.value)}>{selected.variants.map((option) => <option key={option}>{option}</option>)}</select></label>}
      <Button className="wide-button" disabled={selected.available === false} onClick={() => add(selected, variant || undefined)}><Plus size={18} /> {selected.available === false ? 'Sold out' : `Add to bag · ${money(selected.price)}`}</Button>
    </Dialog>}
    {panel === 'bag' && <Dialog label="Your bag" onClose={close} drawer>
      {pickupSelector}
      {location && <div className="pickup-note"><MapPin size={20} /><div><strong>{location.name}</strong><small>{location.address}</small></div></div>}
      {bag.length ? <>
        <div className="bag-lines">{bag.map((line) => {
          const { product } = line;
          if (!product) return <article className="bag-line" key={cartKey(line)}><span /><div><strong>Removed menu item</strong><small>This item is no longer available.</small></div><Button variant="outline" onClick={() => setQuantity(line, -line.quantity)}>Remove</Button></article>;
          return <article className="bag-line" key={cartKey(line)}>
          <img src={product.image} alt="" /><div><strong>{product.name}</strong><small>{categories.find(({ id }) => id === product.category)?.short}{line.variant ? ` · ${line.variant}` : ''}</small>{product.available === false && <small className="form-error">Unavailable at this branch</small>}{optionChanged(product, line.variant) && <small className="form-error">Remove this item and choose an option from the menu.</small>}
            <div className="quantity"><button onClick={() => setQuantity(line, -1)} aria-label={`Remove one ${product.name}`}><Minus size={15} /></button><span>{line.quantity}</span><button onClick={() => setQuantity(line, 1)} disabled={line.quantity >= 20 || product.available === false} aria-label={`Add one ${product.name}`}><Plus size={15} /></button></div>
          </div><b>{money(product.price * line.quantity)}</b>
        </article>;
        })}</div>
        <div className="bag-total"><span>Subtotal</span><strong>{money(total)}</strong></div>
        <Button className="wide-button" disabled={waitingForMenu || unavailable || !location?.collectionEnabled || !!catalogError} onClick={() => { if (location) { setCheckoutLocation(location); setCheckoutError(''); setPanel('checkout'); } }}>Continue as guest <ArrowRight size={17} /></Button>
        {(catalogError || (!waitingForMenu && (unavailable || !location?.collectionEnabled))) && <p className="form-error">{catalogError || (!location ? 'Online pickup is currently unavailable.' : unavailable ? 'Update the items in your bag to continue.' : 'Collection is paused at this branch.')}</p>}
      </> : <div className="empty-state"><ShoppingBag size={31} /><h3>Your bag is empty</h3><p>Add some favourites from the menu.</p><Button onClick={close}>Back to the menu</Button></div>}
    </Dialog>}
    {panel === 'checkout' && checkoutLocation && <Dialog label={receipt ? 'Pickup order confirmed' : payment ? 'Payment' : 'Guest pickup checkout'} onClose={close} drawer>
      {receipt ? <div className="receipt">
        <span className="success-icon"><Check size={32} /></span><h3>{receipt.order.code}</h3>
        <p>Estimated collection at {clock(receipt.order.collectionAt)} from {checkoutLocation.name}.</p>
        <p className="muted">Collect when tracking shows <strong>Ready for collection</strong>. Bring this order reference to {checkoutLocation.address}.</p>
        <Button asChild className="wide-button"><Link href={`/track/#${receipt.order.code}.${receipt.trackingToken}`}>Track your order <ArrowRight size={17} /></Link></Button>
        <Button asChild variant="outline" className="wide-button"><a href={directions(checkoutLocation)} target="_blank" rel="noreferrer">Get directions <ArrowUpRight size={16} /></a></Button>
      </div> : payment ? <>
        <Button variant="ghost" className="back-button" onClick={() => { setPayment(null); setCheckoutError(''); }} disabled={busy}><ArrowLeft size={16} /> Back to pickup details</Button>
        <div className="pickup-note"><CreditCard size={20} /><div><strong>Test payment</strong><small>This test payment takes no money or card details.</small></div></div>
        <p className="checkout-instructions muted">After payment, you’ll get a pickup reference and can track when your order is ready at {checkoutLocation.name}.</p>
        <div className="bag-total"><span>Total</span><strong>{money(payment.total)}</strong></div>
        {checkoutError && <p className="form-error" role="alert">{checkoutError}</p>}
        <Button className="wide-button" disabled={busy} onClick={() => pay('approved')}>{busy ? 'Checking payment…' : `Pay ${money(payment.total)} (test)`} <ArrowRight size={17} /></Button>
        <Button variant="ghost" className="wide-button" disabled={busy} onClick={() => pay('declined')}>Simulate declined payment</Button>
      </> : <>
        <Button variant="ghost" className="back-button" onClick={() => setPanel('bag')} disabled={busy}><ArrowLeft size={16} /> Back to bag</Button>
        <div className="pickup-note"><LocateFixed size={20} /><div><strong>Collect at {checkoutLocation.name}</strong><small>{checkoutLocation.address}</small></div></div>
        <p className="checkout-instructions muted">No account needed. Enter a pickup name and keep your order reference for collection.</p>
        <form onSubmit={submit} className="order-form">
          <label className="field">Pickup name<input name="name" defaultValue={pickup.name} autoComplete="off" required minLength={2} maxLength={80} placeholder="Demo customer" /></label>
          <label className="field">Phone <span>(optional)</span><input name="phone" defaultValue={pickup.phone} type="tel" autoComplete="off" maxLength={22} /></label>
          <label className="field">Email <span>(optional)</span><input name="email" defaultValue={pickup.email} type="email" autoComplete="off" maxLength={120} placeholder="demo@example.com" /></label>
          <label className="field">Collection note <span>(optional)</span><textarea name="note" defaultValue={pickup.note} maxLength={240} rows={2} /></label>
          <div className="bag-total"><span>Total</span><strong>{money(total)}</strong></div>
          {(checkoutError || locationChanged) && <p className="form-error" role="alert">{checkoutError || 'This pickup location is unavailable. Return to your bag to review another shop.'}</p>}
          <Button className="wide-button" disabled={busy || waitingForMenu || unavailable || locationChanged || !location?.collectionEnabled} type="submit">{busy ? 'Opening payment…' : `Continue to payment · ${money(total)}`} <ArrowRight size={17} /></Button>
        </form>
      </>}
    </Dialog>}
  </>;
}
