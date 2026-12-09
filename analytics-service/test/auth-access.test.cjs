require('reflect-metadata');
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { createServer } = require('node:http');
const { Module, Controller, Get } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { PublicRoute } = require('../dist/common/decorators/public.decorator');

class PublicController { health() { return { status: 'ok' }; } }
Controller()(PublicController);
Get('health')(PublicController.prototype, 'health', Object.getOwnPropertyDescriptor(PublicController.prototype, 'health'));
PublicRoute()(PublicController);

let app, upstream, baseUrl;
const calls = new Map();
const timers = new Set();
const originalUrl = process.env.AUTH_SERVICE_URL;
const originalTimeout = process.env.AUTH_TIMEOUT_MS;
before(async () => {
  upstream = createServer((req, res) => {
    assert.equal(req.url, '/auth/verify');
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    const count = (calls.get(token) || 0) + 1;
    calls.set(token, count);
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (['expired', 'revoked', 'invalid'].includes(token)) return reply(401, {});
    if (token === 'down') return reply(503, {});
    if (token === 'disconnect') return req.socket.destroy();
    if (token === 'slow') {
      const timer = setTimeout(() => { timers.delete(timer); reply(200, {}); }, 2000);
      timers.add(timer);
      return;
    }
    if (token === 'redirect') {
      res.writeHead(302, { Location: '/other' }); res.end(); return;
    }
    if (token === 'temporary' && count === 1) return reply(503, {});
    if (token === 'internal') return reply(500, { message: 'private infrastructure detail' });
    if (token === 'malformed') return reply(200, { valid: true });
    if (token === 'denied') return reply(200, { data: { valid: false } });
    reply(200, {
      statusCode: 200,
      data: {
        valid: true,
        user: { id: token === 'missing-id' ? '' : 'user-1', role: 'USER', tokenType: token === 'refresh' ? 'RefreshToken' : 'AccessToken' },
      },
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${upstream.address().port}`;
  process.env.AUTH_TIMEOUT_MS = '100';
  const { CommonModule } = require('../dist/common/common.module');
  class FixtureModule {}
  Module({ imports: [CommonModule], controllers: [PublicController] })(FixtureModule);
  app = await NestFactory.create(FixtureModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  baseUrl = await app.getUrl();
});
after(async () => {
  if (app) await app.close();
  for (const timer of timers) clearTimeout(timer);
  if (upstream) {
    upstream.closeAllConnections();
    await new Promise(resolve => upstream.close(resolve));
  }
  if (originalUrl === undefined) delete process.env.AUTH_SERVICE_URL;
  else process.env.AUTH_SERVICE_URL = originalUrl;
  if (originalTimeout === undefined) delete process.env.AUTH_TIMEOUT_MS;
  else process.env.AUTH_TIMEOUT_MS = originalTimeout;
});

test('public health does not require Auth', async () => {
  assert.equal((await fetch(`${baseUrl}/health`)).status, 200);
});
test('protected endpoint refuses missing token and spoofed identity headers', async () => {
  const response = await fetch(`${baseUrl}/analytics/session`, { headers: { 'x-user-id': 'owner', 'x-user-role': 'ADMIN' } });
  assert.equal(response.status, 401);
});
test('rejects malformed Authorization header', async () => {
  assert.equal((await fetch(`${baseUrl}/analytics/session`, { headers: { Authorization: 'Bearer a b' } })).status, 401);
});
test('uses verified identity, never caller identity headers or query parameters', async () => {
  const response = await fetch(`${baseUrl}/analytics/session?userId=owner`, {
    headers: { Authorization: 'Bearer valid', 'x-user-id': 'owner', 'x-user-role': 'ADMIN' },
  });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, { id: 'user-1' });
});
for (const token of ['expired', 'revoked', 'invalid', 'refresh', 'denied']) {
  test(`${token} token is rejected without retry`, async () => {
    assert.equal((await fetch(`${baseUrl}/analytics/session`, { headers: { Authorization: `Bearer ${token}` } })).status, 401);
    assert.equal(calls.get(token), 1);
  });
}
for (const [token, count] of [['down', 2], ['disconnect', 2], ['slow', 2], ['redirect', 2], ['internal', 1], ['malformed', 1], ['missing-id', 1]]) {
  test(`${token} Auth response fails closed with 503 and bounded attempts`, async () => {
    const response = await fetch(`${baseUrl}/analytics/session`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 503);
    assert.equal(calls.get(token), count);
    const body = await response.json();
    assert.equal(JSON.stringify(body).includes('private infrastructure'), false);
  });
}
test('read-only verification retries one temporary failure', async () => {
  const response = await fetch(`${baseUrl}/analytics/session`, { headers: { Authorization: 'Bearer temporary' } });
  assert.equal(response.status, 200);
  assert.equal(calls.get('temporary'), 2);
});
