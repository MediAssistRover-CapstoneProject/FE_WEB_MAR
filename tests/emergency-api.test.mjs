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

test('historical falls use the observation first and still work on older servers', async () => {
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

const history = { ...fall, status: 'CLOSED', mapId: 'map-1', occurredAt: '2026-12-18T03:40:15Z', xM: 0, yM: -1.25 };
const preview = { status: 'PREVIEW', unit: 'cm', mapId: history.mapId, mapAssetHash: 'asset-1',
  destinationCapturedAt: '2026-12-18T03:40:18Z', patientLocation: { xCm: 0, yCm: -125 } };
const savedPair = { ...preview, status: 'FOUND', destinationBasis: 'PATIENT_RGBD_NEARBY_WALKABLE',
  robotObservationLocation: { xCm: -50, yCm: 0 }, destination: { xCm: 10, yCm: -126 }, distanceCm: 125,
  points: [{ xCm: 0, yCm: 0 }, { xCm: 10, yCm: -126 }] };

test('history recovers a whole matching RGB-D observation without the saved walking route', async () => {
  const signal = new AbortController().signal;
  for (const location of [preview, { ...preview, patientLocation: null, robotObservationLocation: savedPair.robotObservationLocation },
    { ...preview, status: 'UNAVAILABLE', patientLocation: null, destinationCapturedAt: null }]) {
    const paths = [];
    globalThis.fetch = async (url, options) => {
      assert.equal(options.signal, signal);
      paths.push(new URL(url).pathname);
      return Response.json(url.endsWith('/saved') ? savedPair : location);
    };
    const result = await getHistoricalFallLocation(history.incidentId, signal, history);
    assert.deepEqual(result, { ...preview, destinationBasis: 'PATIENT_RGBD', robotObservationLocation: savedPair.robotObservationLocation });
    assert.deepEqual(paths, ['/api/v1/emergency-incidents/fall-1/location', '/api/v1/emergency-incidents/fall-1/response-route/saved']);
  }
});

test('no extra lookup for complete, estimated, out-of-scope or unsupported observations', async () => {
  for (const [incident, location] of [
    [{ ...history, incidentId: 'other' }, preview], [{ ...history, incidentType: 'SOS' }, preview],
    [{ ...history, status: 'IN_PROGRESS' }, preview], [{ ...history, xM: null }, preview], [{ ...history, yM: '0' }, preview],
    [history, { ...preview, mapId: 'other' }], [history, { ...preview, unit: 'm' }], [history, { ...preview, mapAssetHash: '' }],
    [history, { ...preview, robotObservationLocation: savedPair.robotObservationLocation }],
    [history, { ...preview, estimatedPatientLocation: preview.patientLocation, patientLocation: null }],
    [history, { ...preview, patientLocation: { xCm: 1, yCm: -125 } }],
  ]) {
    const calls = [];
    globalThis.fetch = async url => { calls.push(new URL(url).pathname); return Response.json(location); };
    assert.deepEqual(await getHistoricalFallLocation(history.incidentId, undefined, incident), location);
    assert.deepEqual(calls, ['/api/v1/emergency-incidents/fall-1/location']);
  }
});

test('history rejects incomplete or conflicting saved samples', async () => {
  for (const change of [
    { incidentId: 'other' }, { mapId: 'other' }, { mapAssetHash: 'changed' }, { unit: 'm' }, { status: 'UNAVAILABLE' },
    { destinationBasis: 'ROBOT_VIEWPOINT' }, { patientLocation: null }, { patientLocation: { xCm: 0, yCm: -124.999 } },
    { robotObservationLocation: { xCm: 1, yCm: null } }, { destinationCapturedAt: '2026-12-18T03:40:17Z' },
    { destinationCapturedAt: null },
  ]) {
    globalThis.fetch = async url => Response.json(url.endsWith('/saved') ? { ...savedPair, ...change } : preview);
    assert.deepEqual(await getHistoricalFallLocation(history.incidentId, undefined, history), preview);
  }
  const robotOnly = { ...preview, patientLocation: null, robotObservationLocation: { xCm: -49, yCm: 0 } };
  globalThis.fetch = async url => Response.json(url.endsWith('/saved') ? savedPair : robotOnly);
  assert.deepEqual(await getHistoricalFallLocation(history.incidentId, undefined, history), robotOnly);
  const empty = { ...preview, status: 'UNAVAILABLE', patientLocation: null, destinationCapturedAt: null };
  globalThis.fetch = async url => Response.json(url.endsWith('/saved') ? savedPair : empty);
  for (const occurredAt of ['2026-12-18T03:40:05Z', '2026-12-18T03:40:19Z', null]) {
    assert.deepEqual(await getHistoricalFallLocation(history.incidentId, undefined, { ...history, occurredAt }), empty);
  }
});

test('missing optional route preserves a partial observation, access errors and cancellation propagate', async () => {
  const session = storage.get('mediassist-rover.session');
  try {
    for (const status of [404, 503, 403, 401]) {
      globalThis.fetch = async url => url.endsWith('/saved') ? new Response('', { status }) : Response.json(preview);
      const request = getHistoricalFallLocation(history.incidentId, undefined, history);
      if (status === 401 || status === 403) await assert.rejects(request, { status });
      else assert.deepEqual(await request, preview);
    }
  } finally { storage.set('mediassist-rover.session', session); }
  globalThis.fetch = async url => {
    if (url.endsWith('/saved')) throw new DOMException('Cancelled', 'AbortError');
    return Response.json(preview);
  };
  await assert.rejects(getHistoricalFallLocation(history.incidentId, undefined, history), { name: 'AbortError' });
  const controller = new AbortController();
  const calls = [];
  globalThis.fetch = async url => { calls.push(url); controller.abort(); return Response.json(preview); };
  await assert.rejects(getHistoricalFallLocation(history.incidentId, controller.signal, history), { name: 'AbortError' });
  assert.equal(calls.length, 1);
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
