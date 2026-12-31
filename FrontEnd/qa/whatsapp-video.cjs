const {chromium}=require("playwright-core"), {build}=require("esbuild"), assert=require("node:assert/strict");
(async()=>{
  const result=await build({
    stdin:{contents:`
      import {cameraCall,verifyVideo,videoCapability} from './src/components/wa-calls/video';
      import {annexBUnits} from './src/components/wa-calls/h264';
      window.capability=videoCapability;
      window.checkCodecTimeout=async()=>{
        const probe=VideoEncoder.isConfigSupported;
        try {
          VideoEncoder.isConfigSupported=()=>new Promise(()=>{});
          await verifyVideo();
          return false;
        } catch(e) { return e.message==="video-codec-timeout"; }
        finally { VideoEncoder.isConfigSupported=probe; }
      };
      window.testVideo=async()=>{
        window.chunks=[];
        const mode=await verifyVideo();
        const canvas=document.createElement('canvas');canvas.width=120;canvas.height=160;
        const c=canvas.getContext('2d');let frame=0;
        const draw=()=>{c.fillStyle='red';c.fillRect(0,0,60,80);c.fillStyle='lime';c.fillRect(60,0,60,80);
          c.fillStyle='blue';c.fillRect(0,80,60,80);c.fillStyle='yellow';c.fillRect(60,80,60,80);
          c.fillStyle='white';c.fillRect(45,65,30,30);c.fillStyle='black';c.fillRect(frame++%10,0,2,2)};
        draw();const tick=setInterval(draw,50);
        const stream=canvas.captureStream(15), audio=new AudioContext(), dest=audio.createMediaStreamDestination(), osc=audio.createOscillator();
        osc.connect(dest);osc.start();stream.addTrack(dest.stream.getAudioTracks()[0]);
        const a=new RTCPeerConnection(), b=new RTCPeerConnection();let pipe;
        const packetInfo=[];
        const waitFor=async(f,ms=5000)=>{const end=performance.now()+ms;while(!f()){if(performance.now()>end)throw Error('Timeout waiting for video frame');await new Promise(r=>setTimeout(r,30))}};
        const rgb=(cv)=>{const cx=cv.getContext('2d');return [[.2,.2],[.8,.2],[.2,.8],[.8,.8]].map(([x,y])=>Array.from(cx.getImageData(Math.floor(cv.width*x),Math.floor(cv.height*y),1,1).data).slice(0,3))};
        const labels=colors=>colors.map(([r,g,b])=>r>100&&g>100&&b<80?'Y':r>g&&r>b?'R':g>r&&g>b?'G':'B');
        function gather(pc){return pc.iceGatheringState==='complete'?Promise.resolve():new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('ICE timeout')),6000);pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(timeout);resolve()}}})}
        b.ondatachannel=e=>{pipe=e.channel;pipe.binaryType='arraybuffer';pipe.onmessage=event=>{
          const types=annexBUnits(new Uint8Array(event.data)).map(n=>n.type);
          packetInfo.push({types,at:performance.now()});
          if(pipe.readyState==='open')pipe.send(event.data)
        }};
        a.addTrack(stream.getAudioTracks()[0],stream);
        b.addTrack(stream.getAudioTracks()[0],stream);
        let video,failed=false;
        try {
          const oldProbe=VideoEncoder.isConfigSupported;
          try {
            VideoEncoder.isConfigSupported=()=>{throw Error("Unexpected duplicate codec probe")};
            video=await cameraCall(a,stream,()=>{failed=true},undefined,undefined,mode);
          } finally { VideoEncoder.isConfigSupported=oldProbe; }
          await a.setLocalDescription(await a.createOffer());await gather(a);
          await b.setRemoteDescription(a.localDescription);
          await b.setLocalDescription(await b.createAnswer());await gather(b);
          await a.setRemoteDescription(b.localDescription);
          video.start('demo','upload');
          await waitFor(()=>video.screens.remote.width===160&&video.screens.remote.height===120&&packetInfo.some(p=>p.types.includes(5)));
          const first=packetInfo.find(p=>p.types.includes(5));if(!first.types.includes(7)||!first.types.includes(8))throw Error('Missing first IDR SPS/PPS');
          const portrait=[video.screens.local.width,video.screens.local.height];
          const normal=labels(rgb(video.screens.remote));
          if(normal.join('')!=='RGBY')throw Error('Wrong portrait raster or baked black bars '+normal);
          // A 30x30 white source square, uniformly resized to 40x40, must
          // remain square in the encoded/decoded raster.
          const remote=video.screens.remote;
          const pixels=remote.getContext('2d').getImageData(0,0,remote.width,remote.height).data;
          let left=remote.width,right=-1,top=remote.height,bottom=-1;
          for(let y=0;y<remote.height;y++)for(let x=0;x<remote.width;x++){
            const i=(y*remote.width+x)*4;
            if(pixels[i]>190&&pixels[i+1]>190&&pixels[i+2]>190){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)}
          }
          const square=[right-left+1,bottom-top+1];
          if(square.some(v=>v<35||v>45)||Math.abs(square[0]-square[1])>3)throw Error('Distorted encoded square '+square);

          const time=performance.now();video.requestKeyframe();
          await waitFor(()=>packetInfo.some(p=>p.at>=time&&p.types.includes(5)&&p.types.includes(7)&&p.types.includes(8)),700);
          const freshDelay=packetInfo.find(p=>p.at>=time&&p.types.includes(5)).at-time;
          video.orientPeer(1);
          const automatic=[video.screens.remote.width,video.screens.remote.height,labels(rgb(video.screens.remote))];
          video.orientPeer(0);
          const rotated=[];
          for(let i=0;i<4;i++){video.rotatePeer();rotated.push([video.screens.remote.width,video.screens.remote.height,labels(rgb(video.screens.remote))])}
          await new Promise(r=>setTimeout(r,2800));
          video.stop();
          await new Promise(r=>setTimeout(r,1000));
          return {failed,mode,chunks:window.chunks,portrait,normal,square,automatic,rotated,freshDelay,processor:'MediaStreamTrackProcessor' in window};
        } finally {video?.stop();clearInterval(tick);stream.getTracks().forEach(t=>t.stop());a.close();b.close();osc.stop();await audio.close()}
      };
      // Independent remote sender: prove that archive completeness is a
      // capture fact, not a count of sent H264 packets. The local channel
      // send queue is intentionally saturated; remote video still arrives.
      window.testArchiveEvidence=async(withRemote,closeFirst=true)=>{
        window.chunks=[];
        const canvas=document.createElement('canvas');canvas.width=160;canvas.height=120;
        const ctx=canvas.getContext('2d');ctx.fillStyle='red';ctx.fillRect(0,0,160,120);
        let n=0;const tick=setInterval(()=>{ctx.fillStyle='red';ctx.fillRect(0,0,160,120);ctx.fillStyle='white';ctx.fillRect(n++%100,10,5,5)},50);
        const stream=canvas.captureStream(15),audio=new AudioContext(),dest=audio.createMediaStreamDestination(),tone=audio.createOscillator();
        tone.connect(dest);tone.start();stream.addTrack(dest.stream.getAudioTracks()[0]);
        const a=new RTCPeerConnection(),b=new RTCPeerConnection();let pipe,packets=0,failed=false,video,remoteEncoder,remoteTick;
        const gather=pc=>pc.iceGatheringState==='complete'?Promise.resolve():new Promise((ok,no)=>{const t=setTimeout(()=>no(Error('ICE timeout')),6000);pc.addEventListener('icegatheringstatechange',()=>{if(pc.iceGatheringState==='complete'){clearTimeout(t);ok()}},{once:false})});
        const native=a.createDataChannel.bind(a);a.createDataChannel=(...args)=>{const dc=native(...args);Object.defineProperty(dc,'bufferedAmount',{get:()=>262144});return dc};
        b.ondatachannel=e=>{pipe=e.channel;pipe.binaryType='arraybuffer';pipe.onmessage=()=>packets++};
        a.addTrack(stream.getAudioTracks()[0],stream);b.addTrack(stream.getAudioTracks()[0],stream);
        try {
          video=await cameraCall(a,stream,()=>failed=true);
          await a.setLocalDescription(await a.createOffer());await gather(a);await b.setRemoteDescription(a.localDescription);
          await b.setLocalDescription(await b.createAnswer());await gather(b);await a.setRemoteDescription(b.localDescription);
          video.start('evidence','upload');
          const until=performance.now()+6000;
          while(pipe?.readyState!=='open'){if(performance.now()>until)throw Error('DC open timeout');await new Promise(r=>setTimeout(r,20))}
          if(withRemote){
            const peer=document.createElement('canvas');peer.width=160;peer.height=120;const pc=peer.getContext('2d');
            pc.fillStyle='blue';pc.fillRect(0,0,160,120);
            remoteEncoder=new VideoEncoder({error:e=>{throw e},output:chunk=>{const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);if(pipe.readyState==='open')pipe.send(data)}});
            remoteEncoder.configure({codec:'avc1.42E01F',width:160,height:120,framerate:15,bitrate:50000,latencyMode:'realtime',avc:{format:'annexb'}});
            let seq=0;remoteTick=setInterval(()=>{if(remoteEncoder.encodeQueueSize>1)return;const f=new VideoFrame(peer,{timestamp:seq*66667});remoteEncoder.encode(f,{keyFrame:seq++%15===0});f.close()},67);
          }
          await new Promise(r=>setTimeout(r,2800));
          if(closeFirst){pipe.close();await new Promise(r=>setTimeout(r,150))}
          video.stop();
          const deadline=performance.now()+5000;
          while(!window.chunks.some(c=>typeof c.both==='boolean')){if(performance.now()>deadline)throw Error('Missing final manifest');await new Promise(r=>setTimeout(r,30))}
          const last=window.chunks.at(-1),first=window.chunks.find(c=>c.chunk);
          return {packets,failed,both:last.both,format:last.format,header:atob(first.chunk).slice(0,12).split('').map(x=>x.charCodeAt(0)),count:last.index};
        }finally{clearInterval(tick);clearInterval(remoteTick);if(remoteEncoder&&remoteEncoder.state!=='closed')remoteEncoder.close();video?.stop();a.close();b.close();stream.getTracks().forEach(t=>t.stop());tone.stop();await audio.close()}
      };
    `,resolveDir:process.cwd(),loader:"ts"},
    bundle:true,write:false,
    plugins:[{name:"fixture",setup(b){b.onResolve({filter:/^@\/lib\/api$/},()=>({path:"fixture",namespace:"mock"}));b.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:"window.chunks=[];export const axiosInstance={post:async(_url,body)=>{window.chunks.push(body);return {data:{}}}}"}))}}]
  });
  if(process.env.WA_CODEC_FIXTURE){require('node:fs').writeFileSync(process.env.WA_CODEC_FIXTURE,result.outputFiles[0].text);return}
  const browser=await chromium.launch({args:["--no-sandbox","--allow-loopback-in-peer-connection","--disable-features=WebRtcHideLocalIpsWithMdns","--autoplay-policy=no-user-gesture-required"]});
  try {
    const page=await browser.newPage();await page.route("**/*",r=>r.fulfill({contentType:"text/html",body:"<!doctype html>"}));
    await page.goto("https://qa.invalid");await page.addScriptTag({content:result.outputFiles[0].text});
    const caps=await page.evaluate(()=>window.capability());
    const mp4=await page.evaluate(()=>{const f=MediaRecorder.isTypeSupported;MediaRecorder.isTypeSupported=m=>m.startsWith("video/mp4");const v=window.capability().recording;MediaRecorder.isTypeSupported=f;return v?.format});
    assert.equal(mp4,"mp4");console.log("PASS MP4 capability fallback");
    if(!caps.transport||!caps.recording){console.log("SKIP real codec: this Chromium lacks WebCodecs/recording");return}
    try{
      assert(await page.evaluate(()=>window.checkCodecTimeout()));
      console.log("PASS stalled codec probe timeout");
      const v=await page.evaluate(()=>window.testVideo());
      assert(!v.failed);
      assert(v.chunks.some(v=>v.chunk));
      assert(v.chunks.at(-1).both===true);
      assert.deepEqual(v.portrait,[120,160]);
      assert.deepEqual(v.normal,['R','G','B','Y']);
      assert.deepEqual(v.automatic,[120,160,['B','R','Y','G']]);
      assert.deepEqual(v.rotated,[[120,160,['B','R','Y','G']],[160,120,['Y','B','G','R']],[120,160,['G','Y','R','B']],[160,120,['R','G','B','Y']]]);
      assert(v.freshDelay<700);
      console.log("PASS H264 loopback, fresh SPS/PPS/IDR, portrait fill, four rotations, and recorded archive",v.mode.format);
      const complete=await page.evaluate(()=>window.testArchiveEvidence(true));
      const partial=await page.evaluate(()=>window.testArchiveEvidence(false));
      assert.equal(complete.packets,0);assert.equal(complete.both,true);assert.equal(complete.failed,false);
      assert.equal(partial.packets,0);assert.equal(partial.both,false);assert.equal(partial.failed,false);
      console.log("PASS archive both-camera latch with zero uplink and normal DC close; partial manifest rejected by strict contract",complete.format);
    } catch(e){if(String(e).includes("video-codec")){console.log("SKIP real codec: Chromium H264 codec unsupported");return}throw e;}
  } finally {await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
