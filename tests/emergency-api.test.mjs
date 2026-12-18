import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getIncident, actOnIncident, getIncidentLocation, getIncidentResponseRoute, getSavedIncidentResponseRoute, getHistoricalFallLocation, getIncidentMediaSession, getIncidentRouting, retryIncidentRouting, getIncidentSnapshot, hasIncidentSnapshot } from '../src/features/operations/emergencyApi.js';

const storage = new Map();
globalThis.localStorage = globalThis.sessionStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
storage.set('mediassist-rover.session', JSON.stringify({ account: { accountId: 'actor', role: 'ADMIN' }, tokens: { accessToken: 'fixture-only' } }));
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

const fall = { incidentType: 'AI_SUSPECTED_FALL', incidentId: 'fall-1', sourceEvidenceRef: '/api/v1/emergency-incidents/fall-1/snapshot' };
const admin = { role: 'ADMIN', accountId: 'actor' };
test('only the exact relative path of the selected fall can trigger a private snapshot request', async () => {
  const requests = [];
  globalThis.fetch = async url => { requests.push(url); return new Response(); };
  assert.equal(hasIncidentSnapshot(fall, { ...admin, role: 'STAFF' }), false);
  for (const incident of [
    { ...fall, sourceEvidenceRef: null }, { ...fall, incidentType: 'SOS' }, { ...fall, incidentId: 'fall-2' },
    { ...fall, sourceEvidenceRef: 'https://media.example.test' + fall.sourceEvidenceRef },
    { ...fall, sourceEvidenceRef: fall.sourceEvidenceRef + '?size=large' },
  ]) {
    assert.equal(hasIncidentSnapshot(incident, admin), false);
    assert.equal(await getIncidentSnapshot(incident), null);
  }
  assert.deepEqual(requests, []);
});

test('closed incidents load authenticated JPEG bytes and previously saved locations, including abort signal', async () => {
  const signal = new AbortController().signal;
  const jpeg = Uint8Array.of(255, 216, 255, 217);
  const paths = [];
  globalThis.fetch = async (url, options) => {
    paths.push(new URL(url).pathname);
    assert.equal(options.signal, signal);
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.get('Authorization'), 'Bearer fixture-only');
    return url.endsWith('/saved') ? Response.json({ status: 'FOUND' })
      : new Response(jpeg, { headers: { 'Content-Type': 'image/jpeg' } });
  };
  const image = await getIncidentSnapshot({ ...fall, status: 'CLOSED' }, signal);
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()), jpeg);
  await getSavedIncidentResponseRoute(fall.incidentId, signal);
  assert.deepEqual(paths, [fall.sourceEvidenceRef, '/api/v1/emergency-incidents/fall-1/response-route/saved']);
});

test('historical falls use the observation first and fall back to saved routes only on older servers', async () => {
  const base = '/api/v1/emergency-incidents/fall-1';
  const signal = new AbortController().signal;
  for (const status of [200, 403, 404, 422, 503]) {
    const paths = [];
    globalThis.fetch = async (url, options) => {
      paths.push(new URL(url).pathname);
      assert.equal(options.signal, signal);
      assert.equal(options.method, 'GET');
      return url.endsWith('/saved') ? Response.json({ status: 'FOUND' }) : Response.json({ status: 'PREVIEW' }, { status });
    };
    const request = getHistoricalFallLocation(fall.incidentId, signal);
    if (status === 200 || status === 422) assert.equal((await request).status, status === 200 ? 'PREVIEW' : 'FOUND');
    else await assert.rejects(request, { status });
    assert.deepEqual(paths, status === 422 ? [base + '/location', base + '/response-route/saved'] : [base + '/location']);
  }
});

test('invalid and unavailable frames cannot be rendered as evidence', async () => {
  for (const [type, size] of [['text/html', 100], ['image/jpeg', 0], ['image/jpeg', 256 * 1024 + 1]]) {
    globalThis.fetch = async () => new Response(new Uint8Array(size), { headers: { 'Content-Type': type } });
    await assert.rejects(getIncidentSnapshot(fall), /không hợp lệ/);
  }
  for (const status of [403, 404]) {
    globalThis.fetch = async () => new Response('', { status });
    await assert.rejects(getIncidentSnapshot(fall), { status });
  }
});

test('routing preview is read-only and retry sends the incident version to the exact incident', async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ path: new URL(url).pathname, ...options });
    return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
  };
  const signal = new AbortController().signal;
  await getIncidentRouting('specific-id', signal);
  await retryIncidentRouting('specific-id', 7, signal);
  assert.equal(calls[0].path, '/api/v1/emergency-incidents/specific-id/routing');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[1].path, '/api/v1/emergency-incidents/specific-id/retry-routing');
  assert.equal(calls[1].method, 'POST');
  assert.deepEqual(JSON.parse(calls[1].body), { rowVersion: 7 });
  assert.equal(calls.every(call => call.signal === signal), true);
});

test('incident lifecycle uses authenticated BE endpoints, optional note body and cancellable reads', async () => {
  const calls = [], signal = new AbortController().signal;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: new URL(url), ...options });
    assert.equal(options.headers.get('Authorization'), 'Bearer fixture-only');
    return new Response(JSON.stringify({ incidentId: 'incident' }), { headers: { 'Content-Type': 'application/json' } });
  };
  await getIncident('incident', signal);
  for (const action of ['acknowledge', 'start', 'confirm', 'resolve', 'close', 'false-alarm']) await actOnIncident('incident', action, { note: '  Kết quả thực tế  ', signal });
  await getIncidentLocation('incident', signal); await getIncidentResponseRoute('incident', signal); await getIncidentMediaSession('session', signal);
  assert.equal(calls[0].url.pathname, '/api/v1/emergency-incidents/incident');
  assert.equal(calls.every(call => call.signal === signal), true);
  for (const call of calls.filter(call => call.method === 'POST')) {
    const action = call.url.pathname.split('/').at(-1);
    assert.deepEqual(call.body && JSON.parse(call.body), ['resolve', 'false-alarm'].includes(action) ? { resolutionNote: 'Kết quả thực tế' } : undefined);
  }
  assert.deepEqual(calls.slice(-3).map(call => call.url.pathname), ['/api/v1/emergency-incidents/incident/location', '/api/v1/emergency-incidents/incident/response-route', '/api/v1/media-sessions/session']);
  assert.throws(() => actOnIncident('incident', 'invalid'), /không hợp lệ/);
});
