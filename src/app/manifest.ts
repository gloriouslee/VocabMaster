import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'LinguaDesk',
    short_name: 'LinguaDesk',
    description: 'Build vocabulary, learn grammar and practise English with daily reviews.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f6f8f5',
    theme_color: '#116759',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
