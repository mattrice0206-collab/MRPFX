// Checks GitHub Releases for a newer version. Nothing is downloaded or installed without a yes.
const {app,dialog}=require('electron'),fs=require('fs'),path=require('path');
const {autoUpdater}=require('electron-updater');
autoUpdater.autoDownload=false;
autoUpdater.autoInstallOnAppQuit=false;
autoUpdater.on('error',e=>console.log('Update:',e.message));

let win=()=>null,busy=false,ready='';
const skipFile=()=>path.join(app.getPath('userData'),'skipped-update.txt');
const skipped=()=>{try{return fs.readFileSync(skipFile(),'utf8')}catch{return''}};
const title=extra=>win()?.setTitle(`MRPFX ${app.getVersion()}${extra?' - '+extra:''}`);
const ask=(message,detail,buttons,type='info')=>{
  const o={type,title:'MRPFX update',message,detail,buttons,defaultId:0,cancelId:Math.min(1,buttons.length-1),noLink:true};
  return (win()?dialog.showMessageBox(win(),o):dialog.showMessageBox(o)).then(r=>r.response);
};
// GitHub release notes arrive as HTML
const plain=n=>String(Array.isArray(n)?n.map(x=>x.note).join('\n'):n||'')
  .replace(/<li>/gi,'- ').replace(/<\/(p|li|h\d|ul|ol)>|<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'')
  .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&')
  .replace(/\n{3,}/g,'\n\n').trim().slice(0,800);

async function offerRestart(){
  const r=await ask(`MRPFX ${ready} is downloaded.`,
    'Installing closes MRPFX and stops both NDI outputs. Do not do this while on air.\n\nIf you choose Later, press "Check for updates" when you are ready.',
    ['Restart and install','Later']);
  if(r===0)autoUpdater.quitAndInstall(false,true);
}

// manual = the button was pressed: also report "up to date" and errors, and ignore a skipped version
async function check(manual){
  if(busy)return;
  busy=true;
  try{
    if(!app.isPackaged){if(manual)await ask('Updates only work in the installed app.','',['OK']);return}
    if(ready){await offerRestart();return}
    const result=await autoUpdater.checkForUpdates();
    if(!result?.isUpdateAvailable){
      if(manual)await ask('MRPFX is up to date.',`You have version ${app.getVersion()}.`,['OK']);
      return;
    }
    const {version,releaseNotes}=result.updateInfo;
    if(!manual&&skipped()===version)return;
    const r=await ask(`MRPFX ${version} is available. Update now?`,
      `You have version ${app.getVersion()}.\n\n${plain(releaseNotes)}`,['Download update','Not now','Skip this version']);
    if(r===2)fs.writeFileSync(skipFile(),version);
    if(r!==0)return;
    const progress=p=>{win()?.setProgressBar(p.percent/100);title(`downloading update ${Math.round(p.percent)}%`)};
    autoUpdater.on('download-progress',progress);
    title('downloading update');
    try{await autoUpdater.downloadUpdate()}
    catch(e){await ask('The update could not be downloaded.',e.message,['OK'],'error');return}
    finally{autoUpdater.off('download-progress',progress);win()?.setProgressBar(-1);title()}
    ready=version;
    await offerRestart();
  }catch(e){
    console.log('Update check:',e.message);
    if(manual)await ask('Could not check for updates.','Check your internet connection and try again.\n\n'+e.message.split('\n')[0],['OK'],'error');
  }finally{busy=false}
}

module.exports={check,attach(getWindow){
  win=getWindow;
  win().on('page-title-updated',e=>e.preventDefault());
  title();
  setTimeout(()=>check(false),5000);
}};
