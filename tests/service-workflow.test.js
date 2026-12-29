const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {makeInitialState}=require('../model');
const transfer=require('../transfer');
function setup(){
 const nodes=new Map();
 const context=vm.createContext({crypto:{randomUUID},window:{screensTransfer:transfer},document:{getElementById:id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:''});return nodes.get(id);}},alert:msg=>{throw Error(msg);}});
 // Exercise the renderer's real state operations without requiring Electron or a DOM layout engine.
 const code=fs.readFileSync(require.resolve('../renderer'),'utf8').replace(/init\(\)\.catch\(error => .*?\);\s*$/,'');
 vm.runInContext(code,context);
 context.initial=makeInitialState();
 vm.runInContext("state={...initial,services:[],serviceName:'Sunday'};populateEditor=()=>{};update=()=>{};renderServices=()=>{};",context);
 return {run:code=>vm.runInContext(code,context),nodes};
}
test('removing an occurrence retains its song, selection and other occurrences',()=>{
 const {run}=setup();
 run("state.setlist.push(newServiceItem(state.songs[0]));state.activeItem=1;state.activeSlide=1;removeServiceItem('item-1');");
 assert.equal(run('state.setlist.length'),1);
 assert.equal(run('state.songs.length'),1);
 assert.equal(run('state.activeItem'),0);
 assert.equal(run('state.activeSlide'),1);
 run("removeServiceItem(state.setlist[0].id)");
 assert.equal(run('state.setlist.length'),0);
 assert.equal(run('state.activeItem'),-1);
 assert.equal(run('temporaryClear'),true);
 run('appendLibraryItem(state.songs[0],"master")');
 assert.equal(run('state.setlist.length'),1);
 assert.equal(run('state.activeItem'),0);
});
test('duplicate current and saved services use unique IDs/names and independent snapshots',()=>{
 const {run}=setup();
 run("state.setlist[0].slideNotes={'0:0':'A note'}; $('serviceName').value='Sunday';duplicateService();");
 assert.equal(run('state.serviceName'),'Sunday Copy');
 assert.equal(run('state.services.length'),1);
 run("duplicateService(state.services[0]);duplicateService(state.services[0]);state.setlist[0].slideNotes['0:0']='Changed';");
 assert.equal(run('state.services[1].name'),'Sunday Copy Copy');
 assert.equal(run('state.services[2].name'),'Sunday Copy Copy 2');
 assert.equal(run("state.services[0].setlist[0].slideNotes['0:0']"),'A note');
 assert.equal(run("new Set(state.services.map(s=>s.id)).size"),3);
 assert.equal(run('state.currentServiceId===state.services[0].id'),true);
});
