// Run from backend container root. TEMP tables shadow production tables on this transaction only.
const assert = require("node:assert/strict");
const fromRoot = require("module").createRequire(
  process.cwd() + "/package.json",
);
const { PrismaService } = fromRoot("./dist/src/common/services/prisma.service");
const { TelephonyModule } = fromRoot(
  "./dist/src/routes/telephony/telephony.module",
);
const [Admin] = Reflect.getMetadata("controllers", TelephonyModule);
const db = new PrismaService();
const hours = {
  zone: "Asia/Bishkek",
  start: 8,
  end: 18,
  days: [1, 2, 3, 4, 5],
  exceptions: {
    "2026-12-15": false,
    "2026-12-19": true,
    "2026-12-16": { start: 10, end: 13 },
  },
};
async function run(tx) {
  for (const table of [
    "TelephonyConnection",
    "TelephonyEvent",
    "Contact",
    "User","Role","RolePermission","Permission",
    "Deal",
    "TelephonyExtension",
  ]) {
    await tx.$executeRawUnsafe(
      'CREATE TEMP TABLE "' +
        table +
        '" ON COMMIT DROP AS SELECT * FROM public."' +
        table +
        '" WITH NO DATA',
    );
  }
  await tx.$executeRawUnsafe(
    `INSERT INTO "TelephonyConnection"(id,"tenantId",enabled,name) VALUES ('x','test',true,'x'),('y','test',true,'y')`,
  );
  for(const sql of [
    `INSERT INTO "Role"(id,"tenantId",name) VALUES ('admin','test','ADMIN'),('own','test','Sales'),('all','test','Team')`,
    `INSERT INTO "User"(id,"tenantId","roleId") VALUES ('admin','test','admin'),('alice','test','own'),('bob','test','own'),('lead','test','all')`,
    `INSERT INTO "Permission"(id,subject,action) VALUES ('read-calls','Call','read')`,
    `INSERT INTO "RolePermission"("roleId","permissionId") VALUES ('all','read-calls')`,
    `INSERT INTO "TelephonyExtension"("tenantId","connectionId",extension,"userId") VALUES ('test','x','201','alice')`
  ])await tx.$executeRawUnsafe(sql)
  const api = new Admin(
    {
      telephonyConnection: { findUnique:async()=>({id:"x"}),findMany: async () => [{ id: "x" }, { id: "y" }] },
      $queryRaw: tx.$queryRaw.bind(tx),
    },
    { get: async () => hours },
  );
  async function call(id, at, n, dir = "inbound", answered = false) {
    const time = Date.parse("2026-12-" + at + ":00+06:00"),
      line = dir === "outbound" ? "y" : "x";
    for (const [phase, dt] of [
      ["ringing", 0],
      ["answered", 1],
      ["ended", 5],
    ]) {
      if (!answered && phase === "answered") continue;
      await tx.$executeRaw`INSERT INTO "TelephonyEvent" ("tenantId","connectionId","callId","eventId",phase,phone,direction,at) VALUES ('test',${line},${id},${id + phase},${phase},${n},${dir},${new Date(time + dt * 1000)})`;
    }
  }
  for (const [id, date] of [
    ["open", "14T08:00"],
    ["last", "14T17:59"],
    ["closed", "14T18:00"],
    ["early", "14T07:59"],
    ["holiday", "15T12:00"],
    ["weekend", "20T11:00"],
    ["special", "19T10:00"],
    ["short", "16T13:00"],
  ])
    await call(id, date, "0555111111");
  await call("a", "14T09:00", "0555222222");
  await call("b", "14T09:02", "555222222");
  await call("failed", "14T09:03", "+996555222222", "outbound");
  await call("answered", "14T21:00", "0555444444", "inbound", true);
  const list = (filter = "all", search = "", until = "2027-01-01") =>
    api.journal("test", "2026-12-01", until, "1", filter, search,"","admin");
  assert.equal((await list("missed")).total, 5);
  await call("success", "14T09:04", "+996555222222", "outbound", true);
  await call("again", "14T09:05", "0555222222");
  const all = await list();
  assert.deepEqual(all.counts, {
    all: 14,
    returned: 2,
    inbound: 1,
    outbound: 2,
    missed: 4,
    outside: 5,
    answered: 2,
  });
  for (const [k, n] of Object.entries(all.counts))
    assert.equal((await list(k)).total, n);
  assert.deepEqual((await list("missed")).items.map((c) => c.callId).sort(), [
    "again",
    "last",
    "open",
    "special",
  ]);
  assert.ok(
    (await list("returned", "", "2026-12-14T03:03:00Z")).items.every(
      (c) => c.callback.callId === "success",
    ),
  );
  assert.equal((await list("missed", "222222")).counts.missed, 1);
  await call("overnight", "21T08:10", "996555111111", "outbound", true);
  assert.equal((await list("outside")).total, 0);
  assert.equal((await list("returned")).total, 10);
  assert.equal((await list("missed")).total, 1);
  for (let i = 0; i < 26; i++) await call("page" + i, "22T10:00", "0555666666");
  const second = await api.journal(
    "test",
    "2026-12-01",
    "2027-01-01",
    "2",
    "missed","","","admin",
  );
  assert.equal(second.total, 27);
  assert.equal(second.items.length, 2);
  const first = await list("missed");
  assert.equal(
    new Set([...first.items, ...second.items].map((c) => c.callId)).size,
    27,
  );
  await tx.$executeRawUnsafe(`UPDATE "TelephonyEvent" SET extension='201' WHERE "callId" IN ('a','success')`)
  const byUser=user=>api.journal("test","2026-12-01","2027-01-01","1","all","","",user)
  assert.equal((await byUser("bob")).total,0)
  assert.equal((await byUser("lead")).total,(await list()).total)
  const mine=await byUser("alice")
  assert.equal(mine.total,1)
  assert.equal(mine.items[0].category,"returned")
  assert.equal(mine.items[0].callback,null)
  assert.equal(mine.counts.outbound,0)
  await tx.$executeRawUnsafe(`UPDATE "TelephonyEvent" SET "callId"='1797254459.1' WHERE "callId"='a'`)
  await assert.rejects(api.recording("test","x","1797254459.1","bob"),e=>e.status===404)
  await assert.rejects(byUser("absent"),e=>e.status===401)
  console.log("PASS: channel isolation, recording, role scopes")
  console.log("PASS: schedule, callbacks, filters, pagination");
}
db.$transaction(run, { timeout: 20000 })
  .catch((e) => {
    console.error(e.message.slice(-600));
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
