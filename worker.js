const QUEUE = "4.2";
const API = "https://be-svitlo.oe.if.ua/schedule-by-queue?queue=" + QUEUE;
const FAST = 15*60e3, SLOW = 120*60e3;
const MONTHS = "січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня".split(" ");
const fmt = new Intl.DateTimeFormat("en-GB", {timeZone:"Europe/Kyiv", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
function local(now) {
  const p = Object.fromEntries(fmt.formatToParts(now).map(x=>[x.type,x.value]));
  return {date:p.year+"-"+p.month+"-"+p.day,minute:+p.hour*60 + +p.minute};
}
function shift(date, days) {
  const d = new Date(date+"T00:00:00Z"); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10);
}
function label(date) { const [,m,d]=date.split("-").map(Number); return d+" "+MONTHS[m-1]; }
function minute(s) {
  if (s==="24:00") return 1440;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)) throw Error("invalid time");
  const [h,m]=s.split(":").map(Number); return h*60+m;
}
const key = a=>a.join("-");
function union(slots) {
  const result=[];
  for (const [a,b] of slots.slice().sort((x,y)=>x[0]-y[0]||x[1]-y[1])) {
    const last=result.at(-1);
    if (last && a<=last[1]) last[1]=Math.max(last[1],b);
    else result.push([a,b]);
  }
  return result;
}
function parse(data, today) {
  if (!Array.isArray(data)) throw Error("invalid payload");
  const dates={};
  for (const item of data) {
    const match=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(item.eventDate);
    if (!match) throw Error("invalid date");
    const d=match[3]+"-"+match[2]+"-"+match[1];
    if (d!==today && d!==shift(today,1)) continue;
    const rows=item.queues?.[QUEUE];
    if (!Array.isArray(rows)) continue;
    const slots=[];
    for (const row of rows) {
      if (Number(row.status)!==1) throw Error("unknown status");
      const a=minute(row.from); let b=minute(row.to);
      if (b===0 && a>0) b=1440;
      if (a>=b) throw Error("invalid interval");
      slots.push([a,b]);
    }
    if (Object.hasOwn(dates,d)) throw Error("duplicate date");
    dates[d]=union(slots);
  }
  return dates;
}
const hhmm = m=>String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0");
function plural(n, words) { return n+" "+words[n%100>=11&&n%100<=14?2:n%10===1?0:n%10>=2&&n%10<=4?1:2]; }
function duration(n) {
  const h=Math.floor(n/60),m=n%60;
  return [h?plural(h,["година","години","годин"]):"",m?plural(m,["хвилина","хвилини","хвилин"]):""].filter(Boolean).join(", ")||"0 хвилин";
}
const total = slots=>union(slots).reduce((n,[a,b])=>n+b-a,0);
function message(date, slots, old, completed, now, update) {
  const cutoff = date===now.date?now.minute:-1;
  const currentKeys = new Set(slots.map(key));
  const effective = union([...slots,...completed]);
  const removed = (old||[]).filter(a=>a[1]>cutoff&&!currentKeys.has(key(a)));
  if (!update && effective.length===0) return "🟢"+label(date)+" — ґаздуємо зі світлом, без вимкнень!";
  const headline = update?"Оновили графік вимкнень":"Оце графік вимкнень";
  const lines=[headline+" на "+(date===now.date?"нині":"завтра")+", "+label(date)];
  const rows = [...effective.map(a=>({a,removed:false})), ...removed.map(a=>({a,removed:true}))].sort((x,y)=>x.a[0]-y.a[0]||Number(y.removed)-Number(x.removed)||x.a[1]-y.a[1]);
  for (const {a,removed} of rows) {
    const text=(a[1]<=cutoff&&!removed?"✔️":"🔴")+hhmm(a[0])+" - "+hhmm(a[1])+" ("+duration(a[1]-a[0])+")";
    lines.push(removed?"<s>"+text+"</s>":text);
  }
  if (!effective.length) lines.push("🟢Нема більше планових вимкнень!");
  lines.push("Разом: "+duration(total(effective)));
  return lines.join("\n");
}
function plan(state, dates, now) {
  const next=JSON.parse(JSON.stringify(state)), events=[];
  next.days??={}; next.quiet??=false;
  const today=now.date, tomorrow=shift(today,1);
  // A dated plan with a non-empty interval resumes the fast checks.
  const outage = Object.entries(dates).some(([d,s])=>(d===today||d===tomorrow)&&s.length);
  if (outage&&next.quiet) {
    events.push("Ой, знову маємо вимкнення. Буду пильнувати графік кожні 15 хвилин!");
    next.quiet=false;
  }
  for (const date of [today,tomorrow]) {
    if (!Object.hasOwn(dates,date)) continue;
    const slots=dates[date], prev=next.days[date];
    const completed=union([...(prev?.completed||[]),...(date===today?(prev?.slots||[]).filter(x=>x[1]<=now.minute):[])]);
    const hadOutage=!!prev?.hadOutage || (date===today&&(prev?.slots||[]).some(x=>x[0]<now.minute));
    const changed = !prev || JSON.stringify(prev.slots)!==JSON.stringify(slots);
    if (changed&&(!next.quiet||slots.length)) events.push(message(date,slots,prev?.slots,completed,now,!!prev));
    next.days[date]={slots,completed,hadOutage};
  }
  // Only count dated, known plans, and only after their day has ended.
  const three=[1,2,3].map(n=>next.days[shift(today,-n)]);
  if (!next.quiet&&!outage&&three.every(x=>x&&x.slots.length===0&&x.completed.length===0&&!x.hadOutage)&&![today,tomorrow].some(d=>next.days[d]?.slots.length)) {
    next.quiet=true;
    for(let i=events.length-1;i>=0;i--)if(events[i].startsWith("🟢"))events.splice(i,1);
    events.push("Три днини підряд без вимкнень! Файно. Про дні зі світлом більше не пишу, графік пильнуватиму раз на 2 години.");
  }
  for (const d of Object.keys(next.days)) if (d<shift(today,-4)) delete next.days[d];
  return {next,events};
}


const MIN=60000;
// Translate a Kyiv calendar date/time into an epoch timestamp, respecting DST.
function epoch(date,m){
  const target=Date.parse(date+"T00:00:00Z")+m*MIN;
  let guess=target;
  for(let i=0;i<4;i++){
    const p=local(new Date(guess));
    const represented=Date.parse(p.date+"T00:00:00Z")+p.minute*MIN;
    if(represented===target)break;
    guess+=target-represented;
  }
  return guess;
}
function intervals(s){
  const all=[];
  for(const [date,day] of Object.entries(s.days||{})){
    for(const [a,b] of union([...(day.slots||[]),...(day.completed||[])])){
      all.push({date,a,b,start:epoch(date,a),end:epoch(date,b),id:date+":"+a+"-"+b});
    }
  }
  all.sort((x,y)=>x.start-y.start);
  return all;
}
function syncObserved(s,now){
  const was=s.observed||{}, observed={};
  for(const x of intervals(s))observed[x.id]=was[x.id]??now;
  s.observed=observed;
  s.alerted??={};
  for(const id of Object.keys(s.alerted)){
    if(id.slice(2,12)<shift(local(new Date(now)).date,-4))delete s.alerted[id];
  }
}
function alertJobs(s,now){
  const jobs=[], all=intervals(s), today=local(new Date(now)).date;
  for(const x of all){
    if(x.date<shift(today,-1)||x.date>shift(today,1))continue;
    const before="W:"+x.date+":"+x.a, after="R:"+x.date+":"+x.b;
    // Warning is keyed by starting time, so a change to only the end cannot cause a duplicate.
    if(!s.alerted?.[before]&&now<x.start&&!all.some(y=>y.end===x.start)){
      jobs.push({type:"before",key:before,due:x.start-15*MIN,x});
    }
    // Do not announce a historical restoration if the bot learned about it after the end.
    const known=s.observed?.[x.id];
    if(!s.alerted?.[after]&&known!==undefined&&known<=x.end&&now<=x.end+20*MIN&&!all.some(y=>y.start<=x.end+5*MIN&&y.end>x.end+5*MIN)){
      jobs.push({type:"after",key:after,due:x.end+5*MIN,x});
    }
  }
  return jobs.sort((a,b)=>a.due-b.due);
}
function alertText(s,j,now){
  const x=j.x, span=hhmm(x.a)+" - "+hhmm(x.b)+" ("+duration(x.b-x.a)+")";
  if(j.type==="before")return "⚠️ Йой, за "+duration(Math.max(1,Math.ceil((x.start-now)/MIN)))+" вимкнуть цвікло!\n🔴"+span;
  const today=local(new Date(now)).date;
  const next=intervals(s).find(y=>y.date===today&&y.start>now);
  let text="🟢 Файно, за графіком цвікло вже є!";
  if(next)return text+"\nНаступне вимкнення за "+duration(Math.ceil((next.start-now)/MIN))+".\n🔴"+hhmm(next.a)+" - "+hhmm(next.b)+" ("+duration(next.b-next.a)+")";
  if(!s.days?.[today])return text+"\nГрафіка на нині ще не маю.";
  return text+"\nНа нині більше вимкнень не заплановано.";
}
function collectAlerts(s,now){
  const events=[];
  for(const j of alertJobs(s,now)){
    if(j.due>now)continue;
    // Skip a restoration if another outage is already active or if source timestamps are stale.
    s.alerted[j.key]=true;
    if(j.type==="after"&&intervals(s).some(x=>x.start<=now&&x.end>now))continue;
    events.push(alertText(s,j,now));
  }
  return events;
}
function nextWake(s,now){
  const future=alertJobs(s,now).map(j=>Math.max(now+1000,j.due));
  let target=s.nextPoll??now;
  if(s.pending?.length)target=Math.min(target,now+MIN);
  return Math.max(now+1000,Math.min(target,...future));
}

async function tg(env, method, params) {
  const res=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/"+method,{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(params),signal:AbortSignal.timeout(15000)
  });
  if(!res.ok) throw Error("Telegram HTTP "+res.status);
  const data=await res.json(); if(!data.ok) throw Error("Telegram rejected request");
  return data.result;
}
async function webhookSecret(env) {
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(env.SETUP_CODE+":"+env.BOT_TOKEN));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
async function source() {
  const r=await fetch(API,{headers:{Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!r.ok) throw Error("Source HTTP "+r.status);
  return r.json();
}
export default {
  async fetch(req,env) {
    const url=new URL(req.url);
    if(req.method!=="POST") return new Response("Де цвікло?",{status:200});
    if(!env.BOT_TOKEN||!env.SETUP_CODE) return new Response("Not configured",{status:503});
    if(url.pathname==="/setup"){
      if(req.headers.get("Authorization")!=="Bearer "+env.SETUP_CODE) return new Response("Forbidden",{status:403});
      await tg(env,"setWebhook",{url:url.origin+"/telegram",secret_token:await webhookSecret(env),allowed_updates:["message"],max_connections:1});
      await tg(env,"setMyCommands",{commands:[{command:"refresh",description:"Глянути свіжий графік"},{command:"help",description:"Шо вміє цей бот?"}]});
      return Response.json({ok:true});
    }
    if(url.pathname!=="/telegram"||req.headers.get("X-Telegram-Bot-Api-Secret-Token")!==await webhookSecret(env)) return new Response("Forbidden",{status:403});
    const stub=env.MONITOR.get(env.MONITOR.idFromName("queue-4.2"));
    return stub.fetch("https://internal/update",{method:"POST",body:await req.text()});
  }
};
export class Monitor {
  constructor(ctx,env){this.ctx=ctx;this.env=env;this.tail=Promise.resolve();}
  serial(fn){const run=this.tail.then(fn);this.tail=run.catch(()=>{});return run;}
  async get(){return (await this.ctx.storage.get("state"))||{days:{},quiet:false,pending:[]};}
  async save(s){await this.ctx.storage.put("state",s);}
  async send(s,text){await tg(this.env,"sendMessage",{chat_id:s.chat,text,parse_mode:"HTML"});}
  async flush(s){
    while(s.pending?.length){await this.send(s,s.pending[0]);s.pending.shift();await this.save(s);}
  }
  async check(s,manual=false){
    if(!s.chat)return;
    let now=Date.now();
    // Set a recovery alarm before any network request.
    await this.ctx.storage.setAlarm(now+FAST);
    let refresh=manual||!s.nextPoll||s.nextPoll<=now||alertJobs(s,now).some(j=>j.due<=now);
    let dates={}, events=[], sourceOk=false;
    if(refresh){
      try{
        const data=await source();
        now=Date.now();
        dates=parse(data,local(new Date(now)).date);
        const result=plan(s,dates,local(new Date(now)));
        s=result.next; events=result.events; sourceOk=true;
        syncObserved(s,now);
      }catch(err){console.warn("Schedule check failed",err?.name||"Error");}
      s.nextPoll=Date.now()+(s.quiet?SLOW:FAST);
    }
    now=Date.now();
    syncObserved(s,now);
    events.push(...collectAlerts(s,now));
    s.pending=[...(s.pending||[]),...events];
    if(manual){
      if(!sourceOk)s.pending.push("Йой, не вдалося дістати свіжий графік. Спробуй ще раз трохи згодом.");
      else if(!Object.keys(dates).length)s.pending.push("Поки свіжого графіка нема. Не вгадаю навмання, чи буде світло.");
      else if(!events.length){
        const today=local(new Date(now));
        const snapshots=Object.keys(dates).sort().map(d=>message(d,dates[d],null,s.days[d]?.completed||[],today,false));
        s.pending.push("Графік той самий, файно! Ось шо маємо:\n\n"+snapshots.join("\n\n"));
      }
    }
    await this.save(s);
    await this.ctx.storage.setAlarm(nextWake(s,now));
    try{await this.flush(s);}catch(err){console.warn("Telegram delivery failed",err?.name||"Error");}
    await this.ctx.storage.setAlarm(nextWake(s,Date.now()));
  }
  async alarm(){return this.serial(async()=>{const s=await this.get();await this.check(s);});}
  async fetch(req){
    return this.serial(async()=>{
      const update=await req.json(),m=update.message;
      if(!m||m.chat?.type!=="private"||!m.text)return new Response("OK");
      const command=m.text.trim().split(/\s+/);
      let s=await this.get();
      if(!s.chat){
        if(command[0]!=="/start"||command[1]!==this.env.SETUP_CODE)return new Response("OK");
        s.chat=m.chat.id;s.pending=["Здоров був! Буду пильнувати світло у черзі 4.2. Як кортить глянути самому — пиши /refresh."];
        s.lastUpdate=update.update_id;await this.save(s);
        await this.ctx.storage.setAlarm(Date.now()+FAST);
        await this.check(s);
        return new Response("OK");
      }
      if(m.chat.id!==s.chat||update.update_id===s.lastUpdate)return new Response("OK");
      s.lastUpdate=update.update_id;await this.save(s);
      if(command[0]==="/refresh")await this.check(s,true);
      else if(command[0]==="/start"||command[0]==="/help"){
        await this.send(s,"Пильную чергу 4.2. Попереджу за 15 хвилин до вимкнення і за 5 хвилин по нім. /refresh — глянути графік зараз.");
      }
      return new Response("OK");
    });
  }
}

