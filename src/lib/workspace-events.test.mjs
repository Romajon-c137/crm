import assert from "node:assert/strict";
import { test } from "node:test";
import { announceWorkspaceChange, watchWorkspaceChange } from "./workspace-events.ts";

test("restricted browser storage does not interrupt workspace navigation", (t) => {
  const original = globalThis.BroadcastChannel;
  const events = new EventTarget();
  globalThis.window = events;
  t.after(() => {
    globalThis.BroadcastChannel = original;
    delete globalThis.window;
  });
  globalThis.BroadcastChannel = class {
    constructor() { throw new DOMException("Blocked", "SecurityError"); }
  };
  let changes = 0;
  const dispose = watchWorkspaceChange(() => changes++);
  let storageKey;
  events.localStorage = { setItem(key) { storageKey = key; } };
  announceWorkspaceChange();
  assert.equal(storageKey, "crm-workspace-change");
  const event = Object.assign(new Event("storage"), { key: storageKey });
  events.dispatchEvent(event);
  assert.equal(changes, 1);
  dispose();
  events.dispatchEvent(event);
  assert.equal(changes, 1);
  delete events.localStorage;
  assert.doesNotThrow(announceWorkspaceChange);
});
