import Link from 'next/link';
import { ArrowUpRight, MapPin, ShoppingBag } from 'lucide-react';
import { Button } from './ui/button';

export function Header({ active, count, bag, branch, location }: {
  active: 'home' | 'menu' | 'track'; count?: number; bag?: () => void; branch?: string; location?: () => void;
}) {
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <div className="announcement"><span className="announcement-dot" /> COLLECTION ORDERING DEMO <span className="announcement-divider">·</span> WATERFORD, IRELAND</div>
    <header className="site-header">
      <div className="wrap header-inner">
        <Link href="/" className="logo-link" aria-label="Angelo’s Pizza home"><img src="/images/logo.png" alt="Angelo’s Pizza" width="183" height="45" /></Link>
        <nav aria-label="Main navigation">
          <Link href="/" aria-current={active === 'home' ? 'page' : undefined}>Home</Link>
          <Link href="/menu/" aria-current={active === 'menu' ? 'page' : undefined}>Menu</Link>
          <Link href="/track/" aria-current={active === 'track' ? 'page' : undefined}>Track order</Link>
        </nav>
        <div className="header-actions">
          {location && <Button variant="ghost" className="header-location" onClick={location} aria-label={`Change collection branch, currently ${branch}`}><MapPin size={17} /><span>{branch}</span></Button>}
          {bag && <Button className="bag-button" onClick={bag} aria-label={`Open bag, ${count} items`}><ShoppingBag size={17} /><span>Bag</span><b>{count}</b></Button>}
          {!bag && <Button asChild className="bag-button"><Link href="/menu/"><ShoppingBag size={17} /> Menu</Link></Button>}
        </div>
      </div>
    </header>
  </>;
}

export function Footer() {
  return <footer className="site-footer">
    <div className="wrap footer-inner">
      <div><Link href="/" aria-label="Angelo’s Pizza home"><img src="/images/logo.png" width="178" height="44" alt="Angelo’s Pizza" /></Link><p>A little slice of heaven.</p></div>
      <div><strong>Find us in Waterford</strong><p>Phoenix Yard Market · Ardkeen Shopping Centre</p><a href="https://angelospizza.ie/">Visit the restaurant website <ArrowUpRight size={13} /></a></div>
      <div><strong>Demo workspace</strong><p>Independent demonstration. Orders stay in the demo.</p><div className="footer-links"><Link href="/admin/">Staff dashboard</Link><Link href="/terminal/">DX8000 simulator</Link></div></div>
    </div>
  </footer>;
}
