import type { Metadata } from 'next';
import '../components/style.css';
import '../components/theme.css';
export const metadata: Metadata = { title: 'Forma — your learning workspace', description: 'Study books, discuss documents and images, and run agent tasks.' };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
