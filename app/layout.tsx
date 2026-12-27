import type { Metadata } from 'next';
import '../components/style.css';
import '../components/theme.css';
import '../components/brand.css';
import SiteFooter from '../components/SiteFooter';
export const metadata: Metadata = { title: 'Forma · Multi-agent research and study workspace', description: 'A multi-agent AI workspace for PDFs, documentation and textbooks: page-cited answers, practice quizzes, live web research and a task agent that checks its work.', icons: { icon: { url: '/icon.svg', type: 'image/svg+xml' }, shortcut: '/icon.svg', apple: '/logo.png' } };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en"><body><div className="site-content">{children}</div><SiteFooter/></body></html>; }
