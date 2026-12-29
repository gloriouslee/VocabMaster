import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AppearanceProvider } from '@/components/Appearance';
import { RecoveryGate } from '@/components/RecoveryGate';

const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL || (host ? `https://${host}` : 'http://localhost:3000')),
  title: 'LinguaDesk | English vocabulary and grammar',
  description: 'Learn English with vocabulary flashcards, grammar lessons in Vietnamese and exercises that adapt to your review schedule.',
  icons: { icon: '/favicon.svg', apple: '/icons/icon-192.png' },
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'LinguaDesk' },
};

export const viewport: Viewport = {
  interactiveWidget: 'resizes-content',
  viewportFit: 'cover',
  themeColor: '#116759',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body><AppearanceProvider><RecoveryGate>{children}</RecoveryGate></AppearanceProvider></body>
    </html>
  );
}
