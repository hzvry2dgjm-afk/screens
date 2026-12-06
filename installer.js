const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFile,spawn} = require('node:child_process');
const {promisify} = require('node:util');
const {createHash} = require('node:crypto');
const run=promisify(execFile);
async function stage(release, appPath, progress=()=>{}) {
  if(process.platform!=='darwin'||path.dirname(appPath)!=='/Applications'||path.basename(appPath)!=='Screens.app') throw Error('Install Screens in /Applications first.');
  if(!/^sha256:[a-f0-9]{64}$/i.test(release.digest||'')) throw Error('Release has no verified SHA-256 digest. Use the manual installer.');
  const dir=fs.mkdtempSync(path.join('/Applications','.screens-update-'));
  const dmg=path.join(dir,'update.dmg'), mount=path.join(dir,'mount'), staged=path.join(dir,'Screens.app');
  let mounted=false;
  try {
    progress('Downloading update…',0);
    const timer=setInterval(()=>{let bytes=0;try{bytes=fs.statSync(dmg).size;}catch{}const fraction=release.size>0?Math.min(0.99,bytes/release.size):null;progress(fraction===null?'Downloading update…':`Downloading ${Math.floor(fraction*100)}%`,fraction);},500);
    try{await run('/usr/bin/curl',['--fail','--location','--proto','=https','--proto-redir','=https','--max-time','600','--output',dmg,release.url]);}finally{clearInterval(timer);}
    progress('Verifying installer…',null);
    const hash=createHash('sha256'); for await(const chunk of fs.createReadStream(dmg))hash.update(chunk);
    if('sha256:'+hash.digest('hex')!==release.digest.toLowerCase())throw Error('Installer checksum mismatch.');
    fs.mkdirSync(mount);
    await run('/usr/bin/hdiutil',['attach',dmg,'-readonly','-nobrowse','-mountpoint',mount]); mounted=true;
    progress('Preparing installation…',null);
    await run('/usr/bin/ditto',[path.join(mount,'Screens.app'),staged]);
    await run('/usr/bin/codesign',['--verify','--deep','--strict',staged]);
    const info=path.join(staged,'Contents','Info.plist');
    const get=async key=>(await run('/usr/libexec/PlistBuddy',['-c','Print :'+key,info])).stdout.trim();
    if(await get('CFBundleIdentifier')!=='org.worship.simplepresenter'||await get('CFBundleShortVersionString')!==release.version)throw Error('Unexpected installer identity or version.');
    await run('/usr/bin/hdiutil',['detach',mount]); mounted=false;
    return {dir,staged,appPath};
  } catch(e) {if(mounted){try{await run('/usr/bin/hdiutil',['detach',mount]);mounted=false;}catch{}} if(!mounted)fs.rmSync(dir,{recursive:true,force:true});throw e;}
}
function launch(staged) {
  // Wait for the current app to exit; keep the old bundle for manual rollback.
  const script='set -x; pid="$1"; dir="$2"; src="$3"; dst="$4"; i=0; while kill -0 "$pid" 2>/dev/null; do sleep 1; i=$((i+1)); [ "$i" -lt 60 ] || exit 1; done; old="$dir/Previous Screens.app"; mv "$dst" "$old" || exit 1; if ! mv "$src" "$dst"; then mv "$old" "$dst"; exit 1; fi; if ! /usr/bin/open "$dst"; then mv "$dst" "$dir/Failed Screens.app"; mv "$old" "$dst"; /usr/bin/open "$dst"; fi';
  const log=fs.openSync(path.join(staged.dir,'install.log'),'a');
  const child=spawn('/bin/sh',['-c',script,'screens-install',String(process.pid),staged.dir,staged.staged,staged.appPath],{detached:true,stdio:['ignore',log,log]});fs.closeSync(log);
  return new Promise((resolve,reject)=>{child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});
}
module.exports={stage,launch};
