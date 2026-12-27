import type { Metadata } from 'next';
import '../components/style.css';
import '../components/theme.css';
import '../components/brand.css';
import SiteFooter from '../components/SiteFooter';
export const metadata: Metadata = { title: 'Forma — your personal study workspace', description: 'A personal study workspace that turns textbooks into organized learning conversations.', icons: { icon: { url: '/icon.svg', type: 'image/svg+xml' }, shortcut: '/icon.svg', apple: '/logo.png' } };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en"><body><div className="site-content">{children}</div><SiteFooter/></body></html>; }
