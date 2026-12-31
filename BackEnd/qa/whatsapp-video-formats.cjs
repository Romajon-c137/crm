// In-memory regression for the supported browser recording containers. No DB/network.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { saveVideo, streamVideo } = require("../src/routes/whatsapp-calls/video-files");
const tenantId = crypto.randomUUID(), id = crypto.randomUUID(), userId = crypto.randomUUID(), upload = crypto.randomUUID();
const u = { tenantId, userId, role:"ADMIN" };
const actor = { tenantId, id, operator:userId, createdAt:new Date(), answeredAt:new Date(), video:true };
process.env.WA_ARCHIVE_KEY = crypto.randomBytes(32).toString("base64");
function fixture() {
  const store = new Map();
  const key = w => [w.tenantId,w.callId,w.kind].join(":");
  const matching = w => [...store.values()].filter(r=>r.tenantId===w.tenantId && r.callId===w.callId && (!w.status || r.status===w.status));
  const db = {
    waCall:{findFirst:async({where:w})=>w.tenantId===tenantId && w.id===id && w.operator===userId ? actor:null},
    waFile:{
      upsert:async({where,create,update})=> {
        const k=key(where.tenantId_callId_kind), old=store.get(k);
        const data=old?{...old,...update}:create;store.set(k,data);return data;
      },
      findMany:async({where})=>matching(where).sort((a,b)=>a.kind.localeCompare(b.kind)),
      findFirst:async({where})=>matching(where).find(r=>r.kind===where.kind &&
        where.call?.tenantId===tenantId &&
        (where.call.operator===undefined||where.call.operator===userId)),
      findFirstOrThrow:async({where})=>store.get(key(where)),
    },
    waAudit:{create:async()=>{}},
  };
  return {db, cache:{get:async()=>upload,set:async()=>{},delete:async()=>{}},retention:90};
}
const body=(index,bytes,format)=>({upload,index,format,chunk:bytes.toString("base64")});
(async()=>{
  for (const format of ["webm","mp4"]) {
    const s=fixture();
    // Actual synthetic one-second composite (two test-pattern cameras + tone),
    // no real call, database, device, network or customer media.
    const sample=execFileSync("ffmpeg",[
      "-v","error",
      "-f","lavfi","-i","testsrc2=size=160x120:rate=15:duration=1",
      "-f","lavfi","-i","smptebars=size=160x120:rate=15:duration=1",
      "-f","lavfi","-i","sine=frequency=700:duration=1",
      "-filter_complex","[0][1]hstack","-c:v",format==="webm"?"libvpx":"libx264","-threads","1",
      "-c:a",format==="webm"?"libopus":"aac",
      ...(format==="mp4"?["-pix_fmt","yuv420p","-profile:v","baseline","-movflags","frag_keyframe+empty_moov+default_base_moof"]:[]),
      "-f",format,"pipe:1",
    ],{maxBuffer:2*1024*1024});
    const cut=Math.min(4096,Math.floor(sample.length/2));
    const first=sample.subarray(0,cut), second=sample.subarray(cut);
    await assert.rejects(saveVideo(s,u,id,body(0,Buffer.from([1,2]),format)));
    await assert.rejects(saveVideo(s,{...u,userId:"foreign"},id,body(0,first,format)));
    await saveVideo(s,u,id,body(0,first,format));
    await saveVideo(s,u,id,body(0,first,format)); // retry is idempotent
    await assert.rejects(saveVideo(s,u,id,{upload,index:2,both:true,format}),/chunk-count/);
    await saveVideo(s,u,id,body(1,second,format));
    await assert.rejects(saveVideo(s,u,id,{upload,index:2,both:false,format}),/missing-camera-frames/);
    await saveVideo(s,u,id,{upload,index:2,both:true,format});
    let mime, data=[], status=200;
    const headers={};
    const response={status(v){status=v;return this},set(k,v){headers[k]=v;return this},type(v){mime=v;return this},attachment(){},write(b){data.push(b);return true},end(){}};
    await assert.rejects(streamVideo(s,{...u,tenantId:"other"},id,undefined,false,response));
    await assert.rejects(streamVideo(s,{...u,userId:"other",role:"MANAGER"},id,undefined,false,response));
    await assert.rejects(streamVideo(s,{...u,role:"MANAGER"},id,undefined,true,response));
    await streamVideo(s,u,id,undefined,false,response);
    assert.equal(mime,"video/"+format);
    const restored=Buffer.concat(data);
    assert.deepEqual(restored,sample);
    assert.equal(headers["Accept-Ranges"],"bytes");
    assert.equal(headers["Content-Length"],String(sample.length));
    const probe=JSON.parse(execFileSync("ffprobe",[
      "-v","error","-show_entries","stream=codec_name,codec_type,width,height","-of","json","-i","pipe:0",
    ],{input:restored,encoding:"utf8"}));
    const video=probe.streams.find(v=>v.codec_type==="video"), audio=probe.streams.find(v=>v.codec_type==="audio");
    assert.deepEqual([video.codec_name,video.width,video.height,audio.codec_name],
      [format==="webm"?"vp8":"h264",320,120,format==="webm"?"opus":"aac"]);
    data=[];
    await streamVideo(s,u,id,`bytes=${cut-2}-${cut+2}`,false,response);
    assert.equal(status,206);
    assert.equal(headers["Content-Range"],`bytes ${cut-2}-${cut+2}/${sample.length}`);
    assert.equal(headers["Content-Length"],"5");
    assert.deepEqual(Buffer.concat(data),sample.subarray(cut-2,cut+3));
    data=[];
    await streamVideo(s,u,id,"bytes=-7",false,response);
    assert.deepEqual(Buffer.concat(data),sample.subarray(-7));
    console.log("PASS",format,"actual codecs/composite, retry, ownership, completeness, MIME, cross-chunk/suffix Range");
  }
  const s=fixture(), first=Buffer.from("1a45dfa3","hex");
  await saveVideo(s,u,id,body(0,first,"webm"));
  await saveVideo(s,u,id,body(1,Buffer.from([1,2,3]),"mp4"));
  await assert.rejects(saveVideo(s,u,id,{upload,index:2,both:true,format:"webm"}),/chunk-sequence-or-format/);
  console.log("PASS mixed containers rejected");
})().catch(e=>{console.error(e);process.exitCode=1});
