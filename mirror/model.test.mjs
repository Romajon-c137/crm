import test from "node:test";
import assert from "node:assert/strict";
import { seed, schema, reply } from "./model.ts";

test("demo data round-trips and resets independently", () => {
  const data = seed(false);
  assert.deepEqual(schema.parse(JSON.parse(JSON.stringify(data))), data);
  data.deals[0].stage = 3;
  assert.equal(seed(false).deals[0].stage, 0);
  assert.equal(schema.safeParse({ ...data, people: [] }).success, false);
  assert.equal(schema.safeParse({ ...data, stages: [] }).success, false);
});
test("simulated chat responds in the contact's language", () => {
  const data = seed(true);
  for (const person of data.people) {
    person.messages.push({ mine: true, text: "15000 сом" });
    assert.match(reply(person), person.ky ? /Баасы/ : /Цена/);
  }
});
