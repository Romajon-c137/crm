const assert = require("node:assert/strict");
const fs = require("node:fs");
const esbuild = require("esbuild");
const path = require("node:path");
const file = path.join(__dirname, "../src/components/wa-calls/video-state.ts");
const code = esbuild.transformSync(fs.readFileSync(file, "utf8"), {
  loader: "ts", format: "cjs", target: "es2022",
}).code;
const moduleForTest = { exports: {} };
new Function("module", "exports", code)(moduleForTest, moduleForTest.exports);
const { nextVideoAction } = moduleForTest.exports;
const connected = { video: true, direction: "outbound", status: "connected" };
const off = { kind: "state", peerVideo: false, localVideo: false, upgradeIncoming: false, upgradeOutgoing: false };
assert.equal(nextVideoAction({ ...connected, videoState: null }, true), undefined);
assert.equal(nextVideoAction({ ...connected, videoState: off }, false), undefined);
assert.equal(nextVideoAction({ ...connected, status: "ringing", videoState: off }, true), undefined);
assert.equal(nextVideoAction({ ...connected, video: false, videoState: off }, true), undefined);
assert.equal(nextVideoAction({ ...connected, videoState: off }, true), "request");
assert.equal(nextVideoAction({ ...connected, videoState: { ...off, upgradeOutgoing: true } }, true), undefined);
assert.equal(nextVideoAction({ ...connected, videoState: { ...off, localVideo: true } }, true), undefined);
assert.equal(nextVideoAction({ ...connected, direction: "inbound", videoState: off }, true), undefined);
assert.equal(nextVideoAction({ ...connected, direction: "inbound", videoState: { ...off, upgradeIncoming: true } }, true), "accept");
console.log("PASS video-state action guards");
