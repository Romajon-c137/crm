const assert=require('node:assert/strict'),crypto=require('node:crypto')
const host=process.env.WA_TEST_SOCKET
assert.match(host,/^\/tmp\/wa-test\.\w+$/)
const {PrismaClient}=require('../generated/prisma-client/client'),{PrismaPg}=require('@prisma/adapter-pg')
const {saveVideo,streamVideo}=require('../src/routes/whatsapp-calls/video-files')
const db=new PrismaClient({adapter:new PrismaPg({host,port:54892,database:'postgres',user:'postgres'})})
async function run(){
process.env.WA_ARCHIVE_KEY=crypto.randomBytes(32).toString('base64')
const tenantId=crypto.randomUUID(),userId=crypto.randomUUID(),upload=crypto.randomUUID(),u={tenantId,userId,role:'ADMIN'}
await db.tenant.create({data:{id:tenantId,name:'QA',slug:tenantId}})
const {id}=await db.waCall.create({data:{tenantId,sid:tenantId,generation:tenantId,operator:userId,video:true,phone:'+15550100000',line:'+15550100001',direction:'inbound',status:'connected',answeredAt:new Date()}})
const fixture=require('child_process').execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=160x120:rate=15:duration=2','-f','lavfi','-i','smptebars=size=160x120:rate=15:duration=2','-f','lavfi','-i','sine=frequency=700:duration=2','-filter_complex','[0][1]hstack','-c:v','libvpx','-threads','1','-c:a','libopus','-f','webm','pipe:1'])
const s={db,cache:{get:async()=>upload,set:async()=>{},delete:async()=>{}},retention:90}
const first={index:0,upload,chunk:fixture.subarray(0,4096).toString('base64')}
await assert.rejects(saveVideo(s,{...u,userId:'other'},id,first))
await assert.rejects(saveVideo(s,u,id,{...first,upload:crypto.randomUUID()}))
await saveVideo(s,u,id,first);await saveVideo(s,u,id,first)
await assert.rejects(saveVideo(s,u,id,{index:2,upload,both:true}))
await saveVideo(s,u,id,{index:1,upload,chunk:fixture.subarray(4096).toString('base64')})
await saveVideo(s,u,id,{index:2,upload,both:true})
let result=[]
const response={status(){return this},set(){return this},type(){return this},write(b){result.push(b);return true},end(){}}
await assert.rejects(streamVideo(s,{...u,tenantId:'foreign'},id,undefined,false,response))
await streamVideo(s,u,id,'bytes=4000-4200',false,response)
assert.deepEqual(Buffer.concat(result),fixture.subarray(4000,4201))
result=[];await streamVideo(s,u,id,undefined,false,response)
assert.deepEqual(Buffer.concat(result),fixture)
console.log('PASS WebM encrypted chunks, duplicates, ownership, completeness, Range')
}
run().catch(e=>{console.log(e.name,e.code);process.exitCode=1}).finally(()=>db.$disconnect())
