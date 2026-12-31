const { chromium } = require("playwright-core");
const { build } = require("esbuild");
const fs = require("fs"),
  assert = require("assert/strict");
(async () => {
  const source = `
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {CallPanel} from './src/components/wa-calls/call-panel'
import {astraPeerRotation,fillVideoFrame,fitVideoFrame,previewSize,rotatedSize} from './src/components/wa-calls/video-layout'
window.qaGeometry={astraPeerRotation,fillVideoFrame,fitVideoFrame,previewSize,rotatedSize}
window.mockVideoPanel=()=>{
 const root=document.createElement('div');document.body.append(root);const react=createRoot(root)
 const make=(name,w,h,light,dark)=>{
   const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;canvas.dataset.qaTrack=name
   const c=canvas.getContext('2d'),g=c.createLinearGradient(0,0,w,h)
   g.addColorStop(0,light);g.addColorStop(1,dark);c.fillStyle=g;c.fillRect(0,0,w,h)
   c.fillStyle='rgba(228,237,255,.86)';c.beginPath();c.arc(w/2,h*.41,Math.min(w,h)*.16,0,Math.PI*2);c.fill()
   c.beginPath();c.ellipse(w/2,h*.93,w*.28,h*.34,0,Math.PI,Math.PI*2);c.fill()
   return canvas
 }
 const screens={local:make('local',120,160,'#7a6cb0','#222445'),remote:make('remote',160,120,'#7191b3','#1d364c')}
 function Fixture(){
   const [swapped,setSwapped]=useState(false)
   return <CallPanel t={ru=>ru} name="Тест видео" label="00:12" video active inPip={false} mini={false}
     screens={screens} remoteReady swapped={swapped} switchViews={()=>setSwapped(v=>!v)} rotateRemote={()=>{window.qaRotations=(window.qaRotations||0)+1}} cameraOff={false}
     cameraSwitch switchingCamera={false} hasMedia muted={false} blocked={false} canAnswer={false}
     output={{volume:100,changeVolume:()=>{},microphones:[],speakers:[],canChooseOutput:true,chooseMicrophone:()=>{},chooseSpeaker:()=>{}}}
     toggleWindow={()=>{}} toggleCamera={()=>{}} toggleMicrophone={()=>{}} switchCamera={()=>{}}
     playSound={()=>{}} answer={()=>{}} cancel={()=>{}} end={()=>{}}/>
 }
 react.render(<Fixture/>)
 window.removeMockVideo=()=>{react.unmount();root.remove()}
}
import {WhatsAppProvider,LineCard,Dial} from './src/components/wa-calls/phone'
import {History} from './src/components/wa-calls/history'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
createRoot(document.getElementById('app')).render(<QueryClientProvider client={new QueryClient()}><WhatsAppProvider><LineCard/><Dial phone="+15550100100"/><History/></WhatsAppProvider></QueryClientProvider>)`;
  const result = await build({
    stdin: { contents: source, resolveDir: process.cwd(), loader: "tsx" },
    jsx: "automatic",
    bundle: true,
    write: false,
    outdir: "out",
    define: { "process.env": "{}", "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "test",
        setup(b) {
          b.onResolve({filter:/^@\/i18n\/navigation$/},()=>({path:"navigation",namespace:"fixture"}));
          b.onResolve(
            { filter: /^(next-intl|@\/hooks\/useAuth|@\/lib\/api)$/ },
            (a) => ({ path: a.path, namespace: "fixture" }),
          );
          b.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
            contents:
              args.path === "navigation" ? "export const Link='a'" : args.path === "next-intl"
                ? 'export const useTranslations=()=>x=>x,useLocale=()=>"ru"'
                : args.path.includes("useAuth")
                  ? 'export const useMe=()=>({data:{role:"ADMIN",tenantId:"qa",id:"test"}})'
                  : `
 export const useTranslations=()=>x=>x,useMe=()=>({data:{role:'ADMIN',tenantId:'qa',id:'test'}}),useLocale=()=>'ru'
 let method='qr',state='none',ring=false,connected=false,sequence=0,id='a';window.callStarts=0;window.callEnds=0
 const originalSource=AudioContext.prototype.createGain
 AudioContext.prototype.createGain=function(stream){
   const src=originalSource.call(this)
   const connect=src.connect.bind(src)
   src.connect=(dest)=>{if(dest===this.destination){
     window.callGain=src;const meter=window.outputMeter=this.createAnalyser()
     connect(meter);meter.connect(dest);return dest
   }return connect(dest)}
   return src
 }
 // Mock the OS routing APIs only; no actual output device is selected.
 Object.defineProperty(AudioContext.prototype,"setSinkId",{configurable:true,value:async function(id){window.qaGraphSink=id}})
 Object.defineProperty(HTMLMediaElement.prototype,"setSinkId",{configurable:true,value:async function(id){window.qaNativeSink=id}})
 const nativeDevices=navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices)
 navigator.mediaDevices.enumerateDevices=async()=>[...await nativeDevices(),{kind:"audiooutput",deviceId:"qa-speaker-main",label:"QA speaker"},{kind:"audiooutput",deviceId:"qa-speaker-alt",label:"QA alternate"}]
 const Native=RTCPeerConnection
 const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async opts=>{const s=await gum(opts);window.mic=s.getAudioTracks()[0];return s}
 window.RTCPeerConnection=class extends Native{constructor(...a){super(...a);window.localPeer=this}}
 window.bytes=async pc=>{let bytes=0;for(const row of (await pc.getStats()).values())if(row.type==='inbound-rtp'&&row.kind==='audio')bytes+=row.bytesReceived;return bytes}
 async function remote(data){
 const peer=window.remotePeer=new Native()
 const c=window.context=new AudioContext()
 const dest=c.createMediaStreamDestination(),tone=c.createOscillator()
 tone.connect(dest);tone.start()
 await peer.setRemoteDescription({type:'offer',sdp:data.sdp})
 peer.addTrack(dest.stream.getAudioTracks()[0],dest.stream)
 await peer.setLocalDescription(await peer.createAnswer())
 if(peer.iceGatheringState!=='complete')await new Promise(ok=>{peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')ok()}})
 connected=true;return {data:{answer:peer.localDescription.sdp}}
 }
 window.advance=(s)=>{state=s;window.dispatchEvent(new Event('wa-change'))}
 window.ring=()=>{id='a'+(++sequence);ring=true;window.advance('ready')}
 window.failPeer=(remoteEnded)=>{
   if(remoteEnded){connected=false;ring=false;window.remotePeer.close();window.context.close()}
   Object.defineProperty(window.localPeer,'connectionState',{configurable:true,value:'failed'})
   window.localPeer.dispatchEvent(new Event('connectionstatechange'))
 }
 export const API_BASE_URL='',axiosInstance={get:async(url,opt)=>({data:url.endsWith('connection')?{state,enabled:true,dial:true,video:true,recording:state==='ready',phone:'+15550100000',...(state==='pairing'?{method,expectedPhone:'+15550100000',attempt:'demo',...(method==='phone'?{pairingCode:'ABCD1234'}:{qr:'test'}),until:Date.now()+10000}:{})}:{items:opt?.params?.active?(connected?[{id,operator:'test',phone:'+15550100100',answeredAt:new Date(Date.now()-361000).toISOString()}]:ring?[{id,name:'Тестовый контакт',avatar:window.callerPhoto,phone:'+15550100100',createdAt:new Date(Date.now()-(window.short?34000:0)).toISOString(),status:'ringing'}]:[]):[{id:'h',name:'QA',phone:'+15550100100',direction:'inbound',seconds:361,createdAt:new Date().toISOString(),status:'completed',files:[]}]}}),post:async(url,data)=>{
 if(url.endsWith('/calls')||url.endsWith('/accept')){if(url.endsWith('/calls')){window.callStarts++;id='a'+(++sequence)};return {data:{id,ticket:'test'}}}
 if(url.endsWith('/offer'))return remote(data)
 if(url.endsWith('/end')){window.callEnds++;if(!connected)throw Error('404: already ended');connected=false;ring=false;window.remotePeer.close();window.context.close();return}
 if(url.endsWith('disconnect')){state='none';return}
 if(url.endsWith('pair')){if(data.phone!=='+15550100000')throw Error('wrong number');method=data.method;state='pairing';}else if(url.endsWith('decline'))ring=false;else throw Error('no external actions')}}
 `,
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({
    args: [
      "--no-sandbox",
      "--allow-loopback-in-peer-connection",
      "--disable-features=WebRtcHideLocalIpsWithMdns",
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=user-gesture-required",
    ],
  });
  try {
    for (const width of [390, 1366])
      for (const dark of [false, true]) {
        const page = await browser.newPage({
          viewport: { width, height: 800 },
          isMobile: width === 390, hasTouch: width === 390,
        });
        page.setDefaultTimeout(4000);
        const errors = [];
        page.on("pageerror", (e) => { console.error(e.message.slice(0, 100)); errors.push(e.message.slice(0, 100)); });
        await page.route("**/*", (r) =>
          r.fulfill({
            contentType: "text/html",
            body:
              '<!doctype html><html class="' +
              (dark ? "dark" : "") +
              '"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main id="app"></main></body></html>',
          }),
        );
        await page.route("**/channels/whatsapp.svg", route => route.fulfill({path:"public/channels/whatsapp.svg",contentType:"image/svg+xml"}));
        await page.route("https://pps.whatsapp.net/test.svg", route => route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="32" fill="green"/></svg>',
        }));
        await page.goto("https://qa.invalid");
        await page.evaluate((dark) => {
          document.documentElement.dataset.crmTheme = dark ? "dark" : "light";
        }, dark);
        const css = ".next/static/css";
        for (const name of fs
          .readdirSync(css)
          .filter((x) => x.endsWith(".css")))
          await page.addStyleTag({ path: css + "/" + name });
        await page.addStyleTag({ path: "public/theme.css" });
        await page.addStyleTag({ content: result.outputFiles.find(file => file.path.endsWith(".css")).text });
        await page.addScriptTag({ content: result.outputFiles.find(file => file.path.endsWith(".js")).text });
        const click = (name) =>
          page.getByRole("button", { name, exact: true }).first().click();
        const openCall = async (button) => {
          await button.click();
          return page;
        };
        await page.evaluate(() => {
          window.nativeQaPiP = window.documentPictureInPicture;
          Object.defineProperty(window, "documentPictureInPicture", { configurable: true, value: undefined });
          window.open = () => { throw Error("Call must never open a regular popup"); };
        });
        await click("Авторизоваться");
        const input = page.getByLabel("Номер WhatsApp", {exact:true});
        await input.waitFor();
        assert.equal(await input.inputValue(), "");
        const connect = page.getByRole("button", {name:"Принять и показать QR-код"});
        assert(await connect.isDisabled());
        await input.fill("123");
        assert(await connect.isDisabled());
        await input.fill("+1 555 010 0000");
        await click("Принять и показать QR-код");
        await page.locator('svg[width="240"]').waitFor();
        const box = await page.locator('svg[width="240"]').boundingBox();
        assert(box && box.width <= 240 && box.y + box.height <= 800);
        await page.evaluate(() => window.advance("expired"));
        await click("Получить новый QR-код");
        await page.locator('svg[width="240"]').waitFor();
        page.once("dialog",dialog=>dialog.accept());
        await page.getByRole("tab",{name:"Вход по номеру"}).click();
        await click("Принять и получить код");
        await page.getByText("ABCD – 1234").waitFor();
        assert.equal(await page.locator('svg[width="240"]').count(), 0);
        assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
        await page.waitForFunction(()=>document.querySelector('img[alt="WhatsApp"]')?.naturalWidth>0);
        await page.getByRole("dialog").evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
        if (process.env.WA_SCREENSHOTS) await page.screenshot({path: `pair-${width}-${dark}.png`});
        await page.evaluate(() => window.advance("ready"));
        await page.getByText("ABCD – 1234").waitFor({state:"hidden"});
        if (process.argv.includes("--pairing")) {
          assert.deepEqual(errors, []);
          console.log("PASS pairing", width, dark);
          await page.close();
          continue;
        }
        await page.getByText(/Завершён · 6:01/).waitFor();
        if (width === 390 && !dark) {
          const later = page.getByRole("button", { name: "Позже", exact: true });
          await later.click();
          await page.evaluate(() => window.advance("offline"));
          await page.waitForTimeout(120);
          await page.evaluate(() => window.advance("ready"));
          await page.waitForTimeout(180);
          assert.equal(await later.count(), 0);
          assert.equal(await page.evaluate(()=>localStorage.getItem('wa:call-setup:test')), 'later');
        }
        if (width === 390 && !dark) {
          await page.evaluate(() => { window.short = true; window.ring(); });
          await page.getByRole("button", {name: "Ответить", exact: true}).waitFor();
          await page.getByRole("dialog").waitFor({ state: "hidden" });
          await page.evaluate(() => { window.short = false; });
          console.log("PASS local expiry");
        }
        const videoButton = page.getByTitle("Видеозвонок WhatsApp").first();
        await videoButton.waitFor();
        await page.evaluate(() => { window.qaEncoder = window.VideoEncoder; window.VideoEncoder = undefined; });
        const videoSurface = await openCall(videoButton);
        const videoDialog = videoSurface.getByRole("dialog");
        await videoDialog.getByLabel("Видеозвонок с записью").waitFor();
        assert(await videoDialog.getByRole("button", {name:"Позвонить",exact:true}).isDisabled());
        assert(await videoDialog.getByRole("button", {name:"Аудио",exact:true}).isEnabled());
        assert.equal(await page.evaluate(() => window.callStarts), 0);
        assert.equal(await videoSurface.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await videoDialog.getByRole("button", {name:"Отмена",exact:true}).click();
        await page.evaluate(() => { window.VideoEncoder = window.qaEncoder; });
        console.log("PASS video capability / audio fallback", width, dark);
        const audioSurface = await openCall(page.getByRole("button", {name:"WhatsApp",exact:true}).first());
        await page.waitForFunction(() => window.callStarts === 1);
        assert.equal(await audioSurface.getByRole("button", {name:"Позвонить",exact:true}).count(), 0);
        await audioSurface.getByRole("button", {name:"Завершить",exact:true}).click();
        await page.waitForFunction(() => window.localPeer.signalingState === "closed");
        assert.equal(await page.evaluate(() => window.callStarts), 1);
        console.log("PASS one click = one outgoing call", width, dark);
        if (width === 1366 && dark) {
          await page.evaluate(() => {
            window.pipRequests = 0;
            Object.defineProperty(navigator, "mediaSession", { configurable: true, value: {
              setActionHandler: (name, fn) => {
                if (name === "enterpictureinpicture") window.autoPip = fn;
              },
            } });
            Object.defineProperty(window, "documentPictureInPicture", { configurable: true, value: {
              async requestWindow() {
                window.pipRequests++;
                const iframe = document.createElement("iframe");
                iframe.id = "test-pip";
                iframe.style = "position:fixed;right:0;bottom:0;width:500px;height:450px;z-index:9999";
                document.body.append(iframe);
                const child = iframe.contentWindow;
                Object.defineProperty(child, "closed", { get: () => !iframe.isConnected });
                child.close = () => {
                  child.dispatchEvent(new child.Event("pagehide"));
                  iframe.remove();
                };
                return child;
              },
            } });
          });
          await openCall(page.getByRole("button", {name:"WhatsApp",exact:true}).first());
          await page.waitForFunction(() => window.callStarts === 2 && window.autoPip);
          const expectedEnds = await page.evaluate(() => window.callEnds);
          const oldPeer = await page.evaluateHandle(() => window.localPeer);
          await page.getByRole("button", {name:"Свернуть звонок",exact:true}).click();
          const pip = page.frameLocator("#test-pip");
          await pip.getByRole("dialog", {name:"WhatsApp"}).waitFor();
          await page.evaluate(() => document.getElementById("test-pip").contentWindow.close());
          await page.getByRole("dialog", {name:"WhatsApp"}).waitFor();
          assert.equal(await page.evaluate(peer => peer === window.localPeer && peer.signalingState !== "closed", oldPeer), true);
          assert.equal(await page.evaluate(() => window.callEnds), expectedEnds);
          await page.evaluate(() => window.autoPip());
          await pip.getByRole("dialog", {name:"WhatsApp"}).waitFor();
          await pip.getByRole("button", {name:"Вернуть звонок",exact:true}).click();
          await page.getByRole("dialog", {name:"WhatsApp"}).waitFor();
          await page.evaluate(() => window.autoPip());
          await pip.getByRole("button", {name:"Завершить",exact:true}).click();
          await page.waitForFunction(() => window.localPeer.signalingState === "closed" && !window.autoPip);
          assert.equal(await page.evaluate(() => window.callEnds), expectedEnds + 1);
          assert.equal(await page.evaluate(() => window.callStarts), 2);
          assert.equal(await page.evaluate(() => window.pipRequests), 3);
          await page.evaluate(() => {
            Object.defineProperty(window,"documentPictureInPicture",{configurable:true,value:{requestWindow:()=>Promise.reject(new Error("blocked"))}});
          });
          await page.getByRole("button", {name:"WhatsApp",exact:true}).first().click();
          await page.waitForFunction(() => window.callStarts === 3);
          await page.getByRole("button", {name:"Свернуть звонок",exact:true}).click();
          await page.locator('[data-surface="mini"]').waitFor();
          await page.getByRole("button", {name:"Вернуть звонок",exact:true}).click();
          await page.getByRole("button", {name:"Завершить",exact:true}).click();
          console.log("PASS mock PiP contract: manual, automatic, restore, single end, denied fallback", width, dark);
          if (await page.evaluate(() => !!window.nativeQaPiP)) {
            await page.evaluate(() => {
              Object.defineProperty(window,"documentPictureInPicture",{configurable:true,value:window.nativeQaPiP});
            });
            await page.getByRole("button", {name:"WhatsApp",exact:true}).first().click();
            await page.waitForFunction(() => window.callStarts === 4);
            await page.getByRole("button", {name:"Свернуть звонок",exact:true}).click();
            await page.waitForFunction(() => !!window.nativeQaPiP.window?.document.querySelector('[data-surface="pip"]'));
            await page.evaluate(() => window.nativeQaPiP.window.close());
            await page.locator('[data-surface="main"][role="dialog"]').waitFor();
            assert.equal(await page.evaluate(() => window.callEnds), expectedEnds + 2);
            await page.getByRole("button", {name:"Завершить",exact:true}).click();
            await page.waitForFunction(() => window.localPeer.signalingState === "closed");
            console.log("PASS actual native Document PiP using synthetic call, browser close restores");
          }
        }
        await page.evaluate(() => window.ring());
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("button", {name:"Ответить", exact:true}).waitFor();
        await page.evaluate(() => {
          window.callerPhoto = "https://pps.whatsapp.net/test.svg";
          window.dispatchEvent(new Event("wa-change"));
        });
        await dialog.getByText("Тестовый контакт").waitFor();
        await dialog.getByText("+15550100100", {exact:true}).waitFor();
        const photo = dialog.locator('img[data-slot="avatar-image"]');
        await photo.waitFor({state:"visible"});
        assert.equal(await photo.evaluate(img => img.naturalWidth), 64);
        await click("Пропустить");
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
        if (!dark) {
          await page.evaluate(() => window.ring());
          const connectedSurface = await openCall(page.getByRole("dialog").getByRole("button", {name:"Ответить",exact:true}));
          await page.waitForFunction(
            async () =>
              window.remotePeer &&
              (await window.bytes(window.remotePeer)) > 0 &&
              (await window.bytes(window.localPeer)) > 0,
            null,
            { timeout: 12000 },
          );
          await page.waitForFunction(() => {
            const meter = window.outputMeter;
            if (!meter || meter.context.state !== "running") return false;
            const samples = new Float32Array(meter.fftSize);
            meter.getFloatTimeDomainData(samples);
            return samples.some((sample) => Math.abs(sample) > 0.001);
          }, null, {timeout: 8000});
          const volume = connectedSurface.getByRole("button", {name:"Громкость", exact:true});
          await volume.click();
          const slider = connectedSurface.getByRole("slider");
          await slider.press("Home");
          await page.waitForFunction(()=>window.callGain.gain.value === 0,null,{timeout:3000});
          await slider.press("End");
          await page.waitForFunction(()=>window.callGain.gain.value === 1,null,{timeout:3000});
          // Android can suspend the WebAudio graph while this menu is open.
          // The native fallback must immediately become the selected sink.
          await page.evaluate(() => window.outputMeter.context.suspend());
          await page.waitForFunction(() => Array.from(document.querySelectorAll("audio")).some(a => a.srcObject && !a.muted && !a.paused), null, {timeout:3000});
          const output = connectedSurface.locator("select").filter({has:connectedSurface.locator('option[value="qa-speaker-alt"]')});
          await output.selectOption("qa-speaker-alt");
          assert.deepEqual(await page.evaluate(()=>({native:window.qaNativeSink??null,graph:window.qaGraphSink??null})),{native:"qa-speaker-alt",graph:null});
          await slider.fill("50");
          await page.waitForFunction(()=>Array.from(document.querySelectorAll("audio")).some(a=>a.srcObject && a.volume===.5));
          await page.evaluate(()=>window.outputMeter.context.resume());
          await page.waitForFunction(()=>{const a=Array.from(document.querySelectorAll("audio")).find(a=>a.srcObject);const m=window.outputMeter;const x=new Float32Array(m.fftSize);m.getFloatTimeDomainData(x);return a&&!a.muted&&!a.paused&&m.context.state==="running"&&x.every(v=>Math.abs(v)<.001)});
          await volume.click();
          console.log("PASS suspended graph → actual native sink, no duplicate after resume",width);
          await connectedSurface.getByRole("dialog").getByText(/^06:/).waitFor();
          if (width === 390) {
            await connectedSurface.getByRole("button", {name:"Свернуть звонок",exact:true}).click();
            await connectedSurface.locator('[data-surface="mini"]').waitFor();
            await connectedSurface.getByRole("button", {name:"Вернуть звонок",exact:true}).click();
          }
          await connectedSurface.getByRole("button", {name:"Микрофон",exact:true}).click();
          await page.waitForFunction(() =>
            window.localPeer
              .getSenders()
              .some((s) => s.track && !s.track.enabled),
          );
          if (width === 390) {
            await connectedSurface.getByRole("button", {name:"Свернуть звонок",exact:true}).click();
            await page.evaluate(() => window.failPeer(true));
          } else await connectedSurface.getByRole("button", {name:"Завершить",exact:true}).click();
          await page.getByRole("dialog").waitFor({state:"hidden"});
          assert.equal(await page.getByText(/Сбой звонка/).count(), 0);
          await page.waitForFunction(
            () => window.localPeer.signalingState === "closed",
          );
          await page.waitForFunction(() => window.outputMeter.context.state === "closed");
          if (width === 1366) {
            await page.evaluate(() => window.ring());
            const failedSurface = await openCall(page.getByRole("dialog").getByRole("button", {name:"Ответить",exact:true}));
            await failedSurface.getByRole("dialog").getByText(/^06:/).waitFor();
            await page.evaluate(() => window.failPeer(false));
            await page.getByText(/Сбой звонка/).waitFor();
            await page.getByRole("dialog").waitFor({ state: "hidden" });
            console.log("PASS failed WebRTC while server still reports active");
          }
          console.log(
            "PASS WebRTC audio RTP both ways, audible output, mute, mini, end",
            width,
          );
        } else {
          await page.evaluate(() =>
            Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
              value: () => Promise.reject(new Error("denied")),
            }),
          );
          await page.evaluate(() => window.ring());
          await openCall(page.getByRole("dialog").getByRole("button", {name:"Ответить",exact:true}));
          await page.getByText(/Сбой звонка/).waitFor();
        }
        await page.evaluate(() => window.mockVideoPanel());
        const testPanel = page.getByRole("dialog").filter({hasText:"Тест видео"});
        const frames = testPanel.getByRole("button", {name:"Поменять видео местами"});
        await frames.first().waitFor();
        assert.equal(await frames.first().locator("canvas").getAttribute("data-qa-track"), "remote");
        const remoteCanvas = await frames.first().locator("canvas").elementHandle();
        const localCanvas = await frames.last().locator("canvas").elementHandle();
        const largeBox = await frames.first().boundingBox();
        const smallBox = await frames.last().boundingBox();
        assert(largeBox && smallBox && largeBox.width > 2 * smallBox.width && largeBox.height >= smallBox.height);
        if (process.env.WA_SCREENSHOTS) await page.screenshot({path: `call-${width}-${dark}.png`});
        await frames.first().click();
        assert.equal(await frames.first().locator("canvas").getAttribute("data-qa-track"), "local");
        assert.equal(await frames.last().locator("canvas").getAttribute("data-qa-track"), "remote");
        assert.equal(await page.evaluate(([a,b])=>a.isConnected && b.isConnected,[remoteCanvas,localCanvas]),true);
        await frames.last().click();
        assert.equal(await frames.first().locator("canvas").getAttribute("data-qa-track"), "remote");
        assert.equal(await testPanel.locator("[data-call-controls]").getByRole("button").count(),5);
        await testPanel.getByRole("button",{name:"Дополнительно"}).click();
        await testPanel.getByRole("button",{name:"Повернуть видео собеседника"}).click();
        assert.equal(await page.evaluate(()=>window.qaRotations),1);

        const dimensions = await page.evaluate(() => {
          const {astraPeerRotation,fillVideoFrame,fitVideoFrame,previewSize,rotatedSize}=window.qaGeometry;
          return [astraPeerRotation(160,120,1),astraPeerRotation(160,120,3),astraPeerRotation(120,160,1),
            fitVideoFrame(120,160,160,120),previewSize(1080,1920),fillVideoFrame(120,160,160,120),
            astraPeerRotation(160,120,2,0,2),astraPeerRotation(160,120,3,90,0),
            rotatedSize(160,120,270)];
        });
        assert.deepEqual(dimensions,[90,270,0,{x:35,y:0,width:90,height:120},{width:360,height:640},
          {x:0,y:35,width:120,height:90},180,0,{width:120,height:160}]);
        if (width === 390) {
          await page.setViewportSize({width:844,height:390});
          const toolbar = await testPanel.locator("[data-call-controls]").boundingBox();
          assert(toolbar && toolbar.y + toolbar.height <= 390);
        }
        await page.evaluate(() => window.removeMockVideo());
        console.log("PASS full-size + corner video, two-way swap without recreating canvases, orientation, toolbar",width,dark);
        assert.deepEqual(errors, []);
        console.log("PASS", width, dark ? "dark" : "light");
        await page.close();
      }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.log(e.stack.slice(0, 440));
  process.exitCode = 1;
});
