import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, saveSession, getSession, clearSession, logoutSession, ApiError } from '../src/lib/api.ts';

const data = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key),
}});
globalThis.window = new EventTarget();
const original = { accessToken: 'old-access', refreshToken: 'old-refresh', accessTokenExpiresAtUtc: new Date(Date.now() + 600000).toISOString(), userId: '1', email: 'student@example.test', roles: ['Student'] };
const renewed = { ...original, accessToken: 'new-access', refreshToken: 'new-refresh' };
const json = (body, status = 200) => Response.json(body, { status });
beforeEach(() => data.clear());

test('invalid stored JSON is treated as signed out', () => {
  localStorage.setItem('kognia.session', '{"accessToken":"invalid"}');
  assert.equal(getSession(), null);
});

test('concurrent expired requests rotate only once', async () => {
  saveSession({ ...original, accessTokenExpiresAtUtc: new Date(0).toISOString() });
  let rotations = 0;
  globalThis.fetch = async (url, init) => {
    if (url.endsWith('/refresh')) { rotations++; return json(renewed); }
    assert.equal(init.headers.get('Authorization'), 'Bearer new-access');
    return json({ ok: true });
  };
  await Promise.all([api('/api/a'), api('/api/b')]);
  assert.equal(rotations, 1);
  assert.equal(getSession().refreshToken, 'new-refresh');
});

test('401 refreshes once and retries with the new token', async () => {
  saveSession(original);
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    if (url.endsWith('/refresh')) return json(renewed);
    return init.headers.get('Authorization') === 'Bearer old-access' ? json({}, 401) : json({ ok: true });
  };
  assert.deepEqual(await api('/api/protected'), { ok: true });
  assert.equal(calls, 3);
});

test('403 does not refresh or leak server error details', async () => {
  saveSession(original);
  let calls = 0;
  globalThis.fetch = async () => { calls++; return json({ stack: 'secret' }, 403); };
  await assert.rejects(api('/api/admin'), error => error instanceof ApiError && error.status === 403 && !error.message.includes('secret'));
  assert.equal(calls, 1);
  assert.equal(getSession().refreshToken, 'old-refresh');
});

test('invalid refresh clears session', async () => {
  saveSession(original);
  globalThis.fetch = async () => json({}, 401);
  await assert.rejects(api('/api/protected'), error => error.status === 401);
  assert.equal(getSession(), null);
});

test('logout revokes refresh and clears locally even offline', async () => {
  saveSession(original);
  globalThis.fetch = async (url, init) => {
    assert.match(url, /logout$/);
    assert.deepEqual(JSON.parse(init.body), { refreshToken: 'old-refresh' });
    throw new Error('offline');
  };
  await logoutSession();
  assert.equal(getSession(), null);
});

test('logout during refresh cannot resurrect the session', async () => {
  saveSession({ ...original, accessTokenExpiresAtUtc: new Date(0).toISOString() });
  let release, started;
  const refreshStarted = new Promise(resolve => { started = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  let revoked;
  globalThis.fetch = async (url, init) => {
    if (url.endsWith('/refresh')) { started(); await pending; return json(renewed); }
    if (url.endsWith('/logout')) { revoked = JSON.parse(init.body).refreshToken; return new Response(null, { status: 204 }); }
    assert.fail('Protected request should not proceed after logout');
  };
  const request = api('/api/private');
  await refreshStarted;
  clearSession();
  release();
  await assert.rejects(request, error => error.status === 401);
  assert.equal(getSession(), null);
  assert.equal(revoked, 'new-refresh');
});
