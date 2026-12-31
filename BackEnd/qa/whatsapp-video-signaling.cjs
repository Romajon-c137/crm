const assert = require("node:assert/strict");
const { Calls } = require("../src/routes/whatsapp-calls/state");
const { Astra, parseSignal } = require("../src/routes/whatsapp-calls/astra");
const { ConflictException, ServiceUnavailableException } = require("@nestjs/common");

const actors = {
  owner: { tenantId: "a", userId: "owner", role: "ADMIN" },
  other: { tenantId: "a", userId: "other", role: "ADMIN" },
  foreign: { tenantId: "b", userId: "owner", role: "ADMIN" },
};
const lines = [
  { tenantId: "a", generation: "gen-a", sid: "session-a", state: "ready" },
  { tenantId: "b", generation: "gen-b", sid: "session-b", state: "ready" },
];
const rows = [];
function row(id, opts = {}) {
  const value = {
    id, tenantId: "a", generation: "gen-a", sid: "session-a",
    providerId: "provider-" + id, ownerToken: "token-" + id,
    operator: "owner", video: true, direction: "outbound",
    status: "connected", answeredAt: new Date(), endedAt: null, ticket: null,
    ...opts,
  };
  rows.push(value);
  return value;
}
const find = (items, query) => {
  const item = items.find(item => Object.entries(query.where).every(([k, v]) => item[k] === v));
  if (!item) return null;
  return query.select
    ? Object.fromEntries(Object.keys(query.select).map(k => [k, item[k]]))
    : { ...item };
};
const db = {
  waLine: { findUnique: async q => find(lines, q), findFirst: async q => find(lines, q) },
  waCall: { findFirst: async q => find(rows, q) },
};
const data = new Map(), locks = new Map();
const cache = {
  get: async k => data.get(k),
  set: async (k, v) => data.set(k, v),
  acquireLock: async (k, token) => {
    if (locks.has(k)) return false;
    locks.set(k, token);
    return true;
  },
  releaseLock: async (k, token) => {
    if (locks.get(k) === token) locks.delete(k);
  },
};
const calls = [];
let gate = null, failure = null;
const api = {
  videoAction: async (sid, id, owner, action) => {
    calls.push({ sid, id, owner, action });
    if (gate) await gate;
    if (failure) throw failure;
  },
};
const s = new Calls(db, api, cache, 90, true);
const s2 = new Calls(db, api, cache, 90, true);
const disabled = new Calls(db, api, cache, 90, false);
const idle = {
  kind: "state", localVideo: false, peerVideo: true,
  upgradeIncoming: false, upgradeOutgoing: false,
};
const evt = (r, update = {}, sid = r.sid) => ({
  type: "video-state", sessionId: sid, id: r.providerId, ...idle, ...update,
});
async function test() {
  const out = row("out", { status: "ringing", answeredAt: null });
  assert.deepEqual(parseSignal(JSON.stringify(evt(out))).localVideo, false);
  const noFlag = evt(out);
  delete noFlag.localVideo;
  assert.equal(parseSignal(JSON.stringify(noFlag)), undefined);
  assert.equal(parseSignal(JSON.stringify(evt(out, { localVideo: "false" }))), undefined);

  assert.equal(await s.event(evt(out, {}, "session-b")), undefined);
  assert.equal(await s.event({ ...evt(out), id: "unrelated" }), undefined);
  assert.equal(await s.event(evt(out)), actors.owner.userId);
  assert.deepEqual((await s.videoStatus(actors.owner, out.id)).state, idle);
  await assert.rejects(s.videoStatus(actors.other, out.id), { status: 404 });
  await assert.rejects(s.videoStatus(actors.foreign, out.id), { status: 404 });
  await assert.rejects(s.changeVideo(actors.owner, out.id, "request"), { status: 409 });

  out.status = "connected";
  out.answeredAt = new Date();
  const missing = row("missing");
  await assert.rejects(s.changeVideo(actors.owner, missing.id, "request"), { status: 409 });
  const staleGeneration = row("repaired", { generation: "old" });
  assert.equal(await s.event(evt(staleGeneration)), undefined);
  await assert.rejects(s.videoStatus(actors.owner, staleGeneration.id), { status: 409 });
  const audio = row("audio", { video: false });
  assert.equal(await s.event(evt(audio)), undefined);
  await assert.rejects(s.changeVideo(actors.owner, audio.id, "request"), { status: 404 });
  await assert.rejects(disabled.changeVideo(actors.owner, out.id, "request"), { status: 403 });
  assert.equal(calls.length, 0);

  const starting = row("starting", { providerId: null, status: "starting", answeredAt: null });
  const early = { ...evt(starting), id: "early-provider" };
  assert.equal(await s.event(early), undefined);
  await assert.rejects(s.videoStatus(actors.owner, starting.id), { status: 404 });
  starting.providerId = early.id;
  starting.status = "connected";
  starting.answeredAt = new Date();
  assert.deepEqual((await s.videoStatus(actors.owner, starting.id)).state, idle);
  await s.event(evt(starting, { localVideo: true }));
  assert.equal((await s.videoStatus(actors.owner, starting.id)).state.localVideo, true);

  let unblock;
  gate = new Promise(resolve => { unblock = resolve; });
  const request = s.changeVideo(actors.owner, out.id, "request");
  // Wait until the mocked provider received the first action (simulates another process).
  while (!calls.length) await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await s2.changeVideo(actors.owner, out.id, "request"), { state: idle, pending: true });
  assert.deepEqual(calls, [{
    sid: out.sid, id: out.providerId, owner: out.ownerToken, action: "request",
  }]);
  await s.event(evt(out, { upgradeOutgoing: true }));
  unblock();
  assert.equal((await request).state.upgradeOutgoing, true);
  gate = null;
  await s.event(evt(out, { localVideo: true }));
  assert.equal((await s2.changeVideo(actors.owner, out.id, "request")).pending, false);
  assert.equal(calls.length, 1);

  const inbound = row("in", { direction: "inbound" });
  await s.event(evt(inbound, { kind: "upgrade-request", upgradeIncoming: true }));
  await assert.rejects(s.changeVideo(actors.owner, inbound.id, "request"), { status: 409 });
  await s.changeVideo(actors.owner, inbound.id, "accept");
  assert.equal((await s2.changeVideo(actors.owner, inbound.id, "accept")).pending, true);
  assert.equal(calls.filter(a => a.id === inbound.providerId).length, 1);
  assert.equal(calls.at(-1).action, "accept");
  inbound.endedAt = new Date();
  await assert.rejects(s.changeVideo(actors.owner, inbound.id, "accept"), { status: 404 });
  assert.equal(await s.event(evt(inbound)), undefined);

  const ambiguous = row("ambiguous");
  await s.event(evt(ambiguous));
  failure = new ServiceUnavailableException();
  await assert.rejects(s.changeVideo(actors.owner, ambiguous.id, "request"), { status: 503 });
  failure = null;
  assert.equal((await s2.changeVideo(actors.owner, ambiguous.id, "request")).pending, true);
  assert.equal(calls.filter(a => a.id === ambiguous.providerId).length, 1);

  const conflict = row("conflict");
  await s.event(evt(conflict));
  failure = new ConflictException();
  await assert.rejects(s.changeVideo(actors.owner, conflict.id, "request"), { status: 409 });
  failure = null;
  await s2.changeVideo(actors.owner, conflict.id, "request");
  assert.equal(calls.filter(a => a.id === conflict.providerId).length, 2);

  // No live HTTP: the adapter's fetch is entirely synthetic.
  const originalFetch = global.fetch;
  const oldKey = process.env.WACALLS_API_KEY;
  process.env.WACALLS_API_KEY = "synthetic-only";
  let status = 200;
  global.fetch = async (url, options) => {
    assert.equal(url, "http://127.0.0.1:18080/api/sessions/session-a/calls/provider-out/video/request");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["X-Client-Id"], out.ownerToken);
    assert.equal(options.body, "{}");
    return new Response(null, { status });
  };
  try {
    const adapter = new Astra();
    await adapter.videoAction(out.sid, out.providerId, out.ownerToken, "request");
    status = 409;
    await assert.rejects(adapter.videoAction(out.sid, out.providerId, out.ownerToken, "request"), { status: 409 });
    status = 404;
    await assert.rejects(adapter.videoAction(out.sid, out.providerId, out.ownerToken, "request"), { status: 409 });
    status = 500;
    await assert.rejects(adapter.videoAction(out.sid, out.providerId, out.ownerToken, "request"), { status: 503 });
  } finally {
    global.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.WACALLS_API_KEY;
    else process.env.WACALLS_API_KEY = oldKey;
  }
  console.log("PASS video signaling: explicit state, tenant/operator/current line, connected guard, concurrent actions, ambiguity, provider route and errors");
}
test().catch(error => { console.error(error); process.exitCode = 1; });
