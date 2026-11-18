import type { MetadataRoute } from 'next';

// Manifest aplikacji: pozwala dodać system do ekranu głównego telefonu.
// Bez pracy offline: dane ewidencji muszą pochodzić z serwera.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Ewidencja sprzętu',
    short_name: 'Ewidencja',
    description: 'System ewidencji sprzętu i inwentaryzacji z kodami QR',
    lang: 'pl',
    start_url: '/',
    display: 'standalone',
    background_color: '#f5f5f5',
    theme_color: '#202020',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
