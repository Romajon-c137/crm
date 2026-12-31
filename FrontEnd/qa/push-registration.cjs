// Local browser and API doubles only. No network or real registration.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const source = readFileSync(__dirname + "/../src/lib/workspace-push.ts", "utf8");
const exportsForTest = {}, preferences = new Map();
const owners = new Map();
let registered = null, saved = 0, checked = 0, activeUser = "a", statusError = false;
function subscription(endpoint) {
  return {
    endpoint,
    options: {applicationServerKey: new Uint8Array([1,2,3]).buffer},
    toJSON: () => ({endpoint}),
    unsubscribe: async () => { registered = null; },
  };
}
const registration = { pushManager: {
  getSubscription: async () => registered,
  subscribe: async () => registered = subscription("demo"),
}};
const navigator = {serviceWorker: {
  register: async () => registration, ready: Promise.resolve(registration),
  getRegistration: async () => registration,
}};
const Notification = {permission:"granted"};
const api = {
  get: async () => ({data:{publicKey:"AQID"}}),
  post: async (route, body) => {
    assert.equal(route, "workspace/push/subscription/status");
    assert.equal(Object.keys(body).join(), "endpoint");
    checked++;
    if (statusError) throw new Error("Network unavailable");
    return {data:{subscribed:owners.get(body.endpoint) === activeUser}};
  },
  put: async (_route, {endpoint}) => { saved++; owners.set(endpoint, activeUser); },
  delete: async (_route, {data:{endpoint}}) => { owners.delete(endpoint); },
};
vm.runInNewContext(ts.transpile(source, {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}), {
  exports:exportsForTest, require:()=>({axiosInstance:api}), atob, navigator, Notification,
  window:{isSecureContext:true, navigator, Notification, PushManager:{}},
  localStorage:{getItem:k=>preferences.get(k) ?? null,setItem:(k,v)=>preferences.set(k,v)},
});
(async()=>{
  const push=exportsForTest, signal=new AbortController().signal;
  await push.restoreCallPush("a",signal);
  assert.equal(saved,0);
  await push.enableWorkspacePush("AQID","a");
  await push.forgetWorkspacePush();
  assert.equal(registered,null);
  await push.restoreCallPush("b",signal);
  assert.equal(saved,1);
  await push.restoreCallPush("a",signal);
  assert.equal(saved,2);
  await push.restoreCallPush("a",signal);
  assert.equal(saved,3);
  await push.disableWorkspacePush("a");
  await push.restoreCallPush("a",signal);
  assert.equal(registered,null);
  assert.equal(saved,3);
  // An old token is neither an enabled indicator nor consent for another account.
  registered = subscription("legacy-a");
  owners.set("legacy-a", "a");
  preferences.clear();
  activeUser = "b";
  assert.equal(await push.getRegisteredWorkspacePush("b", signal), null);
  await push.restoreCallPush("b", signal);
  assert.equal(push.pushChoice("b"), null);
  assert.equal(saved,3);

  // Authenticated ownership is enough to preserve a real earlier opt-in.
  activeUser = "a";
  assert.equal(await push.getRegisteredWorkspacePush("a", signal), registered);
  assert.equal(push.pushChoice("a"), "on");
  assert.equal(saved,3);
  await push.forgetWorkspacePush();
  await push.restoreCallPush("a", signal);
  assert.equal(saved,4);
  assert.equal(await push.getRegisteredWorkspacePush("a", signal), registered);

  // A browser subscription lost on the server is reported inactive.
  owners.clear();
  preferences.clear();
  assert.equal(await push.getRegisteredWorkspacePush("a", signal), null);
  assert.equal(push.pushChoice("a"), null);
  await push.restoreCallPush("a", signal);
  assert.equal(saved,4);
  await push.enableWorkspacePush("AQID","a"); // explicit repair
  assert.equal(saved,5);
  assert.equal(await push.getRegisteredWorkspacePush("a", signal), registered);

  preferences.set("deer:push:a", "off");
  await push.getRegisteredWorkspacePush("a", signal);
  await push.restoreCallPush("a", signal);
  assert.equal(push.pushChoice("a"), "off");
  assert.equal(saved,5);
  preferences.clear();
  statusError = true;
  await assert.rejects(push.getRegisteredWorkspacePush("a", signal), /Network unavailable/);
  assert.equal(push.pushChoice("a"), null);
  const stop = new AbortController();
  stop.abort();
  const before = checked;
  assert.equal(await push.getRegisteredWorkspacePush("a", stop.signal), null);
  assert.equal(checked,before);
  console.log("PASS opt-in, reconnect, account change, legacy ownership, explicit repair, opt-out, network/abort");
})().catch(e=>{console.error(e);process.exitCode=1});
