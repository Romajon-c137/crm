const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { PrismaClient } = require("../generated/prisma-client/client");
const { PrismaPg } = require("@prisma/adapter-pg");
const host = process.env.WA_TEST_SOCKET;
assert.match(host, /^\/tmp\/wa-test\.\w+$/);
const db = new PrismaClient({
  adapter: new PrismaPg({
    host,
    port: 54892,
    user: "postgres",
    database: "postgres",
  }),
});
const { Calls } = require("../src/routes/whatsapp-calls/state");
const {
  parseSignal,
  phone,
  Astra,
} = require("../src/routes/whatsapp-calls/astra");
const { archive, playback } = require("../src/routes/whatsapp-calls/files");
const ffmpeg = (args, input) =>
  require("child_process").execFileSync("ffmpeg", ["-v", "error", ...args], {
    input,
  });
const fixture = ffmpeg([
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=440:duration=1",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=880:duration=1",
  "-filter_complex",
  "amerge=inputs=2",
  "-f",
  "mp3",
  "pipe:1",
]);
const data = new Map();
const cache = {
  get: async (k) => data.get(k)?.v,
  acquireLock: async (k) => !data.has(k) && !!data.set(k, true),
  releaseLock: async (k) => data.delete(k),
  delete: async (k) => data.delete(k),
  set: async (k, v, ttl) => data.set(k, { v, ttl }),
};
const n = randomUUID(),
  a = "a" + n,
  b = "b" + n,
  number = "+1555010" + String(Date.now()).slice(-4);
let rejects = 0,
  accepted = 0,
  started = 0,
  ended = 0,
  enabled = false;
const api = {
  active: async () => 0,
  create: async () => n,
  pair: async () => {},
  line: async () => ({ number, recording: enabled }),
  recording: async (_, v) => (enabled = enabled || !!v),
  act: async (s, c, o, action) => {
    if (action === "reject") rejects++;
    if (action === "accept") accepted++;
    if (action === "end") ended++;
  },
  offer: async () => "answer",
  start: async () => {
    started++;
    return randomUUID();
  },
  history: async () => [{ callId: n, endedAt: Date.now() }],
  audio: async () => fixture,
};
const photoUrl = "https://pps.whatsapp.net/test.jpeg";
let photoRequests = 0;
api.picture = async (sid, digits) => {
  photoRequests++;
  assert.equal(sid, n);
  assert.equal(digits, number.slice(1));
  return photoUrl;
};
const notices = [];
const notify = (tenantId,id,until,stop) => notices.push({tenantId,id,stop});
const s = new Calls(db, api, cache, 2, true, notify),
  s2 = new Calls(db, api, cache, 2, true, notify);
const user = (tenantId, i) => ({
  tenantId,
  userId: tenantId + i,
  role: "ADMIN",
});
async function main() {
  process.env.WA_ARCHIVE_KEY = randomBytes(32).toString("base64");
  assert.equal(parseSignal('{"type":"message"}'), undefined);
  assert.equal(phone("123456789@lid"), null);
  assert.equal(phone("123456789@g.us"), null);
  assert.equal(phone("996555000000:9@s.whatsapp.net"), "+996555000000");
  await assert.rejects(new Astra().audio("../x"));
  for (const tenantId of [a, b]) {
    await db.tenant.create({
      data: { id: tenantId, name: "QA", slug: tenantId },
    });
    await db.role.create({ data: { tenantId, id: tenantId, name: "ADMIN" } });
    for (const i of [1, 2]) {
      const id = tenantId + i,
        email = id + "@example.invalid";
      await db.identity.create({ data: { id, email, name: "QA" } });
      await db.user.create({
        data: {
          id,
          identityId: id,
          name: "QA",
          tenantId,
          roleId: tenantId,
          email,
        },
      });
    }
    await db.contact.create({
      data: { tenantId, ownerId: tenantId + 1, name: "QA", phone: number },
    });
  }
  await s.access(user(a, 1));
  await assert.rejects(s.access({ ...user(a, 1), role: "SALES_REP" }));
  const adapter = new Astra();
  adapter.request = async (path) => {
    assert.equal(path, "/api/sessions");
    return {
      json: async () => ({
        sessions: [
          {
            id: n,
            jid: number.slice(1) + "@s.whatsapp.net",
            paired: true,
            state: "open",
            recording: true,
            sip_pass: "removed",
          },
        ],
      }),
    };
  };
  assert.deepEqual(await adapter.line(n), {
    number,
    recording: true,
    duplicate: false,
  });

  adapter.request = async (path) => {
    assert.equal(path, "/api/sessions/" + n + "/contacts/" + number.slice(1) + "/picture?preview=true");
    return { json: async () => ({ url: "https://pps.whatsapp.net.example.org/picture" }) };
  };
  assert.equal(await adapter.picture(n, number.slice(1)), null);
  await assert.rejects(adapter.picture(n, "../x"));
  await assert.rejects(s.access({ ...user(a, 1), tenantId: b }));
  for (const invalid of ["", "123", "9903737361", "+996123", "abc"])
    await assert.rejects(s.pair(a, invalid));
  assert.equal(
    (await Promise.allSettled([s.pair(a, number), s2.pair(a, number)])).filter(
      (x) => x.status === "fulfilled",
    ).length,
    1,
  );
  await assert.rejects(s.pair(a, number));
  const line = () => db.waLine.findUnique({ where: { tenantId: a } });
  await s.event({ type: "session-qr", sessionId: n, qr: "synthetic" });
  assert.equal(data.get("wa:qr:" + (await line()).generation).ttl, 60);
  const second = await db.waLine.create({
    data: { tenantId: b, sid: b, generation: b, state: "pairing" },
  });
  await s.refresh(await line());
  await cache.set("wa:expected:" + b, "+15550000000", 600);
  await s.refresh(second);
  assert.equal((await db.waLine.findUnique({ where: { tenantId: b } })).state, "mismatch");
  await cache.set("wa:expected:" + b, number, 600);
  await assert.rejects(s.refresh({...second, state: "mismatch"}));
  assert.equal(
    (await db.waLine.findUnique({ where: { tenantId: b } })).phone,
    null,
  );

  await s.refresh(await line());
  assert.equal((await line()).state, "ready");
  const e = {
    type: "incoming",
    source: "whatsapp",
    sessionId: n,
    id: n,
    phone: number,
    video: false,
    offeredAt: Date.now() + 1,
  };
  await s.event({ ...e, sessionId: b });
  await Promise.all([s.event(e), s2.event(e)]);
  const row = await db.waCall.findFirstOrThrow({ where: { tenantId: a } });
  assert.equal(await db.waCall.count({ where: { tenantId: a } }), 1);
  assert.equal(await db.waCall.count({ where: { tenantId: b } }), 0);
  assert.equal(
    (await db.contact.findUnique({ where: { id: row.contactId } })).tenantId,
    a,
  );
  assert.equal(photoRequests, 1);
  assert.equal(await s2.callerPhoto(a, row.id), photoUrl);
  assert.equal(await s2.callerPhoto(b, row.id), undefined);
  await assert.rejects(s.accept(user(b, 1), row.id));
  const results = await Promise.allSettled([
    s.accept(user(a, 1), row.id),
    s2.accept(user(a, 2), row.id),
    s2.accept(user(a, 1), row.id),
  ]);
  assert.equal(accepted, 1);
  assert.deepEqual(notices, [{tenantId:a,id:row.id,stop:false},{tenantId:a,id:row.id,stop:true}]);
  const grant = results.find((x) => x.status === "fulfilled").value;
  const owner = {
    ...user(a, 1),
    userId: (await db.waCall.findUnique({ where: { id: row.id } })).operator,
  };
  await assert.rejects(s.signal(user(b, 1), row.id, grant.ticket, "v=0"));
  await s.signal(owner, row.id, grant.ticket, "v=0");
  await assert.rejects(s2.signal(owner, row.id, grant.ticket, "v=0"));
  await s.event({
    type: "call-status",
    sessionId: n,
    id: n,
    status: "connected",
  });
  await s.end(owner, row.id);
  assert.equal(ended, 1);
  await s.finish(a, n, n, Date.now() + 370000, "done");
  await s.event({
    type: "call-status",
    sessionId: n,
    id: n,
    status: "ringing",
  });
  const final = await db.waCall.findUnique({ where: { id: row.id } });
  assert.equal(final.status, "completed");
  await s2.end(owner, row.id);
  assert.equal(ended, 1);
  await assert.rejects(s2.end(user(b, 1), row.id));
  await assert.rejects(s2.end(user(a, owner.userId === a + 1 ? 2 : 1), row.id));
  assert(final.seconds >= 370);
  const original = api.audio;
  api.audio = async () => {
    throw Error("processing");
  };
  await archive(s);
  const whereFile = { tenantId: a, callId: row.id };
  assert.equal(
    (await db.waFile.findFirst({ where: whereFile })).status,
    "pending",
  );
  await db.waFile.updateMany({
    where: whereFile,
    data: { retryAt: new Date(0) },
  });
  api.audio = original;
  await Promise.all([archive(s), archive(s2)]);
  const stored = await db.waFile.findFirst({ where: whereFile });
  assert.equal(stored.status, "ready");
  assert.notDeepEqual(Buffer.from(stored.data), fixture);
  const played = await playback(s, owner, row.id, "audio");
  assert.deepEqual(played.bytes, fixture);
  assert(
    ffmpeg(["-f", "mp3", "-i", "pipe:0", "-f", "s16le", "pipe:1"], played.bytes)
      .length > 160000,
  );
  await assert.rejects(
    playback(
      s,
      { ...owner, role: "MANAGER" },
      row.id,
      "audio",
      undefined,
      true,
    ),
  );

  await assert.rejects(playback(s, user(b, 1), row.id, "audio"));
  assert.equal(
    (await playback(s, owner, row.id, "audio", "bytes=0-2")).bytes.toString(),
    "ID3",
  );
  await assert.rejects(playback(s, owner, row.id, "audio", "bytes=99999999-"));
  assert.equal(await db.waAudit.count({ where: { tenantId: a } }), 2);
  const tampered = Buffer.from(stored.data);
  tampered[20] ^= 1;
  await db.waFile.updateMany({ where: whereFile, data: { data: tampered } });
  await assert.rejects(playback(s, owner, row.id, "audio"));
  await db.waFile.updateMany({
    where: whereFile,
    data: { expires: new Date(0) },
  });
  await archive(s);
  assert.equal(await db.waFile.count({ where: whereFile }), 0);
  await db.pipeline.create({
    data: { id: "default-" + a, tenantId: a, name: "QA", isDefault: true },
  });
  await db.pipelineStage.create({
    data: {
      tenantId: a,
      pipelineId: "default-" + a,
      name: "Open",
      order: 0,
      probability: 0,
    },
  });
  const unknown = {
    ...e,
    id: "unknown" + a,
    phone: "+1555020" + number.slice(-4),
  };
  await Promise.all([s.event(unknown), s2.event(unknown)]);
  await s.finish(a, n, unknown.id, Date.now(), "timeout");
  assert.equal(await db.deal.count({ where: { tenantId: a } }), 1);
  assert.equal(
    await db.waCall.count({ where: { tenantId: a, status: "missed" } }),
    1,
  );
  assert.equal(await db.message.count({ where: { tenantId: a } }), 0);
  assert.equal(await db.telephonyEvent.count({ where: { tenantId: a } }), 0);
  await s.event({ ...e, id: a });
  const next = await db.waCall.findFirstOrThrow({ where: { providerId: a } });
  await s.presence(user(a, 1));
  await s2.presence(user(a, 2));
  await s.decline(user(a, 1), next.id);
  await assert.rejects(s.accept(user(a, 1), next.id));
  await s2.accept(user(a, 2), next.id);
  assert.equal(accepted, 2);
  await s.finish(a, n, a, Date.now(), "done");
  const rejected = { ...e, id: randomUUID() };
  await s.event(rejected);
  const rejectId = (
    await db.waCall.findFirstOrThrow({ where: { providerId: rejected.id } })
  ).id;
  await Promise.all([
    s.decline(user(a, 1), rejectId),
    s2.decline(user(a, 2), rejectId),
  ]);
  assert.equal(rejects, 1);
  await s.finish(a, n, rejected.id, Date.now(), "done");
  const key = randomUUID();
  await s.start(user(a, 1), number, key);
  await s2.start(user(a, 1), number, key);
  assert.equal(started, 1);
  await db.waCall.updateMany({
    where: { tenantId: a, requestKey: key },
    data: { createdAt: new Date(Date.now() - 100000) },
  });
  await s2.reconcile(await line());
  assert.equal(
    await db.waCall.count({ where: { tenantId: a, endedAt: null } }),
    0,
  );
  const externalId = randomUUID();
  await s.event({ ...e, id: externalId, offeredAt: Date.now() });
  const external = await db.waCall.findFirstOrThrow({ where: { providerId: externalId } });
  const answeredElsewhere = { type: "call-status", sessionId: n, id: externalId, status: "connected", owner: "other" };
  await s.event(answeredElsewhere);
  await s.event(answeredElsewhere);
  assert.deepEqual(notices.filter(item => item.id === external.id).map(item => item.stop), [false, true]);
  await s.finish(a, n, externalId, Date.now(), "done");
  const expired = randomUUID();
  await s.event({ ...e, id: expired, offeredAt: Date.now() });
  const old = await db.waCall.findFirstOrThrow({ where: { providerId: expired } });
  await db.waCall.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 41000) } });
  await assert.rejects(s.accept(user(a, 1), old.id), { status: 409 });
  await s.finish(a, n, expired, Date.now(), "timeout");
  enabled = false;
  await assert.rejects(s.start(user(a, 2), number, randomUUID()));
  assert.equal(started, 1);
  console.log(
    "PASS isolated PostgreSQL: pair, scope, replay, race, skip, grant, duration, archive, Range, audit, retry",
  );
}
main()
  .catch((e) => {
    console.error(
      e.name,
      e.code,
      e.message.slice(-200),
      e.stack
        .split("\n")
        .filter((x) => x.includes("whatsapp-calls.cjs"))
        .slice(-2),
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
