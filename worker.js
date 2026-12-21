const QUEUE = "4.2";
const API = "https://be-svitlo.oe.if.ua/schedule-by-queue?queue=" + QUEUE;
const FAST = 10*60e3;
const SLOW = 120*60e3;
const POLL_OFFSET = 5*60e3;
// UTC and Kyiv hour offsets are whole hours; :05/:15/... therefore align in both.
function pollSlot(at){return Math.ceil((at-POLL_OFFSET)/FAST)*FAST+POLL_OFFSET;}
function nextPollSlot(at,quiet=false){return pollSlot(at+1)+(quiet?SLOW-FAST:0);}
const MONTHS = "січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня".split(" ");
const WEEKDAYS = ["неділя","понеділок","вівторок","середа","четвер","п’ятниця","субота"];
const fmt = new Intl.DateTimeFormat("en-GB", {timeZone:"Europe/Kyiv", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
function local(now) {
  const p = Object.fromEntries(fmt.formatToParts(now).map(x=>[x.type,x.value]));
  return {date:p.year+"-"+p.month+"-"+p.day,minute:+p.hour*60 + +p.minute};
}
function shift(date, days) {
  const d = new Date(date+"T00:00:00Z"); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10);
}
function label(date) { const [,m,d]=date.split("-").map(Number); return d+" "+MONTHS[m-1]+", "+WEEKDAYS[new Date(date+"T00:00:00Z").getUTCDay()]; }
function dayLabel(date,today) { return (date===today?"сьогодні, ":date===shift(today,1)?"завтра, ":"")+label(date); }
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
const outageIcon = minutes=>minutes<=210?"🕯":"💀";
const pick = items=>items[Math.floor(Math.random()*items.length)];
const phrases = {
  before: [
    "Готуй свічки, зараз цвікло вимкнут за п'єтнадцєть мінут",
    "Діставай ту свою батарейку, за п'єтнадцєть мінут цвікло гепнут",
    "Ану гайда шукати ліхтарик, за п'єтнадцєть мінут цвікло си сховає!",
    "Докінчуй, шо там робиш, бо за п'єтнадцєть мінут буде темно, єк у пивници."
  ],
  after: [
    "Йди став свої ті во рибні кутлєти в духовку. Цвікло дали п'єт хвилин туво.",
    "Не знаю, як ви то пережили, але цвікло нарешті вернулосі. Можна включєти теплу підлогу котові.",
    "Ой, зацвіло цвікло! Ану швидко став баняк на плиту, доки є нагода.",
    "Файно, вже видно, де коти си розлягли. Цвікло знов з нами!"
  ],
  more: [
    "Йооой, шо то сі коїт. Цвікла нинька буде менше",
    "Ади на маєш. Цвікла забрали.",
    "Та йой, ґаздо, знов нам того цвікла відщипнули.",
    "Шо за напасть, знов свічкам роботи додали."
  ],
  less: [
    "О. Файно є. Нинька цвікла троха додали.",
    "Фист! Троха у Кийові забрали, нам троха додали.",
    "Слава Богу, ще пару справ устигнемо з цвіклом!",
    "Таки си усміхнула нам доля — менше сидітимемо при свічках."
  ],
  equal: [
    "От і треба було їм то шіпати? Те ж саме ж виходить.",
    "Аби їх качка копнула! Знову все перекрутили!",
    "Переклали з одної кишені в другу, а цвікла стільки ж!",
    "Йой, тепер знов переписуй, шо на котру годину запланував."
  ],
  light: [
    "Йой, та вже, бувало й гірше!",
    "Та то ще по-божому, ґаздо!",
    "Е, з таким графіком ще можна жити!",
    "Троха при свічках посидимо, не біда."
  ],
  moderate: [
    "Ади, принесли графік. Плануй, коли робити діла.",
    "Ади, ґаздо, диви сі, коли цвікло буде.",
    "Славайсу! Осьо маю свіжий графік.",
    "Ну, шо маємо, то маємо. Тримай графік."
  ],
  severe: [
    "Мати Василева, шо то сі коїт?!",
    "Аби їх качка копнула! То вже перебір!",
    "Йооой, та то вже не графік, а кара Божа!",
    "Шляк би трафив! Свічки скорше згорят, ніж цвікло дадут!"
  ],
  tomorrowClear: [
    "Вимикай той свій дурний блєтті. Зоутра жиєм без него. Цвікло вимикати не будуть.",
    "Зоутра велике свєто! Нє, не Йордана. Відключень цвікла не буде!",
    "Готуйте брудні речі. Зоутра машинка робе нон-стоп. Відключень не буде!",
    "Ой, файно! Зоутра навіть ліхтарику вихідний дали.",
    "Ховай свічки до шухляди, ґаздо, зоутра не знадоблютьсі!"
  ],
  todayClear: ["Фист, нинька жиєм з цвіклом!","Ану став усе заряджати, нинька не мають цвікла забирати.","Файно є, свічки нинька най відпочивают."],
  quiet: ["Три днини без графіків вимкнень! Файно. Про дні з цвіклом більше не пишу, графік пильнуватиму раз на 2 години.","Три днини графіків вимкнень не було. Перепочину й я: зазиратиму у графік раз на 2 години.","Вже три днини без графіків вимкнень. Най буде тихо, пильнуватиму раз на 2 години."],
  resume: ["Ой, знову маємо вимкнення. Буду пильнувати графік кожні 10 хвилин!","Йой, свічки знов знадоблятьсі. Тепер зазиратиму в графік кожні 10 хвилин.","Таки не забули за нас. Вертаюсі до перевірок раз на 10 хвилин!"],
  snapshot: ["Ади, ось шо маємо.","Осьо, ґаздо, графік під руков.","Глянув, тримай, аби не загубив."]
};
function message(date, slots, old, completed, now, update, snapshot=false) {
  const cutoff = date===now.date?now.minute:-1;
  const currentKeys = new Set(slots.map(key));
  const effective = union([...slots,...completed]);
  const removed = (old||[]).filter(a=>a[1]>cutoff&&!currentKeys.has(key(a)));
  const tomorrow=date===shift(now.date,1);
  const delta=total(effective)-total([...(old||[]),...completed]);
  const severity=total(effective)>480||effective.some(([a,b])=>outageIcon(b-a)==="💀")?"severe":total(effective)<=180?"light":"moderate";
  const type=snapshot?"snapshot":effective.length?severity:update?(delta>0?"more":delta<0?"less":"equal"):tomorrow?"tomorrowClear":"todayClear";
  let headline=pick(phrases[type]);
  if(tomorrow&&update) headline=headline.replace(/Нинька/g,"Зоутра").replace(/нинька/g,"зоутра");
  const lines=[headline,"", (update?"Оновлений графік: ":"Графік: ")+dayLabel(date,now.date),""];
  const rows = [...effective.map(a=>({a,removed:false})), ...removed.map(a=>({a,removed:true}))].sort((x,y)=>x.a[0]-y.a[0]||Number(y.removed)-Number(x.removed)||x.a[1]-y.a[1]);
  for (const {a,removed} of rows) {
    const text=(a[1]<=cutoff&&!removed?"✔️":outageIcon(a[1]-a[0]))+" "+hhmm(a[0])+" - "+hhmm(a[1])+" ("+duration(a[1]-a[0])+")";
    lines.push("<blockquote>"+(removed?"<s>"+text+"</s>":text)+"</blockquote>");
  }
  if (!effective.length) lines.push("<blockquote>💡 Нема планових вимкнень!</blockquote>");
  if (effective.length) lines.push("","Разом: "+duration(total(effective)));
  return lines.join("\n");
}
function plan(state, dates, now) {
  const next=JSON.parse(JSON.stringify(state)), events=[];
  next.days??={}; next.quiet??=false;
  const today=now.date, tomorrow=shift(today,1);
  const checkedAt=epoch(today,now.minute);
  // Start conservatively on upgrade; historical cancellations cannot be reconstructed.
  next.lastOutageSeenAt??=checkedAt;
  // A dated plan with a non-empty interval resumes notifications.
  const outage = Object.entries(dates).some(([d,s])=>(d===today||d===tomorrow)&&s.length);
  if (outage) next.lastOutageSeenAt=Math.max(next.lastOutageSeenAt,checkedAt);
  if (outage&&next.quiet) {
    events.push(pick(phrases.resume));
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
  // Missing dates are not evidence of a clear schedule.
  if (!next.quiet&&!outage&&Object.hasOwn(dates,today)&&checkedAt-next.lastOutageSeenAt>=72*60*60e3&&![today,tomorrow].some(d=>next.days[d]?.slots.length)) {
    next.quiet=true;
    for(let i=events.length-1;i>=0;i--)if(events[i].includes("💡 Нема планових вимкнень!")&&!events[i].includes("<s>"))events.splice(i,1);
    events.push(pick(phrases.quiet));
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
  const today=local(new Date(now)).date;
  if(j.type==="before"){
    const minutes=Math.max(1,Math.ceil((x.start-now)/MIN));
    const headline=minutes===15?pick(phrases.before):"Йой, цвікло мають вимкнути за "+duration(minutes)+"!";
    return "⚠️ "+headline+"\n\nЗа графіком: "+dayLabel(x.date,today)+"\n"+outageIcon(x.b-x.a)+" "+span+"\n\nДо вимкнення: "+duration(minutes)+".";
  }
  const next=intervals(s).find(y=>y.date===today&&y.start>now);
  const afterMinutes=Math.floor((now-x.end)/MIN);
  let text="💡 "+pick(afterMinutes===5?phrases.after:phrases.after.slice(1))+"\n\nЗа графіком: "+dayLabel(today,today)+".";
  if(next)return text+"\nНаступне вимкнення за "+duration(Math.ceil((next.start-now)/MIN))+".\n\n"+outageIcon(next.b-next.a)+" "+hhmm(next.a)+" - "+hhmm(next.b)+" ("+duration(next.b-next.a)+")";
  if(!s.days?.[today])return text+"\nГрафіка на цей день ще не маю.";
  return text+"\nБільше вимкнень не заплановано.";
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
  if(s.pending?.length){
    const seen=new Set();
    for(const p of s.pending){
      if(seen.has(p.chat))continue;
      seen.add(p.chat);target=Math.min(target,Math.max(now+1000,p.retryAt||now+1000));
    }
  }
  return Math.max(now+1000,Math.min(target,...future));
}

async function tg(env, method, params) {
  const res=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/"+method,{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(params),signal:AbortSignal.timeout(15000)
  });
  if(!res.ok) throw Object.assign(Error("Telegram HTTP "+res.status),{status:res.status});
  const data=await res.json(); if(!data.ok) throw Error("Telegram rejected request");
  return data.result;
}
async function webhookSecret(env) {
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(env.SETUP_CODE+":"+env.BOT_TOKEN));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
function retryAfter(value,now) {
  if(!value)return 0;
  if(/^\d+$/.test(value.trim())){
    const delay=Number(value)*1000;return Number.isFinite(delay)?delay:0;
  }
  const date=Date.parse(value);
  return Number.isFinite(date)?Math.max(0,date-now):0;
}
function failedPoll(s,err,now){
  s.failures=Math.min((s.failures||0)+1,32);
  const delay=Math.min(24*60*MIN,(s.quiet?SLOW:FAST)*2**s.failures);
  s.nextPoll=pollSlot(now+Math.max(delay,retryAfter(err.retryAfter,now)));
  s.blockedUntil=s.nextPoll;
}
async function source(s) {
  const headers={Accept:"application/json"};
  const cached=s.sourceCache;
  if(cached?.data){
    if(cached.etag)headers["If-None-Match"]=cached.etag;
    if(cached.lastModified)headers["If-Modified-Since"]=cached.lastModified;
  }
  const r=await fetch(API,{headers,cache:"no-store",signal:AbortSignal.timeout(15000)});
  s.lastHttpStatus=r.status;
  if(r.status===304&&cached?.data)return {...cached,etag:r.headers.get("ETag")||cached.etag,lastModified:r.headers.get("Last-Modified")||cached.lastModified};
  if(!r.ok) throw Object.assign(Error("Source HTTP "+r.status),{retryAfter:r.headers.get("Retry-After")});
  return {data:await r.json(),etag:r.headers.get("ETag"),lastModified:r.headers.get("Last-Modified")};
}
function migrate(s){
  s.subscribers??=s.chat?[s.chat]:[];
  s.pending=(s.pending||[]).flatMap(p=>typeof p==="string"?(s.chat?[{chat:s.chat,text:p}]:[]):[p]);
  s.invites??={};
  if(s.pollVersion!==4){
    const now=Date.now();
    // Preserve any existing Retry-After; otherwise realign the previous schedule.
    if(s.blockedUntil>now)s.nextPoll=Math.max(s.nextPoll||0,s.blockedUntil);
    else if(s.chat&&s.quiet&&s.lastSuccess)s.nextPoll=nextPollSlot(s.lastSuccess,true);
    else if(s.chat&&s.nextPoll&&s.pollVersion!==3)s.nextPoll=Math.min(s.nextPoll,pollSlot(now));
    s.pollVersion=4;
  }
  return s;
}
function enqueue(s,chat,text){
  s.pending.push({chat,text});
}
function broadcast(s,events){
  for(const text of events)for(const chat of s.subscribers)enqueue(s,chat,text);
}
function snapshots(s,now){
  const today=local(new Date(now));
  return [today.date,shift(today.date,1)].filter(d=>s.days?.[d]).map(d=>message(d,s.days[d].slots,null,s.days[d].completed||[],today,false,true));
}
function inviteCode(){
  return Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,"0")).join("");
}
const BOT_DESCRIPTION="Йой, де цвікло? 💡\n\nПильную графік вимкнень у черзі "+QUEUE+" на Прикарпаттю. Напишу, як графік перекрутили, нагадаю за 15 хвилин до вимкнення і за 5 хвилин по нім, за графіком. Аби ти знав, коли заряджати батарейку, пекти кутлєти й гріти котові лапки.\n\nПідключення за запрошенням.";
const BOT_ABOUT="💡 Пильную цвікло на Прикарпаттю, черга "+QUEUE+". Графіки, зміни й нагадування по-гуцульськи.";
function welcome(owner){
  return "Славайсу! 💡 Я — Де цвікло?\n\nВідтепер пильную цвікло у твоїй черзі "+QUEUE+". Як мають вимкнути — дам знати за 15 хвилин, а за 5 хвилин по нім скажу, шо там за графіком. Як графік перекрутять, теж напишу.\n\n/refresh — глянути останній графік\n"+(owner?"/invite — запросити когось до бота":"/stop — відписатися")+"\n\nНай цвікло тримаєсі, а батарейка відпочиває!";
}
const INVITE_REQUIRED="Славайсу! 💡 Я пильную цвікло у черзі "+QUEUE+". Аби підключитися, попроси у власника бота одноразове запрошення.";
export default {
  async fetch(req,env) {
    const url=new URL(req.url);
    if(req.method!=="POST") return new Response("Де цвікло?",{status:200});
    if(!env.BOT_TOKEN||!env.SETUP_CODE) return new Response("Not configured",{status:503});
    if(url.pathname==="/setup"){
      if(req.headers.get("Authorization")!=="Bearer "+env.SETUP_CODE) return new Response("Forbidden",{status:403});
      await tg(env,"setWebhook",{url:url.origin+"/telegram",secret_token:await webhookSecret(env),allowed_updates:["message"],max_connections:1});
      await tg(env,"setMyCommands",{commands:commands});
      await tg(env,"setMyDescription",{description:BOT_DESCRIPTION});
      await tg(env,"setMyShortDescription",{short_description:BOT_ABOUT});
      return Response.json({ok:true});
    }
    if(url.pathname!=="/telegram"||req.headers.get("X-Telegram-Bot-Api-Secret-Token")!==await webhookSecret(env)) return new Response("Forbidden",{status:403});
    const stub=env.MONITOR.get(env.MONITOR.idFromName("queue-4.2"));
    return stub.fetch("https://internal/update",{method:"POST",body:await req.text()});
  }
};
const ownerCommands=[{command:"status",description:"Стан бота"},{command:"sleep",description:"Тихий режим"},{command:"awake",description:"Звичайний режим"}];
const commands=[{command:"refresh",description:"Глянути свіжий графік"},{command:"invite",description:"Запросити до бота (власник)"},{command:"stop",description:"Відписатися (гість)"},{command:"help",description:"Шо вміє цей бот?"}];
export class Monitor {
  constructor(ctx,env){this.ctx=ctx;this.env=env;this.tail=Promise.resolve();}
  serial(fn){const run=this.tail.then(fn);this.tail=run.catch(()=>{});return run;}
  async get(){return migrate((await this.ctx.storage.get("state"))||{days:{},quiet:false,pending:[]});}
  async save(s){await this.ctx.storage.put("state",s);}
  async send(chat,text){await tg(this.env,"sendMessage",{chat_id:chat,text,parse_mode:"HTML"});}
  async flush(s){
    const blocked=new Set();
    for(let i=0;i<s.pending.length;){
      const p=s.pending[i];
      if(blocked.has(p.chat)||p.retryAt>Date.now()){blocked.add(p.chat);i++;continue;}
      try{await this.send(p.chat,p.text);}
      catch(err){
        if(err.status!==403&&err.status!==400){
          p.retryAt=Date.now()+MIN;blocked.add(p.chat);i++;await this.save(s);continue;
        }
        // A blocked bot or invalid chat must not hold up the other subscribers.
        console.warn("Telegram delivery rejected",err.status);
      }
      s.pending.splice(i,1);await this.save(s);
    }
  }
  async check(s,manualChat=null){
    if(!s.subscribers.length)return;
    let now=Date.now();
    // Set a recovery alarm before any network request.
    await this.ctx.storage.setAlarm(now+FAST);
    // Alerts and /refresh use the cached schedule between polls; they never cause extra API calls.
    const refresh=now>=(s.blockedUntil||0)&&(!s.nextPoll||s.nextPoll<=now);
    let events=[], sourceOk=!!s.lastSuccess&&!(s.blockedUntil>now);
    if(refresh){
      s.lastPoll=now; s.lastHttpStatus=null;
      try{
        const cache=await source(s);
        now=Date.now();
        const dates=parse(cache.data,local(new Date(now)).date);
        const result=plan(s,dates,local(new Date(now)));
        s=result.next; events=result.events; sourceOk=true;
        s.sourceCache=cache;
        s.failures=0; s.blockedUntil=0; s.lastSuccess=now;
        s.nextPoll=nextPollSlot(now,s.quiet);
        syncObserved(s,now);
      }catch(err){
        console.warn("Schedule check failed",err?.name||"Error");
        sourceOk=false;failedPoll(s,err,Date.now());
      }
      console.log(JSON.stringify({event:"schedule_poll",at:new Date(s.lastPoll).toISOString(),mode:s.quiet?"quiet":"normal",httpStatus:s.lastHttpStatus,success:sourceOk,nextPoll:s.nextPoll,quietEligibleAt:s.lastOutageSeenAt==null?null:s.lastOutageSeenAt+72*60*MIN}));
    }
    now=Date.now();
    syncObserved(s,now);
    events.push(...collectAlerts(s,now));
    broadcast(s,events);
    if(manualChat!==null){
      const views=snapshots(s,now);
      const today=local(new Date(now)).date;
      const freshDates=sourceOk?parse(s.sourceCache?.data||[],today):{};
      const stale=[today,shift(today,1)].some(d=>s.days?.[d]&&!Object.hasOwn(freshDates,d));
      if(!sourceOk||stale)enqueue(s,manualChat,"Йой, свіжого графіка зараз не дістану. "+(views.length?"Ось останній відомий, може бути застарілим.":"Спробуй ще раз трохи згодом."));
      if(views.length)for(const view of views)enqueue(s,manualChat,view);
      else if(sourceOk)enqueue(s,manualChat,"Поки свіжого графіка нема. Не вгадаю навмання, чи буде цвікло.");
    }
    await this.save(s);
    await this.ctx.storage.setAlarm(nextWake(s,now));
    try{await this.flush(s);}catch(err){console.warn("Telegram delivery failed",err?.name||"Error");}
    await this.ctx.storage.setAlarm(nextWake(s,Date.now()));
    // Existing deployments get the new command menu without resetting their secrets or webhook.
    if(!s.commandsV3){
      try{await tg(this.env,"setMyCommands",{commands});await tg(this.env,"setMyCommands",{scope:{type:"chat",chat_id:s.chat},commands:[...commands,...ownerCommands]});s.commandsV3=true;await this.save(s);}
      catch(err){console.warn("Telegram command menu update failed",err?.name||"Error");}
    }
    if(!s.profileV3){
      try{
        await tg(this.env,"setMyDescription",{description:BOT_DESCRIPTION});
        await tg(this.env,"setMyShortDescription",{short_description:BOT_ABOUT});
        s.profileV3=true;await this.save(s);
      }catch(err){console.warn("Telegram profile update failed",err?.name||"Error");}
    }
  }
  async alarm(){return this.serial(async()=>{const s=await this.get();await this.check(s);});}
  async fetch(req){
    return this.serial(async()=>{
      const update=await req.json(),m=update.message;
      if(!m||m.chat?.type!=="private"||!m.text)return new Response("OK");
      const command=m.text.trim().split(/\s+/);
      command[0]=command[0].split("@")[0];
      let s=await this.get();
      const chat=m.chat.id;
      if(!s.chat){
        if(command[0]!=="/start"||command[1]!==this.env.SETUP_CODE){
          if(command[0]==="/start")await this.send(chat,INVITE_REQUIRED);
          return new Response("OK");
        }
        s.chat=chat;s.subscribers=[chat];
        enqueue(s,chat,welcome(true));
        s.lastUpdate=update.update_id;await this.save(s);
        await this.ctx.storage.setAlarm(Date.now()+FAST);
        await this.check(s);
        return new Response("OK");
      }
      if(update.update_id===s.lastUpdate)return new Response("OK");
      if(!s.subscribers.includes(chat)){
        const code=command[1];
        if(command[0]!=="/start"||!code||!Object.hasOwn(s.invites,code)||s.invites[code]<=Date.now()){
          if(command[0]==="/start")await this.send(chat,INVITE_REQUIRED);
          return new Response("OK");
        }
        delete s.invites[code];s.subscribers.push(chat);
        s.lastUpdate=update.update_id;
        enqueue(s,chat,welcome(false));
        const views=snapshots(s,Date.now());
        if(views.length){
          if(s.blockedUntil>Date.now()||!s.lastSuccess)enqueue(s,chat,"Ось останній відомий графік; може бути застарілим.");
          for(const view of views)enqueue(s,chat,view);
        }else enqueue(s,chat,"Графіка поки не маю. Як дістану — напишу!");
        await this.save(s);await this.ctx.storage.setAlarm(nextWake(s,Date.now()));
        await this.flush(s);return new Response("OK");
      }
      s.lastUpdate=update.update_id;await this.save(s);
      if(command[0]==="/refresh")await this.check(s,chat);
      else if(["/status","/sleep","/awake"].includes(command[0])){
        if(chat!==s.chat)return new Response("OK");
        const now=Date.now();
        if(command[0]!=="/status"){
          s.quiet=command[0]==="/sleep";
          if(!s.quiet)s.lastOutageSeenAt=now;
          s.nextPoll=Math.max(s.blockedUntil||0,nextPollSlot(now,s.quiet));
          await this.save(s);await this.ctx.storage.setAlarm(nextWake(s,now));
          console.log(JSON.stringify({event:"manual_mode",mode:s.quiet?"quiet":"normal",nextPoll:s.nextPoll}));
        }
        const stamp=t=>t?fmt.format(new Date(t)):"невідомо";
        await this.send(chat,["Режим: "+(s.quiet?"тихий (2 години)":"звичайний (10 хвилин)"),"Остання перевірка: "+stamp(s.lastPoll),"Остання успішна: "+stamp(s.lastSuccess),"HTTP: "+(s.lastHttpStatus??"невідомо"),"Наступна перевірка: "+stamp(s.nextPoll),"Тихий режим не раніше: "+(s.quiet?"вже активний":stamp(s.lastOutageSeenAt==null?null:s.lastOutageSeenAt+72*60*MIN))].join("\n"));
      }
      else if(command[0]==="/invite"&&chat===s.chat){
        const bot=await tg(this.env,"getMe",{});
        for(const code of Object.keys(s.invites))if(s.invites[code]<=Date.now())delete s.invites[code];
        const code=inviteCode();s.invites[code]=Date.now()+24*60*MIN;
        enqueue(s,chat,"Ось одноразове запрошення на 24 години. Перешли його тому, кого хочеш підключити:\n\nhttps://t.me/"+bot.username+"?start="+code);
        await this.save(s);await this.ctx.storage.setAlarm(nextWake(s,Date.now()));await this.flush(s);
      }
      else if(command[0]==="/stop"&&chat!==s.chat){
        s.subscribers=s.subscribers.filter(id=>id!==chat);
        s.pending=s.pending.filter(p=>p.chat!==chat);await this.save(s);
        await this.send(chat,"Бувай здоров! Більше не писатиму про цвікло.");
      }
      else if(command[0]==="/start"){
        await this.send(chat,welcome(chat===s.chat));
      }
      else if(command[0]==="/help"){
        await this.send(chat,"Пильную чергу "+QUEUE+". Попереджу за 15 хвилин до вимкнення і за 5 хвилин по нім. /refresh — глянути графік зараз. "+(chat===s.chat?"/invite — запросити когось. /status — стан. /sleep — тихий режим. /awake — звичайний режим.":"/stop — відписатися."));
      }
      return new Response("OK");
    });
  }
}

