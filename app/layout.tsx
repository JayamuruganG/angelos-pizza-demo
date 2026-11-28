import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Angelo’s Pizza | A little slice of heaven', template: '%s | Angelo’s Pizza' },
  description: 'Explore Angelo’s Roman-style pizzas and try the Waterford collection ordering demo.',
  icons: { icon: '/images/wings.png' },
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en-IE"><body>{children}</body></html>;
}
