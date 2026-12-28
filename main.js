const {app,BrowserWindow,dialog,protocol}=require('electron');
// pages are served inside the app only: no network port, no localhost
protocol.registerSchemesAsPrivileged([{scheme:'mrpfx',privileges:{standard:true,secure:true,supportFetchAPI:true}}]);
app.setPath('userData',require('path').join(app.getPath('appData'),'MRPFX'));
app.commandLine.appendSwitch('force-device-scale-factor','1');
// keep rendering at full speed while vMix is the app in front
for(const s of['disable-renderer-backgrounding','disable-background-timer-throttling','disable-backgrounding-occluded-windows'])app.commandLine.appendSwitch(s);
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
if(!app.requestSingleInstanceLock())app.quit();
const fs=require('fs'),path=require('path');
let control;
// Chromium gives premultiplied alpha; NDI expects straight alpha.
// This is a small WebAssembly routine: plain JavaScript was too slow to keep up with 60 fps.
const wasm=new WebAssembly.Instance(new WebAssembly.Module(Buffer.from('AGFzbQEAAAABBQFgAX8AAwIBAAUDAQB/Bw0CA21lbQIAA3J1bgAACq4DAasDAgF/BHsCQANAIAEgAE8NASAB/QAEACECIAJBGP2tASEDIAP9DAEAAAABAAAAAQAAAAEAAAD9rgH9DP4AAAD+AAAA/gAAAP4AAAD9Tv1TBED9DAAAf0MAAH9DAAB/QwAAf0MgA/37Af3nASEEIANBGP2rASEFIAX9DAAAf0MAAH9DAAB/QwAAf0P9DG8SgzpvEoM6bxKDOm8SgzogBCAC/Qz/AAAA/wAAAP8AAAD/AAAA/U79+wH95gH95AH96AH9+QH9UCEFIAX9DAAAf0MAAH9DAAB/QwAAf0P9DG8SgzpvEoM6bxKDOm8SgzogBCACQQj9rQH9DP8AAAD/AAAA/wAAAP8AAAD9Tv37Af3mAf3kAf3oAf35AUEI/asB/VAhBSAF/QwAAH9DAAB/QwAAf0MAAH9D/QxvEoM6bxKDOm8SgzpvEoM6IAQgAkEQ/a0B/Qz/AAAA/wAAAP8AAAD/AAAA/U79+wH95gH95AH96AH9+QFBEP2rAf1QIQUgASACIAUgA/0MAAAAAAAAAAAAAAAAAAAAAP03/VL9CwQACyABQRBqIQEMAAsLCw==','base64'))).exports;
// finished frames go into a few reused buffers; allocating a new 8 MB one each time is slow
function straightener(){
  const pool=[0,1,2,3,4,5,6,7].map(()=>Buffer.alloc(1920*1080*4));let slot=0;
  return b=>{
  const mem=new Uint8Array(wasm.mem.buffer,0,b.length);
  mem.set(b);wasm.run(b.length);
  const out=pool[slot=(slot+1)%pool.length];out.set(mem);
  return out;
  };
}
async function startNdi(name,page){
  // short queue so each painted frame is sent once, in order, even when painting is uneven
  const queue=[];let frame=null,wake=null;const straighten=straightener();
  const grandiose=require('@stagetimerio/grandiose');
  const sender=await grandiose.send({name,clockVideo:true,clockAudio:false});
  const out=new BrowserWindow({show:false,width:1920,height:1080,useContentSize:true,frame:false,transparent:true,enableLargerThanScreen:true,
    webPreferences:{offscreen:true,backgroundThrottling:false}});
  out.webContents.setFrameRate(60);
  out.webContents.on('paint',(e,dirty,image)=>{
    const {width,height}=image.getSize();
    if(width!==1920||height!==1080)image=image.resize({width:1920,height:1080});
    const b=straighten(image.toBitmap());
    queue.push(b);if(queue.length>3)queue.shift();wake?.();
  });
  await out.loadURL(page);
  for(;;){
    if(!queue.length)await new Promise(r=>{wake=r;setTimeout(r,frame?12:50)});
    wake=null;
    if(queue.length)frame=queue.shift();
    if(!frame)continue;
    await sender.video({xres:1920,yres:1080,frameRateN:60000,frameRateD:1001,fourCC:grandiose.FOURCC_BGRA,
      pictureAspectRatio:16/9,frameFormatType:grandiose.FORMAT_TYPE_PROGRESSIVE,lineStrideBytes:1920*4,data:frame});
  }
}
// one time: bring saved custom graphics over from the old localhost address (intercepted in-app, nothing listens)
async function migrate(){
  const flag=path.join(app.getPath('userData'),'migrated');
  if(fs.existsSync(flag))return;
  const w=new BrowserWindow({show:false}),blank=()=>new Response('<!doctype html>',{headers:{'Content-Type':'text/html'}});
  protocol.handle('http',blank);
  try{
    await w.loadURL('http://localhost:8787/');
    const saved=await w.webContents.executeJavaScript('localStorage.saved||null');
    protocol.unhandle('http');
    if(saved){
      protocol.handle('mrpfx',blank);
      await w.loadURL('mrpfx://app/');
      await w.webContents.executeJavaScript(`localStorage.saved||(localStorage.saved=${JSON.stringify(saved)})`);
      protocol.unhandle('mrpfx');
    }
    fs.writeFileSync(flag,'1');
  }catch(e){console.log('Migration:',e.message)}
  for(const s of['http','mrpfx'])if(protocol.isProtocolHandled(s))protocol.unhandle(s);
  return w;
}
// ask Windows to schedule us ahead of background work
const boost=()=>{for(const p of app.getAppMetrics())try{require('os').setPriority(p.pid,-7)}catch{}};
app.whenReady().then(async()=>{
  setInterval(boost,5000);
  process.env.MRPFX_DATA=app.getPath('userData');
  process.env.CF_LIVE||=path.join(app.getPath('documents'),'CourtStats','live.json');
  const old=null;
  const serve=require('./server.js'),updates=require('./updater.js');
  // the "Check for updates" button; only pages inside the app can reach this
  protocol.handle('mrpfx',r=>{
    if(r.method==='POST'&&new URL(r.url).pathname==='/update'){updates.check(true);return new Response('{}')}
    return serve(r);
  });
  control=new BrowserWindow({width:1500,height:920,minWidth:1100,backgroundColor:'#000000',icon:path.join(__dirname,'brand','icon.png'),autoHideMenuBar:true});
  old?.destroy();
  // Companion control: only /api is reachable, on this PC unless Companion access is set to "yes"
  let lan=false;try{lan=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'config.json'))).companion==='yes'}catch{}
  require('http').createServer((q,r)=>{
    if(q.method!=='POST'||q.url!=='/api'||q.headers['x-mrpfx']!=='1'){r.writeHead(404);return r.end()}
    let body='';q.on('data',d=>{body+=d;if(body.length>2000)q.destroy()});
    q.on('end',async()=>{try{const x=await require('./server.js')(new Request('mrpfx://app/api',{method:'POST',body}));r.writeHead(x.status,{'Content-Type':'application/json'});r.end(await x.text())}catch{r.writeHead(500);r.end()}});
  }).on('error',e=>console.log('Companion port:',e.message)).listen(8790,lan?'0.0.0.0':'127.0.0.1');
  control.on('closed',()=>app.quit());
  control.webContents.once('did-finish-load',()=>[['MRPFX','mrpfx://app/overlay'],['MRPFX 2','mrpfx://app/overlay?ch=2']].forEach(([n,u])=>startNdi(n,u).catch(e=>dialog.showErrorBox('NDI output failed',e.message))));
  updates.attach(()=>control.isDestroyed()?null:control);
  control.loadURL('mrpfx://app/');
});
app.on('second-instance',()=>control?.focus());
