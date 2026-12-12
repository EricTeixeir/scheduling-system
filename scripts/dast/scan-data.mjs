const SEARCH_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

const role = process.argv.at(-1);
if (role !== 'CLIENT' && role !== 'ADMIN') {
  throw new Error('usage: scan-data.mjs CLIENT|ADMIN');
}
const sessionCookie = process.env.DAST_SESSION_COOKIE;
if (!sessionCookie) throw new Error('DAST_SESSION_COOKIE is not set');
const seedEmail = process.env.SEED_CLIENT_EMAIL;
if (role === 'ADMIN' && !seedEmail) throw new Error('the CLIENT seed account is not configured');

const availabilityPaths = Array.from({ length: SEARCH_DAYS }, (_, day) => {
  const date = new Date(Date.now() + day * DAY_MS).toISOString().slice(0, 10);
  return `/api/availability?date=${date}`;
});
const seedClientPath = `/api/admin/clients?q=${encodeURIComponent(seedEmail ?? '')}`;
const paths = role === 'ADMIN' ? [...availabilityPaths, seedClientPath] : availabilityPaths;

const bodies = [];
for (const path of paths) {
  const response = await fetch(`http://web:8080${path}`, {
    headers: { cookie: sessionCookie, 'x-requested-with': 'fetch' },
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status !== 200) {
    throw new Error(`GET ${path} answered HTTP ${String(response.status)}`);
  }
  bodies.push(await response.json());
}

process.stdout.write(
  JSON.stringify({
    availability: bodies.slice(0, SEARCH_DAYS),
    ...(role === 'ADMIN' && { seedClient: { email: seedEmail, search: bodies.at(-1) } }),
  }),
);
