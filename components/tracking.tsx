'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Clock3, MapPin, Radio, ReceiptText } from 'lucide-react';
import { trackingBranches } from '@/shared/seed.mjs';
import type { Branch, Order, Status } from '@/shared/types';
import { api, clock, connect, message, money, statusLabel } from './platform';
import { Footer, Header } from './chrome';
import { Button } from './ui/button';

type Reference = { code: string; token: string };
const steps: Status[] = ['new', 'accepted', 'preparing', 'ready', 'completed'];

export function Tracking() {
  const [reference, setReference] = useState<Reference | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [locations, setLocations] = useState<Branch[]>([]);
  const [live, setLive] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    function readReference() {
      try {
        const [code, token] = window.location.hash.slice(1).split('.');
        const saved = localStorage.getItem('angelos-receipt');
        setReference(code && token ? { code, token } : saved ? JSON.parse(saved) : null);
      } catch { setReference(null); }
      setLoaded(true);
    }
    readReference();
    window.addEventListener('hashchange', readReference);
    api<{ branches: Branch[] }>('/catalog').then((data) => setLocations(data.branches)).catch(() => {});
    return () => window.removeEventListener('hashchange', readReference);
  }, []);

  useEffect(() => {
    setOrder(null);
    setError('');
    setLive(false);
    if (!reference) return;
    let active = true;
    function apply(updated: Order) {
      if (active) setOrder((current) => !current || updated.history.length >= current.history.length ? updated : current);
    }
    const load = () => api<Order>(`/tracking/${encodeURIComponent(reference.code)}`, {}, reference.token)
      .then((result) => { if (active) setError(''); apply(result); })
      .catch((problem) => { if (active) setError(message(problem)); });
    const socket = connect({ code: reference.code, trackingToken: reference.token });
    socket.on('order:status', apply);
    socket.on('session:ready', () => { setLive(true); load(); });
    socket.on('disconnect', () => setLive(false));
    socket.on('connect_error', () => setLive(false));
    const timer = setInterval(() => { if (!socket.connected) load(); }, 8000);
    load();
    return () => { active = false; clearInterval(timer); socket.disconnect(); };
  }, [reference]);

  const location = locations.find((entry) => entry.id === order?.branchId) ?? trackingBranches.find((entry) => entry.id === order?.branchId);
  const current = order ? steps.indexOf(order.status) : -1;
  return <>
    <Header active="track" />
    <main id="main" className="wrap tracking-page">
      <p className="eyebrow"><span /> COLLECTION ORDER</p>
      <h1>Track your order.</h1>
      {!reference && loaded && <div className="empty-state tracking-empty"><ReceiptText size={35} /><h2>Find your collection order</h2><p>Open the private tracking link from your order confirmation, or place a demo order from the menu.</p><Button asChild><Link href="/menu/">Browse menu <ArrowRight size={18} /></Link></Button></div>}
      {reference && !order && !error && <p role="status">Loading your order…</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {order && <div className="tracking-grid">
        <section className="surface tracking-status">
          <div className="tracking-top"><span>{order.code}</span><span className={`connection ${live ? 'online' : ''}`}><Radio size={14} /> {live ? 'Live updates' : 'Reconnecting'}</span></div>
          <h2>{statusLabel(order.status)}</h2>
          <div className="tracking-branch"><MapPin size={18} /> {location?.name}</div>
          {order.status === 'rejected' ? <p>This branch declined your demo order.</p> : <>
            <p className="tracking-branch"><Clock3 size={18} /> Estimated collection {clock(order.collectionAt)}</p>
            <ol className="timeline">{steps.map((status, index) => {
              const event = order.history.find((entry) => entry.status === status);
              return <li key={status} className={index <= current ? 'reached' : ''} aria-current={index === current ? 'step' : undefined}>
                <span className="timeline-dot">{index <= current && <Check size={14} />}</span><strong>{statusLabel(status)}</strong>{event && <small>{clock(event.at)}</small>}
              </li>;
            })}</ol>
          </>}
        </section>
        <section className="surface tracking-summary">
          <h2>Order summary</h2>
          {order.items.map((item) => <div className="summary-line" key={`${item.productId}:${item.variant}`}><span>{item.quantity} × {item.name}{item.variant && <small>{item.variant}</small>}</span><b>{money(item.unitPrice * item.quantity)}</b></div>)}
          <div className="bag-total"><span>Total</span><strong>{money(order.total)}</strong></div>
          <p className="muted">Test payment confirmed</p>
          <p>{location?.address}</p>
        </section>
      </div>}
    </main>
    <Footer />
  </>;
}
