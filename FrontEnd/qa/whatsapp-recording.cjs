const { chromium } = require("playwright-core"), { build } = require("esbuild");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
(async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),"deer-recording-"));
  try {
    // Synthetic visual/oscillator only: never access production archives.
    execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=red:s=320x120:d=3:r=15,drawbox=x=160:y=0:w=160:h=120:color=blue:t=fill","-f","lavfi","-i","sine=frequency=440:duration=3","-c:v","libvpx","-c:a","libopus","-shortest",temp+"/both.webm"]);
    execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-f","lavfi","-i","sine=frequency=440:duration=3","-c:a","libmp3lame",temp+"/audio.mp3"]);
    const video = fs.readFileSync(temp+"/both.webm").toString("base64"), audio = fs.readFileSync(temp+"/audio.mp3").toString("base64");
    const source = `
import {createRoot} from "react-dom/client";
import {WhatsAppProvider} from "./src/components/wa-calls/phone";
import {CallJournal} from "./src/app/[locale]/(dashboard)/calls/CallJournal";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
createRoot(document.getElementById("app")).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><WhatsAppProvider><CallJournal whatsapp/></WhatsAppProvider></QueryClientProvider>);
`;
    const result=await build({
      stdin:{contents:source,resolveDir:process.cwd(),loader:"tsx"},jsx:"automatic",bundle:true,write:false,outdir:"out",define:{"process.env":"{}","process.env.NODE_ENV":'"production"'},
      plugins:[{name:"fixture",setup(b){
        b.onResolve({filter:/^(next-intl|@\/hooks\/useAuth|@\/hooks\/usePhoneLines|@\/hooks\/useClientCall|@\/lib\/api|@\/i18n\/navigation)$/},a=>({path:a.path,namespace:"fixture"}));
        b.onResolve({filter:/\/CreateDealSheet$/},a=>({path:"sheet",namespace:"fixture"}));
        b.onResolve({filter:/^\.\/video$/},a=>a.importer.endsWith("/phone.tsx") ? {path:"video",namespace:"fixture"} : undefined);
        b.onLoad({filter:/.*/, namespace:"fixture"},a=>({contents:
          a.path==="sheet"?'export const CreateDealSheet=()=>null':
          a.path==="video"?'export const canVideo=()=>true, verifyVideo=async()=>true, videoCapability=()=>({transport:true,recording:true}), cameraCall=async()=>({screens:{local:document.createElement("canvas"),remote:document.createElement("canvas")}, stop:()=>{},start:()=>{},requestKeyframe:()=>{},orientPeer:()=>{},ready:()=>true})':
          a.path==="next-intl"?'export const useTranslations=()=>x=>x,useLocale=()=>"ru"':
          a.path.endsWith("useAuth")?'const data={role:"ADMIN",tenantId:"qa",id:"test"};export const useMe=()=>({data})':
          a.path.endsWith("usePhoneLines")?'export const usePhoneLines=()=>({data:[]})':
          a.path.endsWith("useClientCall")?'export const useClientCall=()=>undefined':
          a.path.endsWith("navigation")?'export const Link="a"':`
const now=Date.now(), timestamp=offset=>new Date(now+offset).toISOString()
const make=(id,name,video,files)=>({id,name,video,files,phone:"+15550100100",createdAt:timestamp(-37000),answeredAt:timestamp(-36000),endedAt:timestamp(-1000),seconds:35,status:"completed",direction:"outbound",line:"QA"})
const items=[make("ready","QA-ready",true,[{kind:"audio",status:"ready"},{kind:"video",status:"ready"}]),make("failed","QA-failed",true,[{kind:"audio",status:"ready"},{kind:"video",status:"failed"}]),make("processing","QA-processing",true,[{kind:"video",status:"processing"}]),make("audio","QA-audio",false,[{kind:"audio",status:"ready"}])]
const blobs={video:new Blob([Uint8Array.from(atob(${JSON.stringify(video)}),c=>c.charCodeAt(0))],{type:"video/webm"}),audio:new Blob([Uint8Array.from(atob(${JSON.stringify(audio)}),c=>c.charCodeAt(0))],{type:"audio/mpeg"})}
window.qaRequests=[];window.qaCalls=[];window.qaRevoked=[]
const revoke=URL.revokeObjectURL.bind(URL);URL.revokeObjectURL=x=>{window.qaRevoked.push(x);revoke(x)}
export const API_BASE_URL="",axiosInstance={get:async(url,config)=>{
 if(url.endsWith("connection"))return {data:{state:"ready",enabled:true,dial:true,video:true,phone:"+15550100000"}}
 if(url.includes("/recordings/")){window.qaRequests.push(url);return {data:blobs[url.split("/").at(-1)]}}
 if(url.endsWith("calls"))return {data:{items:config?.params?.active?[]:items,total:items.length,counts:{all:items.length}}}
 return {data:{}}
},post:async(url,body)=>{
 if(url.endsWith("/calls")){window.qaCalls.push(body);return {data:{id:"demo",ticket:"fixture"}}}
 if(url.endsWith("/offer"))throw Error("Fixture ends at signalling boundary")
 if(url.endsWith("/end"))return {data:{}}
 throw Error("Unexpected synthetic request")
}}
`}));
      }}],
    });
    const browser=await chromium.launch({args:["--no-sandbox","--allow-loopback-in-peer-connection","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--autoplay-policy=no-user-gesture-required"]});
    try{
      for(const width of [390,1366])for(const dark of [false,true]){
        const page=await browser.newPage({viewport:{width,height:800},isMobile:width===390,hasTouch:width===390});
        page.setDefaultTimeout(10000);
        const errors=[]; page.on("pageerror",e=>errors.push(e.message.slice(0,150)));
        await page.route("**/*",r=>r.fulfill({contentType:"text/html",body:'<!doctype html><html class="'+(dark?"dark":"")+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main id="app"></main></body></html>'}));
        await page.goto("https://qa.invalid");
        const css=".next/static/css";for(const name of fs.readdirSync(css).filter(x=>x.endsWith(".css")))await page.addStyleTag({path:css+"/"+name});
        await page.addStyleTag({path:"public/theme.css"});
        await page.addStyleTag({content:result.outputFiles.find(x=>x.path.endsWith(".css")).text});
        await page.addScriptTag({content:result.outputFiles.find(x=>x.path.endsWith(".js")).text});
        const row=id=>page.locator('article[id="call-whatsapp:'+id+'"]');
        const dialog=page.getByRole("dialog");
        const openVideo=async id=>{await row(id).getByRole("button",{name:"Смотреть видеозапись",exact:true}).click();await dialog.waitFor()};
        const close=async()=>{await dialog.getByRole("button",{name:"Close",exact:true}).click();await dialog.waitFor({state:"hidden"})};
        const fullscreen=()=>dialog.getByRole("button",{name:"На весь экран",exact:true});
        await openVideo("ready");
        await page.waitForFunction(()=>{const v=document.querySelector('[role=dialog] video');return v?.videoWidth===320&&v?.videoHeight===120});
        assert.equal(await dialog.locator("audio").count(),0);
        assert.deepEqual(await page.evaluate(()=>window.qaRequests),["whatsapp-calls/calls/ready/recordings/video"]);
        const dims=await dialog.boundingBox();assert(dims&&dims.x>=-1&&dims.x+dims.width<=width+1&&dims.y>=-1&&dims.y+dims.height<=801);
        // Ensure the actual media is playing and its composite preserves the two halves.
        await page.waitForFunction(()=>document.querySelector('[role=dialog] video')?.currentTime>0);
        const colors=await dialog.locator("video").evaluate(v=>{const c=document.createElement("canvas");c.width=320;c.height=120;const ctx=c.getContext("2d");ctx.drawImage(v,0,0);return [Array.from(ctx.getImageData(80,60,1,1).data),Array.from(ctx.getImageData(240,60,1,1).data)]});
        assert(colors[0][0]>150&&colors[1][2]>150);
        await fullscreen().click();
        await page.waitForFunction(()=>!!document.fullscreenElement||!!document.querySelector('[aria-label="Выйти из полноэкранного режима"]'));
        await dialog.getByRole("button",{name:"Выйти из полноэкранного режима",exact:true}).click();
        await page.waitForFunction(()=>!document.fullscreenElement);
        // Test the native iPhone branch in isolation (WebKit device test remains manual).
        await page.evaluate(()=>{Object.defineProperty(document,"fullscreenEnabled",{configurable:true,value:false});window.qaIOS=0;HTMLVideoElement.prototype.webkitEnterFullscreen=function(){window.qaIOS++}});
        await fullscreen().click();assert.equal(await page.evaluate(()=>window.qaIOS),1);
        // Then verify non-native viewport expansion works and exits.
        await page.evaluate(()=>delete HTMLVideoElement.prototype.webkitEnterFullscreen);
        await fullscreen().click();
        await dialog.getByRole("button",{name:"Выйти из полноэкранного режима",exact:true}).waitFor();
        await page.waitForTimeout(200);const expanded=await dialog.boundingBox();assert(expanded&&expanded.width>=width-2&&expanded.height>=798,JSON.stringify(expanded));
        await dialog.getByRole("button",{name:"Выйти из полноэкранного режима",exact:true}).click();
        await close();
        assert.equal(await page.evaluate(()=>window.qaRevoked.length),1);
        await openVideo("failed");
        await dialog.getByText(/Видеозапись недоступна/).waitFor();assert.equal(await dialog.locator("video,audio").count(),0);
        assert.equal(await page.evaluate(()=>window.qaRequests.length),1);
        await dialog.getByRole("button",{name:"Слушать только аудио",exact:true}).click();
        await dialog.locator("audio").waitFor({state:"attached"});
        await page.waitForFunction(()=>document.querySelector('[role=dialog] audio')?.readyState>=1);
        assert.equal(await dialog.locator("video").count(),0);
        assert.deepEqual(await page.evaluate(()=>window.qaRequests),["whatsapp-calls/calls/ready/recordings/video","whatsapp-calls/calls/failed/recordings/audio"]);
        await close();
        await openVideo("processing");await dialog.getByText(/Видеозапись ещё обрабатывается/).waitFor();
        assert.equal(await dialog.locator("video,audio").count(),0);await close();
        // Same real CallJournal expanded-card flow, real provider, mock call network.
        for(const [id,kind] of [["ready","video"],["audio","audio"]]){
          await row(id).getByRole("button",{name:/Исходящий · Действия/}).click();
          const button=row(id).getByRole("button",{name:kind==="video"?"Видеозвонок WhatsApp":"Аудиозвонок WhatsApp",exact:true});
          assert.equal(await row(id).getByRole("button",{name:/^(Видео|Аудио)звонок WhatsApp$/}).count(),1);
          await button.click();
          await dialog.getByText(kind==="video"?"Повторить видеозвонок?":"Повторить аудиозвонок?").waitFor();
          const before=await page.evaluate(()=>window.qaCalls.length);
          await dialog.getByRole("button",{name:"Отмена",exact:true}).click();
          assert.equal(await page.evaluate(()=>window.qaCalls.length),before);
          await button.click();await dialog.getByRole("button",{name:"Позвонить",exact:true}).click();
          await page.waitForFunction(n=>window.qaCalls.length===n+1,before);
          assert.equal(await page.evaluate(()=>window.qaCalls.at(-1).video),kind==="video");
          await page.waitForTimeout(500);
          assert.equal(await page.evaluate(()=>window.qaCalls.length),before+1);
          assert.equal(await dialog.count(),0);
          // The synthetic offer rejects after recording request type. Let the real cleanup finish.
          await page.waitForTimeout(2000);
        }
        assert.deepEqual(errors,[]);
        console.log("PASS real CallJournal playback + native/CSS fullscreen + video/audio confirmation",width,dark?"dark":"light");
        await page.close();
      }
    }finally{await browser.close()}
  }finally{fs.rmSync(temp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
