import type { Metadata, Viewport } from 'next';
import './globals.css';
import { RecoveryGate } from '@/components/RecoveryGate';

const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL || (host ? `https://${host}` : 'http://localhost:3000')),
  title: 'VocabMaster | IELTS Spaced Repetition & Active Recall',
  description: 'VocabMaster helps IELTS learners acquire, retain, and actively use vocabulary with spaced repetition and active recall.',
  icons: { icon: '/icons/icon-192.png', apple: '/icons/icon-192.png' },
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'VocabMaster' },
};

export const viewport: Viewport = {
  themeColor: '#2563eb',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body><RecoveryGate>{children}</RecoveryGate></body>
    </html>
  );
}
