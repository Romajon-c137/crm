const assert = require("node:assert/strict");
const { randomUUID, createHmac } = require("node:crypto");
const { verifyEvent } = require("../src/routes/telephony/protocol");
const key = randomUUID(),
  time = String(Math.floor(Date.now() / 1000));
const sample = {
  callId: "qa",
  eventId: "test",
  direction: "inbound",
  phase: "ringing",
  phone: "+15550100000",
  at: new Date().toISOString(),
};
const raw = JSON.stringify(sample);
const signature = createHmac("sha256", key)
  .update("qa." + time + "." + raw)
  .digest("hex");
assert.equal(verifyEvent("qa", key, time, signature, raw).callId, "qa");
assert.throws(() => verifyEvent("qa", key, time, signature, raw + " "));
const config = require.resolve("../src/common/config");
require.cache[config] = {
  exports: {
    AI_KEY_ENCRYPTION_SECRET: Buffer.from(randomUUID()).toString("base64"),
  },
};
const { templatePayload } = require("../src/routes/meta-whatsapp/templates");
const template = {
  name: "qa_test",
  category: "UTILITY",
  language: "ru",
  header: "",
  footer: "",
  body: "Тест",
  buttons: [],
  samples: [],
};
assert(templatePayload(template));
assert.throws(() => templatePayload({ ...template, category: "call" }));
const { delta, conversationKey } = require("../src/routes/wazzup/wazzup-delta");
const rows = [{ name: "foo" }, { name: "bar" }];
const versions = delta(rows, []).map((x) => x.version);
assert.deepEqual(delta([rows[1]], versions), [1]);
assert.notEqual(
  conversationKey("a", "qa", "1"),
  conversationKey("b", "qa", "1"),
);
console.log(
  "PASS SIP signatures, Meta template validation, chat delta and scope",
);
