import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Monitor} from './worker.js';
const source=await readFile(new URL('./worker.js',import.meta.url),'utf8');
const f=new Function(source.split('async function tg(')[0]+';return {parse,plan,local,epoch,syncObserved,alertJobs,collectAlerts,nextWake,message,phrases,outageIcon,pollSlot,nextPollSlot}')();
const date='2026-12-18',time=m=>f.epoch(date,m), now=m=>f.local(new Date(time(m)));
const blank=()=>f.plan({}, {[date]:[[720,810],[1110,1200]]},now(600)).next;
test('actual zero-outage payload',()=>assert.deepEqual(f.parse([{eventDate:'18.12.2026',queues:{'4.2':[]}}],date),{[date]:[]}));
test('empty response not a zero outage day',()=>assert.deepEqual(f.parse([],date),{}));
test('schedule revision shows completed and cancelled, no duplicate',()=>{
  const s=blank();
  const p=f.plan(s,{[date]:[[720,810],[1170,1200]]},now(840));
  assert.match(p.events[0],/✔️ 12:00/);assert.match(p.events[0],/<s>🕯 18:30 - 20:00/);assert.match(p.events[0],/Разом: 2 години/);
  assert.equal(f.plan(p.next,{[date]:[[720,810],[1170,1200]]},now(840)).events.length,0);
});
test('alarm 15 min prior and completion 5 min after',()=>{
  const s=blank();f.syncObserved(s,time(600));s.nextPoll=time(720);
  assert.equal(f.nextWake(s,time(600)),time(705));
  assert.equal(f.collectAlerts(s,time(704)).length,0);
  assert.match(f.collectAlerts(s,time(705))[0],/15 хвилин/);
  assert.equal(f.collectAlerts(s,time(706)).length,0);
  assert.match(f.collectAlerts(s,time(815))[0],/4 години, 55 хвилин/);
  assert.match(f.collectAlerts(s,time(1095))[0],/15 хвилин/);
  assert.match(f.collectAlerts(s,time(1205))[0],/більше вимкнень не заплановано/i);
});
test('cancelled outage never alerts; reschedule new interval',()=>{
  let s=blank();f.syncObserved(s,time(600));
  s=f.plan(s,{[date]:[[750,810]]},now(700)).next;f.syncObserved(s,time(700));
  assert.equal(f.collectAlerts(s,time(705)).length,0);
  assert.match(f.collectAlerts(s,time(735))[0],/12:30 - 13:30/);
});
test('quiet mode waits 72 hours after last outage schedule, even if cancelled',()=>{
  const d='2026-12-15', tomorrow='2026-12-16';
  let s=f.plan({}, {[d]:[],[tomorrow]:[[480,660]]},{date:d,minute:600}).next;
  s=f.plan(s,{[d]:[],[tomorrow]:[[480,660]]},{date:d,minute:610}).next;
  const last=s.lastOutageSeenAt;
  s=f.plan(s,{[d]:[],[tomorrow]:[]},{date:d,minute:620}).next;
  assert.equal(s.lastOutageSeenAt,last);
  assert.equal(f.plan(s,{[date]:[]},now(609)).next.quiet,false);
  assert.equal(f.plan(s,{},now(610)).next.quiet,false);
  const p=f.plan(s,{[date]:[]},now(610));
  assert.equal(p.next.quiet,true);
  const resumed=f.plan(p.next,{[date]:[[720,810]]},now(620));
  assert.equal(resumed.next.quiet,false);
  assert.equal(resumed.next.lastOutageSeenAt,time(620));
});
test('fresh or upgraded state starts a conservative cooldown',()=>{
  const p=f.plan({days:{}},{[date]:[]},now(600));
  assert.equal(p.next.quiet,false);
  assert.equal(p.next.lastOutageSeenAt,time(600));
});
test('cross-midnight restoration',()=>{
  let s=f.plan({}, {[date]:[[1380,1440]],'2026-12-19':[[600,660]]},now(1300)).next;
  f.syncObserved(s,time(1300));
  assert.match(f.collectAlerts(s,time(1445))[0],/9 годин, 55 хвилин/);
});
test('no retrospective restoration from newly learned historical outage',()=>{
  const s=blank();f.syncObserved(s,time(812));
  assert.equal(f.collectAlerts(s,time(815)).length,0);
});
test('weekday, spacing and correct severity phrase family',()=>{
  const cases=[
    [[[720,900]],'light'],
    [[[720,750]],'light'],
    [[[740,830]],'light'],
    [[[720,901]],'moderate'],
    [[[720,930]],'moderate'],
    [[[720,931]],'severe'],
    [[[0,160],[240,400],[480,640]],'moderate'],
    [[[0,161],[240,400],[480,640]],'severe']
  ];
  for(const [slots,type] of cases){
    const msg=f.message(date,slots,[[720,810]],[],now(600),true);
    assert.ok(f.phrases[type].includes(msg.split('\n')[0]));
    assert.match(msg,/сьогодні, 18 грудня, п’ятниця\n\n/);
    assert.match(msg,/\n\nРазом:/);
  }
  for(const [slots,type] of cases){
    for(const day of [date,'2026-12-19']){
      const msg=f.message(day,slots,null,[],now(600),false);
      assert.ok(f.phrases[type].includes(msg.split('\n')[0]),type+' '+day);
    }
  }
  const canceled=f.message(date,[[720,780]],[[720,960]],[],now(600),true);
  assert.ok(f.phrases.light.includes(canceled.split('\n')[0]));
  const msg=f.message('2026-12-19',[],null,[],now(600),false);
  assert.ok(f.phrases.tomorrowClear.includes(msg.split('\n')[0]));
  assert.match(msg,/завтра, 19 грудня, субота/);
  assert.match(msg,/💡 Нема планових вимкнень/);
});
test('outage icons: 3h30 inclusive, longer than 3h30 skull; aligned polling',()=>{
  assert.equal(f.outageIcon(210),'🕯');
  assert.equal(f.outageIcon(211),'💀');
  const msg=f.message(date,[[720,930],[960,1171]],null,[],now(600),false);
  assert.match(msg,/🕯 12:00 - 15:30/);
  assert.match(msg,/💀 16:00 - 19:31/);
  assert.equal(f.nextPollSlot(time(600)),time(605));
  assert.equal(f.nextPollSlot(time(605)),time(615));
  assert.equal(f.nextPollSlot(time(605)+2300),time(615));
  assert.equal(f.nextPollSlot(time(655)),time(665));
  assert.equal(f.pollSlot(time(605)),time(605));
});
function harness(initial){
  let state=structuredClone(initial),alarm;
  const storage={get:async()=>structuredClone(state),put:async(_,s)=>{state=structuredClone(s);},setAlarm:async t=>{alarm=t;}};
  const monitor=new Monitor({storage},{BOT_TOKEN:'test',SETUP_CODE:'owner-secret'});
  const command=(id,text,update_id)=>monitor.fetch(new Request('https://internal/update',{method:'POST',body:JSON.stringify({update_id,message:{chat:{id,type:'private'},text}})}));
  return {monitor,command,state:()=>state,alarm:()=>alarm};
}
test('persistent backoff, Retry-After and conditional 304; manual requests do not bypass cooldown',async(t)=>{
  const clock=t.mock.method(Date,'now',()=>time(600));
  let current=time(600), calls=[], mode=0;
  clock.mock.mockImplementation(()=>current);
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url.includes('api.telegram.org'))return Response.json({ok:true,result:{}});
    calls.push(opts.headers);
    if(mode===0)return new Response('',{status:429,headers:{'Retry-After':'3600'}});
    if(mode===1)return new Response('',{status:503,headers:{'Retry-After':new Date(current+3*3600000).toUTCString()}});
    if(mode===2)return Response.json([{eventDate:'18.12.2026',queues:{'4.2':[]}}],{headers:{ETag:'"v1"','Last-Modified':'Fri, 18 Dec 2026 00:00:00 GMT'}});
    return new Response(null,{status:304});
  });
  const h=harness({chat:1,days:{},pending:[],commandsV2:true});
  await h.monitor.alarm();
  assert.equal(h.state().nextPoll,time(665));
  await h.command(1,'/refresh',1);assert.equal(calls.length,1);
  current=time(665);mode=1;await h.monitor.alarm();
  assert.equal(h.state().nextPoll,current+3*3600000);
  current+=3*3600000;mode=2;await h.monitor.alarm();
  assert.equal(h.state().failures,0);assert.equal(h.state().nextPoll,current+600000);
  current+=600000;mode=3;await h.monitor.alarm();
  assert.equal(calls.at(-1)['If-None-Match'],'"v1"');
  assert.ok(calls.at(-1)['If-Modified-Since']);
  assert.equal(h.state().failures,0);assert.deepEqual(h.state().days[date].slots,[]);
});
test('owner migration, single-use invitation, individual replies and shared broadcasts',async(t)=>{
  t.mock.method(Date,'now',()=>time(600));
  const sent=[];let sourceCalls=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url.endsWith('/getMe'))return Response.json({ok:true,result:{username:'tzviklo_test_bot'}});
    if(url.endsWith('/sendMessage')){sent.push(JSON.parse(opts.body));return Response.json({ok:true,result:{}});}
    if(url.includes('api.telegram.org'))return Response.json({ok:true,result:{}});
    sourceCalls++;return Response.json([{eventDate:'18.12.2026',queues:{'4.2':[{from:'12:00',to:'13:00',status:1}]}}]);
  });
  const h=harness({chat:1,days:{},pending:['legacy'],commandsV2:true});
  await h.command(1,'/invite',1);
  assert.equal(sent[0].chat_id,1);
  const code=sent[1].text.match(/start=([a-f0-9]{48})/)[1];
  await h.command(2,'/start owner-secret',2);assert.deepEqual(h.state().subscribers,[1]);
  await h.command(2,'/start '+code,3);assert.deepEqual(h.state().subscribers,[1,2]);
  await h.command(3,'/start '+code,4);assert.deepEqual(h.state().subscribers,[1,2]);
  assert.equal(sourceCalls,0);
  sent.length=0;await h.monitor.alarm();
  assert.equal(sourceCalls,1);assert.deepEqual(sent.map(x=>x.chat_id),[1,2]);assert.equal(sent[0].text,sent[1].text);
  sent.length=0;await h.command(2,'/refresh',5);
  assert.equal(sourceCalls,1);assert.ok(sent.length);assert.ok(sent.every(x=>x.chat_id===2));
  await h.command(2,'/stop',6);assert.deepEqual(h.state().subscribers,[1]);
});
test('quiet mode polls every two hours, then resumes ten-minute aligned checks when outages return',async(t)=>{
  let current=time(605),calls=0,outage=false;
  t.mock.method(Date,'now',()=>current);
  t.mock.method(globalThis,'fetch',async(url)=>{
    if(url.includes('api.telegram.org'))return Response.json({ok:true,result:{}});
    calls++;return Response.json([{eventDate:'18.12.2026',queues:{'4.2':outage?[{from:'14:00',to:'15:00',status:1}]:[]}}]);
  });
  const h=harness({chat:1,days:{},quiet:true,pending:[],commandsV2:true,profileV3:true});
  await h.monitor.alarm();
  assert.equal(h.state().nextPoll,time(725));
  current=time(615);await h.command(1,'/refresh',1);assert.equal(calls,1);
  current=time(715);await h.monitor.alarm();assert.equal(calls,1);
  current=time(725);await h.monitor.alarm();
  assert.equal(calls,2);assert.equal(h.state().nextPoll,time(845));assert.equal(h.state().quiet,true);
  current=time(845);outage=true;await h.monitor.alarm();
  assert.equal(calls,3);assert.equal(h.state().nextPoll,time(855));assert.equal(h.state().quiet,false);
});
test('upgrade restores quiet interval without bypassing an existing Retry-After',async(t)=>{
  t.mock.method(Date,'now',()=>time(615));
  const h=harness({chat:1,days:{},quiet:true,pending:[],pollVersion:3,lastSuccess:time(605),nextPoll:time(615)});
  const state=await h.monitor.get();
  assert.equal(state.nextPoll,time(725));assert.equal(state.pollVersion,4);
  const blocked=harness({chat:1,days:{},quiet:true,pending:[],pollVersion:3,lastSuccess:time(605),nextPoll:time(900),blockedUntil:time(900)});
  assert.equal((await blocked.monitor.get()).nextPoll,time(900));
});
test('description and welcome are configured without exposing activation secret',async(t)=>{
  t.mock.method(Date,'now',()=>time(600));
  const telegram=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url.includes('api.telegram.org')){
      telegram.push({method:url.split('/').at(-1),body:JSON.parse(opts.body)});
      return Response.json({ok:true,result:{}});
    }
    return Response.json([]);
  });
  const h=harness({days:{},pending:[]});
  await h.command(1,'/start owner-secret',1);
  const desc=telegram.find(x=>x.method==='setMyDescription').body.description;
  const about=telegram.find(x=>x.method==='setMyShortDescription').body.short_description;
  assert.ok(desc.length<=512&&about.length<=120);
  assert.match(desc,/цвікло/i);
  const welcome=telegram.find(x=>x.method==='sendMessage').body.text;
  assert.match(welcome,/Де цвікло/);assert.match(welcome,/\/invite/);
  assert.doesNotMatch(JSON.stringify(telegram),/owner-secret|світл|електроенергі/i);
  assert.equal(h.state().profileV3,true);
});


test('schedule uses separate quote blocks for current, cancelled and clear rows',()=>{
  const msg=f.message(date,[[720,810]],[[900,960]],[],now(600),true);
  assert.match(msg,/<blockquote>🕯 12:00 - 13:30[^<]*<\/blockquote>/);
  assert.match(msg,/<blockquote><s>🕯 15:00 - 16:00[^<]*<\/s><\/blockquote>/);
  assert.match(f.message(date,[],null,[],now(600),false),/<blockquote>💡 Нема планових вимкнень!<\/blockquote>/);
});

test('duration summary omitted for clear schedules, retained for completed outages',()=>{
  for(const day of [date,'2026-12-19']){
    assert.doesNotMatch(f.message(day,[],null,[],now(600),false),/Разом:/);
    assert.doesNotMatch(f.message(day,[],[[720,810]],[],now(600),true),/Разом:/);
  }
  assert.match(f.message(date,[],null,[[480,540]],now(600),true),/Разом:/);
});
