const role = process.argv.at(-1);
if (role !== 'CLIENT' && role !== 'ADMIN') {
  throw new Error('usage: login-seed-account.mjs CLIENT|ADMIN');
}
const credentials =
  role === 'ADMIN'
    ? { email: process.env.SEED_ADMIN_EMAIL, password: process.env.SEED_ADMIN_PASSWORD }
    : { email: process.env.SEED_CLIENT_EMAIL, password: process.env.SEED_CLIENT_PASSWORD };
if (!credentials.email || !credentials.password) {
  throw new Error(`the ${role} seed account is not configured`);
}

const response = await fetch('http://web:8080/api/auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' },
  body: JSON.stringify(credentials),
  signal: AbortSignal.timeout(10_000),
});
const sessionCookie = response.headers
  .getSetCookie()
  .find((header) => header.startsWith('access_token='))
  ?.split(';')[0];
if (response.status !== 200 || !sessionCookie) {
  throw new Error(`login as ${role} failed with HTTP ${String(response.status)}`);
}
process.stdout.write(sessionCookie);
