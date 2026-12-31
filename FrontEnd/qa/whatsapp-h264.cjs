const assert=require("node:assert/strict"), fs=require("node:fs"), {transformSync}=require("esbuild");
function load(name) {
  const m={exports:{}};
  const js=transformSync(fs.readFileSync("src/components/wa-calls/"+name,"utf8"),{loader:"ts",format:"cjs"}).code;
  new Function("module","exports",js)(m,m.exports);
  return m.exports;
}
const {astraPeerRotation,fillVideoFrame,fitVideoFrame,rotatedSize}=load("video-layout.ts");
const {annexBUnits,h264AccessUnits}=load("h264.ts");
const triples=Uint8Array.from([0,0,1,0x67,0x42,0,0,0,1,0x68,0x52,0,0,1,0x65,0x23]);
const kinds=bytes=>annexBUnits(bytes).map(n=>n.type);
assert.deepEqual(kinds(triples),[7,8,5]);
const accept=h264AccessUnits(), idr=Uint8Array.from([0,0,1,0x65,0x03]), delta=Uint8Array.from([0,0,1,0x41,0x99]);
assert.equal(accept(idr),undefined);
assert.equal(accept(triples).key,true);
assert.deepEqual(kinds(accept(idr).data),[7,8,5]);
assert.deepEqual(accept(delta),{key:false,data:delta});
const split=h264AccessUnits();
assert.equal(split(triples.slice(0,5)),undefined);
assert.equal(split(triples.slice(5,11)),undefined);
assert.deepEqual(kinds(split(idr).data),[7,8,5]);
assert.equal(h264AccessUnits()(idr),undefined); // another call has no cached parameters
assert.deepEqual(fillVideoFrame(120,160,160,120),{x:0,y:35,width:120,height:90});
assert.deepEqual(fillVideoFrame(320,240,160,120),{x:0,y:0,width:320,height:240});
assert.deepEqual(fitVideoFrame(120,160,160,120),{x:35,y:0,width:90,height:120});
assert.deepEqual([0,1,2,3].map(o=>astraPeerRotation(160,120,o)),[0,90,0,270]);
assert.deepEqual([0,1,2,3].map(o=>astraPeerRotation(120,160,o)),[0,0,0,0]);
assert.deepEqual([0,90,180,270].map(r=>astraPeerRotation(160,120,1,r)),[90,0,0,0]);
assert.deepEqual([0,1,2,3].map(m=>astraPeerRotation(160,120,2,0,m)),[0,90,180,270]);
assert.deepEqual([0,90,180,270].map(r=>rotatedSize(160,120,r)),[
  {width:160,height:120},{width:120,height:160},{width:160,height:120},{width:120,height:160}]);
console.log("PASS Annex-B SPS/PPS/IDR, call isolation, portrait crop, full archive fit, orientation and all manual quarters");
