import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('./worker.js',import.meta.url),'utf8');
const f=new Function(source.split('async function tg(')[0]+';return {parse,plan,local,epoch,syncObserved,alertJobs,collectAlerts,nextWake}')();
const date='2026-12-18',time=m=>f.epoch(date,m), now=m=>f.local(new Date(time(m)));
const blank=()=>f.plan({}, {[date]:[[720,810],[1110,1200]]},now(600)).next;
test('actual zero-outage payload',()=>assert.deepEqual(f.parse([{eventDate:'18.12.2026',queues:{'4.2':[]}}],date),{[date]:[]}));
test('empty response not a zero outage day',()=>assert.deepEqual(f.parse([],date),{}));
test('schedule revision shows completed and cancelled, no duplicate',()=>{
  const s=blank();
  const p=f.plan(s,{[date]:[[720,810],[1170,1200]]},now(840));
  assert.match(p.events[0],/✔️12:00/);assert.match(p.events[0],/<s>🔴18:30 - 20:00/);assert.match(p.events[0],/Разом: 2 години/);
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
  assert.match(f.collectAlerts(s,time(1205))[0],/більше вимкнень не заплановано/);
});
test('cancelled outage never alerts; reschedule new interval',()=>{
  let s=blank();f.syncObserved(s,time(600));
  s=f.plan(s,{[date]:[[750,810]]},now(700)).next;f.syncObserved(s,time(700));
  assert.equal(f.collectAlerts(s,time(705)).length,0);
  assert.match(f.collectAlerts(s,time(735))[0],/12:30 - 13:30/);
});
test('quiet mode and resumption',()=>{
  let s={};
  for(const d of ['2026-12-15','2026-12-16','2026-12-17'])s=f.plan(s,{[d]:[]},{date:d,minute:600}).next;
  let p=f.plan(s,{[date]:[]},now(600));
  assert.equal(p.next.quiet,true);assert.equal(p.events.length,1);
  assert.equal(f.plan(p.next,{[date]:[[720,810]]},now(600)).next.quiet,false);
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

