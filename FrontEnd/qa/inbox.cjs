const {chromium}=require('playwright-core'),{build}=require('esbuild'),assert=require('node:assert/strict'),fs=require('fs')
;(async()=>{
 const app=await build({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
 import {createRoot} from 'react-dom/client'
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
 import {PrimaryChat} from './src/components/PrimaryChat'
 createRoot(document.querySelector('main')).render(<QueryClientProvider client={new QueryClient()}><PrimaryChat provider="astra" tenantId="qa"/><PrimaryChat provider="wazzup" tenantId="qa"/></QueryClientProvider>)`},
 jsx:'automatic',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixtures',setup(b){
 b.onResolve({filter:/^@\/(lib\/api|components\/wa-calls\/phone)$/},a=>({path:a.path,namespace:'fixture'}))
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
 let active='w'
 export const useText=()=>a=>a,usePhone=()=>({line:{state:'ready'}})
 export const axiosInstance={get:async()=>({data:{active,channels:[{provider:'astra',channelId:'a',phone:'+15550100200',ready:true},{provider:'wazzup',channelId:'w',phone:'+15550100300',ready:true}]}}),put:async(path,c)=>{if(path!=='inbox/primary')throw Error();active=c.channelId}}`}))
 }}]})
 const browser=await chromium.launch({args:['--no-sandbox']})
 try{for(const width of [390,1366]){
 const page=await browser.newPage({viewport:{width,height:740}})
 page.setDefaultTimeout(6000)
 await page.setContent('<main style="max-width:740px"></main>')
 if(process.env.QA_CSS)for(const f of fs.readdirSync(process.env.QA_CSS).filter(x=>x.endsWith('.css')))await page.addStyleTag({path:process.env.QA_CSS+'/'+f})
 await page.addStyleTag({path:'public/theme.css'})
 await page.addScriptTag({content:app.outputFiles[0].text})
 page.on('dialog',d=>d.accept())
 await page.getByRole('button',{name:'Использовать для чатов'}).click()
 await page.locator('section').first().getByText('Основной канал чатов').waitFor()
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.screenshot({path:'../channel-'+width+'.png',clip:{x:0,y:0,width:Math.min(width,760),height:300}})
 await page.getByRole('button',{name:'Использовать для чатов'}).click()
 await page.locator('section').last().getByText('Основной канал чатов').waitFor()
 console.log('PASS',width)
 }}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
