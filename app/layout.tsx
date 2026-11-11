import type { Metadata } from 'next';
import '../components/style.css';
import '../components/theme.css';
import '../components/brand.css';
export const metadata: Metadata = { title: 'Forma — your learning workspace', description: 'Study books, discuss documents and images, and run agent tasks.', icons: { icon: { url: '/icon.svg', type: 'image/svg+xml' }, shortcut: '/icon.svg', apple: '/logo.png' } };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
