import { paths } from '../shared/navigation';

const app = {
  title: 'TakeOff - Flight tracker and travel logbook',
  description: 'Track flights and connections, map your routes and keep a personal travel logbook, online or offline.',
};

const previews = new Map<string, typeof app>([
  [paths.profile, { title: 'TakeOff - Shared flights', description: 'See upcoming flights and connections shared on TakeOff.' }],
  [paths.profileLogbook, { title: 'TakeOff - Shared logbook', description: 'Explore a shared map of routes, airports and flight statistics.' }],
  [paths.trip, { title: 'TakeOff - Shared trip', description: 'Follow a shared itinerary with flight times, connections and live updates.' }],
]);

// Only validated profile paths retain their handle. Never include a flight ID or trip token.
export function renderPage(shell: string, origin: string, path: string, pathname = path) {
  const preview = previews.get(path);
  const { title, description } = preview ?? app;
  const canonical = Bun.escapeHTML(origin + (path === paths.trip ? paths.trip : preview ? pathname : '/'));
  const image = `${origin}/preview.png`;
  const alt = 'TakeOff above a plane climbing over mountains at sunset.';
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'TakeOff',
    description: app.description,
    applicationCategory: 'TravelApplication',
    operatingSystem: 'Any',
    url: `${origin}/`,
    image,
    logo: `${origin}/icon-512.png`,
    author: { '@type': 'Person', name: 'Pop' },
  };
  return shell.replace('</head>', () => `<title>${title}</title>
    <meta name="description" content="${description}" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="TakeOff" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:image" content="${Bun.escapeHTML(image)}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${alt}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${Bun.escapeHTML(image)}" />
    <meta name="twitter:image:alt" content="${alt}" />
    <script type="application/ld+json">${JSON.stringify(schema)}</script>
  </head>`);
}
