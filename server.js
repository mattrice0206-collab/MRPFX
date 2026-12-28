const crypto=require('crypto'),fs=require('fs'),path=require('path');
const DIR=process.env.MRPFX_DATA||__dirname,F=path.join(DIR,'config.json'),logos={};
function type(b){return b[0]===0x89?'image/png':b[0]===0xff?'image/jpeg':b.subarray(0,3).toString()==='GIF'?'image/gif':b.subarray(8,12).toString()==='WEBP'?'image/webp':/<svg/i.test(b.subarray(0,4000).toString())?'image/svg+xml':null}
let cfg={companion:'',vmix:'127.0.0.1'};
try{Object.assign(cfg,JSON.parse(fs.readFileSync(F)))}catch{}
let show={g:'none',match:0,side:'home',ticker:true,bug:false,tds:true,mark:true,fx:'white',title:'',period:'all',team:1,player:0,custom:null,colorL:'',colorR:'',n:0};
const show2={...show,ticker:false,tds:false};
let preview={...show},events=[],data=null,prev=null,error='Waiting for CourtStats',last=0;
const clock={left:480000,since:0,length:8};
const left=()=>clock.since?Math.max(0,clock.left-(Date.now()-clock.since)):clock.left;
const stop=()=>{clock.left=left();clock.since=0};
const label=q=>q==='OT'?'OT':'Q'+q;
const time=()=>{const l=left(),c=Math.ceil(l/1000);return l<60000?(Math.floor(l/100)/10).toFixed(1):Math.floor(c/60)+':'+String(c%60).padStart(2,'0')};
function event(t,head,player,detail,score){last=Math.max(Date.now(),last+1);events=events.concat({id:last,teamId:t.id,head,player,team:t.name,logo:t.logo,detail,score}).slice(-20)}
function team(t,id){
  let img=Buffer.from(String(t.logo||'').split(',')[1]||'','base64');
  if(!type(img))img=fs.readFileSync(path.join(__dirname,'brand','icon.png'));
  const v=crypto.createHash('sha1').update(img).digest('hex').slice(0,8);logos[id]={img};
  const players=t.players.map(p=>({key:String(p.number),name:p.name,number:p.number,slot:p.classYear||'',height:p.height||'',season:String(p.seasonStats||''),starter:p.isStarter,on:p.isOnCourt,pts:p.stats.pts,s:p.stats}));
  const sum=k=>players.reduce((n,p)=>n+(p.s[k]||0),0),totals={};
  for(const k of['fgm','fga','tpm','tpa','ftm','fta','reb','ast','stl','blk','to','pf'])totals[k]=sum(k);
  return{id,name:t.name,abbrev:String(t.name).slice(0,4).toUpperCase(),logo:`/logo/${id}?v=${v}`,score:t.score,color:t.color,timeouts:(t.timeouts?.full||0)+(t.timeouts?.thirty||0),to:{full:t.timeouts?.full||0,thirty:t.timeouts?.thirty||0},players,totals,
    starters:players.filter(p=>p.on),bench:players.filter(p=>!p.on)};
}
let run={id:0,pts:0},log=[];
// popouts come from what changed since the last read of live.json
function trend(){const v=[0,0,0];for(let i=log.length-1;i>=0&&v[2]<20;i--){v[log[i].id-1]+=log[i].gain;v[2]+=log[i].gain}return v}
function timeout(t,kind){event(t,'Timeout',t.name,'');Object.assign(events.at(-1),{timeout:kind,left:t.timeouts})}
function popouts(a,b){
  for(const t of[a,b]){
    const old=prev.find(x=>x.id===t.id),gain=t.score-old.score;
    for(const k of['full','thirty'])if(t.to[k]<old.to[k])timeout(t,k);
    if(gain>0){
      log.push({id:t.id,gain});
      run=run.id===t.id?{id:t.id,pts:run.pts+gain}:{id:t.id,pts:gain};
      const p=t.players.find(p=>p.pts>(old.players.find(o=>o.key===p.key)?.pts??p.pts));
      event(t,gain===3?'Three pointer':gain===1?'Free throw':'Bucket',p?p.name:t.name,p?`${p.pts} points`:`+${gain}`,true);events.at(-1).pts=gain;
      if(run.pts>=8&&run.pts-gain<8)event(t,`${run.pts}-0 run`,t.name,'Unanswered');
    }
    for(const p of t.players){const o=old.players.find(o=>o.key===p.key);if(!o)continue;
      for(const n of[10,20,30,40])if(o.pts<n&&p.pts>=n)event(t,`${n} points`,p.name,t.name);
      const dd=x=>['pts','reb','ast','stl','blk'].filter(k=>x.s[k]>=10).length;
      if(dd(o)<2&&dd(p)>=2)event(t,'Double-double',p.name,`${p.pts} pts, ${p.s.reb} reb, ${p.s.ast} ast`);
    }
  }
}
// remembers which quarter each shot was first seen in, so charts can filter by quarter or half
const SF=path.join(DIR,'shot-quarters.json');let tags={game:'',shots:[]};try{tags=JSON.parse(fs.readFileSync(SF))}catch{}
function quarters(d){
  const game=d.away.name+'|'+d.home.name,fresh=tags.game!==game,pool={};
  if(!fresh)for(const[k,q]of tags.shots)(pool[k]||=[]).push(q);
  const shots=(d.shots||[]).map(s=>{
    const k=[s.team,s.number,s.x,s.y,+!!s.made].join(),old=pool[k]?.shift(),own=s.quarter??s.period;
    // shots already there when a game is first opened after the 1st quarter have no known quarter
    const q=own!=null?String(own).replace(/^Q/,''):old??(fresh&&String(d.quarter)!=='1'?'':String(d.quarter));
    return[k,q];
  });
  const next={game,shots};
  if(JSON.stringify(next)!==JSON.stringify(tags)){tags=next;try{fs.writeFileSync(SF,JSON.stringify(tags))}catch{}}
  return shots.map(x=>x[1]);
}
function read(){
  if(clock.since&&!left())stop();
  try{
    const d=JSON.parse(fs.readFileSync(process.env.CF_LIVE,'utf8')),a=team(d.away,1),h=team(d.home,2);
    if(data&&data.week!==label(d.quarter)){clock.since=0;clock.left=(d.quarter==='OT'?4:clock.length)*60000}
    if(prev&&prev[0].name===a.name&&prev[1].name===h.name)popouts(a,h);
    prev=[a,h];error='';const qs=quarters(d);
    data={league:'CourtStats connected',week:label(d.quarter),matchups:[{away:a,home:h,title:'',final:false}],standings:[a,h],divisions:[],
      // far half is mirrored so every shot sits on one hoop
      shots:(d.shots||[]).map((s,i)=>{const far=s.x>430;return{q:qs[i],team:s.team==='home'?2:1,key:String(s.number),x:far?860-s.x:s.x,y:far?520-s.y:s.y,made:s.made,three:s.three}})};
  }catch{}
}
setInterval(read,400).unref?.();read();
const send=(code,body,type='application/json',extra={})=>new Response(type==='application/json'?JSON.stringify(body):body,{status:code,headers:{'Content-Type':type,'Cache-Control':'no-store',...extra}});
// vMix keying: a channel goes on layer 10 of the previewed input, so vMix transitions both together
let keyed=[];
const vurl=q=>`http://${cfg.vmix}:8088/api/${q?'?'+new URLSearchParams(q):''}`;
async function vcall(q){const r=await fetch(vurl(q),{signal:AbortSignal.timeout(2000)});if(!r.ok)throw Error('vMix refused '+(q?.Function||'the request'));return r.text()}
async function vstate(){
  const x=await vcall().catch(()=>{throw Error('Cannot reach vMix. Turn on its Web Controller and check the address.')});
  const inputs=[...x.matchAll(/<input ([^>]*?)>([\s\S]*?)<\/input>/g)].map(([,a,body])=>{
    const at=n=>a.match(new RegExp('\\b'+n+'="([^"]*)"'))?.[1]||'';
    return{key:at('key'),number:at('number'),title:at('title'),layers:[...body.matchAll(/<overlay index="\d+" key="([^"]+)"/g)].map(m=>m[1])}});
  const by=n=>inputs.find(i=>i.number===n);
  return{inputs,preview:by(x.match(/<preview>(\d+)</)?.[1]),active:by(x.match(/<active>(\d+)</)?.[1]),
    overlays:[...x.matchAll(/<overlay number="\d+"[^>]*>(\d+)</g)].map(m=>by(m[1]))};
}
const unlayer=k=>vcall({Function:'MultiViewOverlayOff',Input:k.input,Value:10});
async function key(ch){
  const v=await vstate(),want=ch===2?/MRPFX 2/i:/MRPFX(?! 2)/i;
  const gfx=v.inputs.find(i=>want.test(i.title));
  if(!gfx)throw Error(`Add the NDI source for channel ${ch} to vMix first`);
  if(!v.preview||v.preview.key===v.active?.key||v.preview.key===gfx.key)throw Error('Put the source you want in vMix preview first');
  if([v.active,...v.overlays].some(i=>i&&(i.key===gfx.key||i.layers.includes(gfx.key))))throw Error(`Channel ${ch} is on air. Key the other channel.`);
  const s=ch===2?show2:show;
  Object.assign(s,preview,{bug:s.bug,ticker:s.ticker,tds:s.tds,mark:s.mark,fx:'cut',n:s.n+1});
  await vcall({Function:'SetMultiViewOverlay',Input:v.preview.key,Value:'10,'+gfx.key});
  await vcall({Function:'MultiViewOverlayOn',Input:v.preview.key,Value:10});
  keyed=keyed.filter(k=>k.input!==v.preview.key).concat({input:v.preview.key,gone:0});
}
// take the layer off once that source is neither on air nor in preview (after the transition has finished)
setInterval(async()=>{
  if(!keyed.length)return;
  try{const v=await vstate();
    for(const k of[...keyed]){
      if(k.input===v.active?.key||k.input===v.preview?.key){k.gone=0;continue}
      k.gone||=Date.now();
      if(Date.now()-k.gone>2500){await unlayer(k);keyed=keyed.filter(x=>x!==k)}
    }
  }catch(e){console.log('vMix:',e.message)}
},500).unref?.();
module.exports=async req=>{
  const {host,pathname:p,searchParams}=new URL(req.url);
  if(host!=='app')return send(404,{});
  if(req.method==='POST'){
    let j;try{j=await req.json()}catch{return send(400,{})}
    if(p==='/api'){
      const call=(u,b)=>module.exports(new Request('mrpfx://app'+u,{method:'POST',body:JSON.stringify(b)})).then(r=>r.json());
      const ch=j.ch===2?2:1,list=data?.matchups||[];let error='';
      if(j.cmd==='preview')preview.g=String(j.g);
      if(j.cmd==='air'){preview.g=String(j.g);await call('/take',{ch})}
      if(j.cmd==='take')await call('/take',{ch});
      if(j.cmd==='clear')await call('/show',{ch,g:'none'});
      if(j.cmd==='key'||j.cmd==='unkey')error=(await call('/'+j.cmd,{ch})).error||'';
      if(j.cmd==='toggle'&&['bug','ticker','tds','mark'].includes(j.what)){
        const v=!show[j.what];show[j.what]=v;if(j.what==='mark')show2.mark=preview.mark=v}
      if(j.cmd==='matchup'&&list.length)preview.match=(preview.match+(j.step<0?-1:1)+list.length)%list.length;
      if(j.cmd==='side')preview.side=preview.side==='home'?'away':'home';
      if(j.cmd==='testtd')await call('/testtd',{});
      
      const m=list[preview.match];
      return send(200,{error,preview:preview.g,ch1:show.g,ch2:show2.g,bug:show.bug,ticker:show.ticker,tds:show.tds,mark:show.mark,side:preview.side,matchup:m?`${m.away.abbrev} v ${m.home.abbrev}`:''});
    }
    if(p==='/preview')Object.assign(preview,j);
    if(p==='/show'){
      const{ch,bug,ticker,tds,...rest}=j;
      if(ch)Object.assign(ch===2?show2:show,rest);
      else{Object.assign(show,rest,JSON.parse(JSON.stringify({bug,ticker,tds})));Object.assign(show2,rest)}
    }
    if(p==='/key'||p==='/unkey'){
      try{if(p==='/key')await key(j.ch);else{for(const k of keyed)await unlayer(k);keyed=[]}}catch(e){return send(200,{error:e.message})}
    }
    if(p==='/take'){const s=j.ch===2?show2:show;Object.assign(s,preview,{bug:s.bug,ticker:s.ticker,tds:s.tds,mark:s.mark,n:s.n+1})}
    if(p==='/clock'){if(j.set>=0){clock.since=0;clock.left=+j.set}else if(j.add){const on=!!clock.since;stop();clock.left=Math.max(0,clock.left+ +j.add);if(on)clock.since=Date.now()}else if(j.length>0){clock.length=+j.length;clock.since=0;clock.left=clock.length*60000}else if(clock.since)stop();else if(clock.left)clock.since=Date.now()}
    if(p==='/testto'){const t=data?.standings.find(x=>x.id===j.team);if(t)timeout(t,'full')}
    if(p==='/testtd'){
      const t=data?.standings.find(x=>x.id===j.team)||data?.standings[0];
      if(t)event(t,'Three pointer',t.players[0]?.name||'Test Player','Test popout',true),events.at(-1).pts=3;
    }
    if(p==='/config'){for(const k in cfg)if(typeof j[k]==='string'&&j[k])cfg[k]=j[k].trim();fs.writeFileSync(F,JSON.stringify(cfg));}
    return send(200,show);
  }
  if(p==='/state'){
    if(data)data.matchups[0].title=data.week+' '+time();
    return send(200,{show:searchParams.get('ch')==='2'?show2:show,preview,events,data,run,trend:trend(),error,running:!!clock.since,time:time()});
  }
  if(p.startsWith('/logo/')){
    const img=logos[+p.slice(6)]?.img;
    return img?send(200,img,type(img),{'Content-Security-Policy':'sandbox'}):send(404,{});
  }
  const brand=p.match(/^\/brand\/([a-z0-9-]+)\.(png|jpg|svg|woff2)$/);
  if(brand){const f=path.join(__dirname,'brand',brand[1]+'.'+brand[2]);return fs.existsSync(f)?send(200,fs.readFileSync(f),{png:'image/png',jpg:'image/jpeg',svg:'image/svg+xml',woff2:'font/woff2'}[brand[2]]):send(404,{})}
  const file={'/':'control.html','/overlay':'overlay.html'}[p];
  return file?send(200,fs.readFileSync(path.join(__dirname,file)),'text/html; charset=utf-8'):send(404,{});
};
