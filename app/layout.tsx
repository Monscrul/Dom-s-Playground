import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'C Finals Workbench',
  description: 'Trace programs, compile C17 code, and rehearse your C programming final.',
  other: { 'page-type': 'software', 'site-kind': 'software' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-type="software"><body>{children}</body></html>;
}
