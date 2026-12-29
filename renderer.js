let state;
let displayList = [];
let displayConfig = { assignments: {}, restore: true, operatorFullscreen: true, clock: { enabled:true, position:"right", size:3, format:"12", seconds:false } };
let creatingSong = false;
let editorIndex = 0;
let history = [], redoHistory = [], lastSnapshot = '', historyPaused = false;
const clone = value => JSON.parse(JSON.stringify(value));
function checkpoint() {
  if (historyPaused || !state) return;
  const snapshot = JSON.stringify(state);
  if (lastSnapshot && snapshot !== lastSnapshot) { history.push(lastSnapshot); if (history.length > 100) history.shift(); redoHistory = []; }
  lastSnapshot = snapshot;
}
function restoreHistory(stack, counterpart) {
  if (!stack.length) return;
  counterpart.push(JSON.stringify(state)); historyPaused = true;
  state = JSON.parse(stack.pop()); lastSnapshot = JSON.stringify(state);
  populateEditor(); update(false); historyPaused = false;
  if ($('slideEditorDialog').open) renderSlideEditor();
  if ($('libraryDialog').open) renderLibrary('song');
  if ($('servicesDialog').open) { $('serviceName').value=state.serviceName; renderServices(); }
  persistState();
}
function moveArray(arr, from, to) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= arr.length || to >= arr.length || from === to) return false;
  const [item] = arr.splice(from, 1); arr.splice(to, 0, item); return true;
}
const $ = id => document.getElementById(id);
const parseSections = (input, count = 2) => {
  const sections = [];
  let current = { name: 'Verse 1', lines: [] };
  const flush = () => { if (current.lines.length) sections.push(current); };
  for (const raw of input.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const match = line.match(/^\[([^\]]+)\]$/) || line.match(/^((?:verse|chorus|bridge|tag|intro|outro|pre[ -]?chorus|refrain|ending|instrumental)(?:\s*\d+|\s*[a-z])?)\s*:?$/i);
    if (match) { flush(); current = { name: match[1].trim(), lines: [] }; }
    else current.lines.push(line);
  }
  flush();
  return sections.map((s, i) => ({ id: `section-${i}`, name: s.name, slides: window.textPagination.paginateText(s.lines, count, 42) }));
};
const arrangementFields=['sequence','slideOverrides','slideGroupLinks','slideNotes','customSlides','hiddenSlides','deletedSlides','slideOrder'];
const isMusic=s=>s&&!['custom','scripture'].includes(s.type);
function arrangementSnapshot(item){return Object.fromEntries(arrangementFields.filter(k=>item[k]!==undefined).map(k=>[k,clone(item[k])]));}
function ensureArrangements(song){
  if(!isMusic(song))return;
  if(!song.masterArrangement)song.masterArrangement={name:'Master Arrangement',sequence:song.sections.map(g=>g.id)};
  song.arrangements||=[];
}
function getArrangement(song,id){ensureArrangements(song);return id==='master'?song.masterArrangement:song.arrangements.find(a=>a.id===id);}
function applyArrangement(item,arr,id){
  for(const k of arrangementFields)delete item[k];
  Object.assign(item,arrangementSnapshot(arr));item.sequence||=[];item.arrangementId=id;
}
function newServiceItem(song,id='master'){
  const item={id:crypto.randomUUID(),songId:song.id,sequence:song.sections.map(g=>g.id)};
  if(isMusic(song)){const arr=getArrangement(song,id)||getArrangement(song,'master');applyArrangement(item,arr,id);}
  return item;
}
function arrangementName(song,item){if(!isMusic(song))return '';return item.arrangementId?getArrangement(song,item.arrangementId)?.name||'Service version':'Service version';}
function renderArrangementMenu(){
  const song=activeSong(),item=state.setlist[state.activeItem], panel=$('arrangementControls');
  panel.hidden=!isMusic(song)||!item;if(panel.hidden)return;
  ensureArrangements(song);
  const select=$('arrangementSelect');
  select.replaceChildren(...[{id:'',name:'Current service version'},{id:'master',name:'Master Arrangement'},...song.arrangements].map(a=>{const o=document.createElement('option');o.value=a.id;o.textContent=a.name;return o;}));
  select.value=getArrangement(song,item.arrangementId)?item.arrangementId:'';
  $('arrangementStatus').textContent='Editing '+arrangementName(song,item)+' in this service. Save explicitly to update the library.';
}
function switchArrangement(id){
  const song=activeSong(),item=state.setlist[state.activeItem];if(!isMusic(song)||!item)return;
  const arr=getArrangement(song,id);if(!arr){renderArrangementMenu();return;}
  if(!confirm('Load '+arr.name+' into this service item? Current service edits will be replaced. Save as a new arrangement first to keep them.')){renderArrangementMenu();return;}
  applyArrangement(item,arr,id);state.activeSlide=0;update();
}
function saveArrangement(mode){
  const song=activeSong(),item=state.setlist[state.activeItem];if(!isMusic(song)||!item)return;
  ensureArrangements(song);
  let id=item.arrangementId,existing=getArrangement(song,id);
  if(mode==='master'){
    if(!confirm('Replace the master arrangement with this service version? Existing service items remain unchanged.'))return;
    song.masterArrangement={name:'Master Arrangement',...arrangementSnapshot(item)};id='master';
  }else if(mode==='save'&&existing){
    if(id==='master'){saveArrangement('master');return;}
    Object.assign(existing,arrangementSnapshot(item));for(const k of arrangementFields)if(!(k in item))delete existing[k];
  }else{
    const name=prompt(mode==='duplicate'?'Name for the master copy':'Name for the new arrangement',mode==='duplicate'?'Master Copy':'Sunday Arrangement')?.trim();if(!name)return;
    if(song.arrangements.some(a=>a.name.toLowerCase()===name.toLowerCase())||name.toLowerCase()==='master arrangement'){alert('An arrangement with that name already exists.');return;}
    id=crypto.randomUUID();const source=mode==='duplicate'?song.masterArrangement:item;
    song.arrangements.push({id,name,...arrangementSnapshot(source)});
    if(mode==='duplicate')applyArrangement(item,song.arrangements.at(-1),id);
  }
  item.arrangementId=id;update();
}
function manageArrangement(action){
  const song=activeSong(),item=state.setlist[state.activeItem];if(!isMusic(song)||!item)return;
  const a=getArrangement(song,item.arrangementId);if(!a||item.arrangementId==='master'){alert('Select a custom arrangement first.');return;}
  if(action==='rename'){const name=prompt('Arrangement name',a.name)?.trim();if(!name)return;if(name.toLowerCase()==='master arrangement'||song.arrangements.some(x=>x!==a&&x.name.toLowerCase()===name.toLowerCase())){alert('That name is already used.');return;}a.name=name;}
  else if(action==='delete'){if(!confirm('Delete this saved arrangement? Existing service versions will remain.'))return;song.arrangements=song.arrangements.filter(x=>x.id!==a.id);for(const i of state.setlist)if(i.songId===song.id&&i.arrangementId===a.id)delete i.arrangementId;}
  else if(action==='promote'){if(!confirm('Make this saved arrangement the master?'))return;song.masterArrangement={name:'Master Arrangement',...arrangementSnapshot(a)};}
  update();
}
let medleyDraft=[];
let medleySources=[];
const medleyColors=['#60a5fa','#c084fc','#34d399','#fbbf24','#f472b6','#a3e635'];
function openMedley(){medleyDraft=[];medleySources=[];$('medleyTitle').value='';$('medleySearch').value='';renderMedley();$('medleyDialog').showModal();}
function renderMedley(){
  const term=$('medleySearch').value.trim().toLowerCase();
  $('medleySongList').replaceChildren(...state.songs.filter(s=>isMusic(s)&&s.type!=='medley'&&s.title.toLowerCase().includes(term)).map(song=>{
    const b=document.createElement('button');b.className='secondary';b.textContent=(medleySources.includes(song.id)?'✓ ':'＋ ')+song.title;
    b.onclick=()=>{if(!medleySources.includes(song.id))medleySources.push(song.id);renderMedley();};return b;
  }));
  const palette=$('medleyPalette');palette.replaceChildren();
  for(const [n,id] of medleySources.entries()){
    const song=state.songs.find(s=>s.id===id);if(!song)continue;
    const heading=document.createElement('h3');heading.textContent=song.title;heading.style.color=medleyColors[n%medleyColors.length];palette.append(heading);
    const chips=document.createElement('div');chips.className='chips';
    for(const g of song.sections){
      const button=document.createElement('button');button.className='chip';button.textContent='＋ '+g.name;button.draggable=true;
      const data={songId:id,groupId:g.id};button.onclick=()=>{medleyDraft.push(data);renderMedley();};
      button.ondragstart=e=>{e.dataTransfer.setData('application/x-screens-medley-group',JSON.stringify(data));e.dataTransfer.effectAllowed='copy';};chips.append(button);
    }palette.append(chips);
  }
  const list=$('medleySequence');list.replaceChildren();
  function drop(e,to){e.preventDefault();e.stopPropagation();
    const group=e.dataTransfer.getData('application/x-screens-medley-group'),from=e.dataTransfer.getData('application/x-screens-medley-index');
    if(group){try{const data=JSON.parse(group);if(medleySources.includes(data.songId)&&state.songs.find(s=>s.id===data.songId)?.sections.some(g=>g.id===data.groupId))medleyDraft.splice(to,0,data);}catch{}}
    else if(from!==''&&Number.isInteger(Number(from))&&Number(from)>=0&&Number(from)<medleyDraft.length){const i=Number(from);const [x]=medleyDraft.splice(i,1);medleyDraft.splice(to>i?to-1:to,0,x);}
    renderMedley();
  }
  const allow=e=>{if(e.dataTransfer.types.some(t=>t==='application/x-screens-medley-group'||t==='application/x-screens-medley-index'))e.preventDefault();};
  list.ondragover=allow;list.ondrop=e=>drop(e,medleyDraft.length);
  for(const [i,entry] of medleyDraft.entries()){
    const song=state.songs.find(s=>s.id===entry.songId),group=song?.sections.find(g=>g.id===entry.groupId);if(!group)continue;
    const row=document.createElement('div');row.className='sequence-item';row.draggable=true;row.style.borderLeft='4px solid '+medleyColors[medleySources.indexOf(song.id)%medleyColors.length];row.append(document.createTextNode(group.name+' · '+song.title));
    const remove=document.createElement('button');remove.textContent='×';remove.title='Remove group';remove.onclick=()=>{medleyDraft.splice(i,1);renderMedley();};row.append(remove);
    row.ondragstart=e=>e.dataTransfer.setData('application/x-screens-medley-index',String(i));row.ondragover=allow;row.ondrop=e=>{const rect=row.getBoundingClientRect();drop(e,i+(e.clientY>rect.top+rect.height/2?1:0));};list.append(row);
  }
  $('saveMedley').disabled=!medleyDraft.length;
}
function saveMedley(){
  const title=$('medleyTitle').value.trim();if(!title||!medleyDraft.length){alert('Enter a name and add groups.');return;}
  if(new Set(medleyDraft.map(x=>x.songId)).size<2){alert('Choose groups from at least two songs.');return;}
  const sections=[],sequence=[],map=new Map();
  for(const entry of medleyDraft){
    const song=state.songs.find(s=>s.id===entry.songId),g=song?.sections.find(x=>x.id===entry.groupId);if(!g)continue;
    const key=JSON.stringify([song.id,g.id]);if(!map.has(key)){
      const id=crypto.randomUUID();map.set(key,id);sections.push({id,name:g.name+' · '+song.title,sourceTitle:song.title,originalSlides:g.slides.map((s,i)=>({lines:clone(resolveGroup(song,g.id,i)?.slide.lines||s.lines)})),slides:g.slides.map((s,i)=>({lines:clone(resolveGroup(song,g.id,i)?.slide.lines||s.lines)}))});
    }sequence.push(map.get(key));
  }
  const song={id:crypto.randomUUID(),type:'medley',title,sections,layoutVersion:2,masterArrangement:{name:'Master Arrangement',sequence},arrangements:[]};syncSongSource(song);
  state.songs.push(song);state.setlist.push(newServiceItem(song));state.activeItem=state.setlist.length-1;state.activeSlide=0;populateEditor();$('medleyDialog').close();update();
}
const activeSong = () => state.songs.find(s => s.id === state.setlist[state.activeItem]?.songId);
// Keep legacy position-keyed edits attached to their original slides when an arrangement changes.
function remapKeys(item, mapKey) {
  for (const field of ['slideOverrides','slideNotes','slideGroupLinks']) if (item[field]) {
    item[field] = Object.fromEntries(Object.entries(item[field]).map(([k,v])=>[mapKey(k),v]).filter(([k])=>k!==null));
  }
  for (const field of ['hiddenSlides','deletedSlides','slideOrder']) if (item[field]) item[field]=item[field].map(mapKey).filter(k=>k!==null);
  if (item.customSlides) {
    const removed=new Set();
    item.customSlides=item.customSlides.filter(s=>{const k=mapKey(s.after);if(k===null){removed.add('custom:'+s.id);return false;}s.after=k;return true;});
    let changed=true;while(changed){changed=false;item.customSlides=item.customSlides.filter(s=>{if(!removed.has(s.after))return true;removed.add('custom:'+s.id);changed=true;return false;});}
    for(const field of ['slideOverrides','slideNotes','slideGroupLinks']) if(item[field]) for(const k of removed)delete item[field][k];
    for(const field of ['hiddenSlides','deletedSlides','slideOrder']) if(item[field])item[field]=item[field].filter(k=>!removed.has(k));
  }
}
function changeSequence(item, indexes, song) {
  const old=item.sequence.slice();
  remapKeys(item,k=>{const m=k.match(/^(\d+):(\d+)$/);if(!m)return k;const next=indexes.indexOf(Number(m[1]));return next<0?null:next+':'+m[2];});
  item.sequence=indexes.map(i=>typeof i==='number'?old[i]:i.id);
}
function resolveGroup(song, sectionId, index) {
  const seen=new Set();
  while(true){
    const key=sectionId+':'+index, group=song?.sections.find(g=>g.id===sectionId), slide=group?.slides[index];
    if(!slide||seen.has(key))return null;
    seen.add(key);
    if(!slide.groupLink)return {group,slide,index};
    ({sectionId,index}=slide.groupLink);
  }
}
function groupTarget(song, sectionId,index) {return resolveGroup(song,sectionId,index);}
function syncSongSource(song){if(song.type!=='scripture'&&song.type!=='custom')song.source=song.sections.map(g=>'['+g.name+']\n'+g.slides.map((s,i)=>(resolveGroup(song,g.id,i)?.slide.lines||s.lines).join('\n')).join('\n')).join('\n\n');}
const allSlides = () => {
  const song = activeSong(), item = state.setlist[state.activeItem];
  const output = [];
  const appendExtras = key => {
    for (const extra of item?.customSlides || []) if (extra.after === key) {
      const slideKey = `custom:${extra.id}`;
      const link=item.slideGroupLinks?.[slideKey], target=link&&resolveGroup(song,link.sectionId,link.index);
      output.push({ section: target?.group.name||extra.section, sectionId:target?.group.id, groupIndex:target?.index, lines:item.slideOverrides?.[slideKey]||target?.slide.lines||extra.lines, slideKey, individualLink:!!target });
      appendExtras(slideKey);
    }
  };
  (item?.sequence || []).forEach((id, sectionIndex) => {
    const section = song?.sections.find(s => s.id === id);
    section?.slides.forEach((slide, slideIndex) => {
      const slideKey = `${sectionIndex}:${slideIndex}`;
      const link=item.slideGroupLinks?.[slideKey];
      const target=(link&&resolveGroup(song,link.sectionId,link.index))||resolveGroup(song,id,slideIndex)||{group:section,slide,index:slideIndex};
      output.push({ ...target.slide, section:target.group.name, sectionId:target.group.id, groupIndex:target.index, sourceSectionId:id, sourceIndex:slideIndex, slideKey, individualLink:!!link, sharedLink:!!slide.groupLink, lines:item.slideOverrides?.[slideKey]||target.slide.lines });
      appendExtras(slideKey);
    });
  });
  const ordered = item?.slideOrder || [];
  if (ordered.length) {
    const originalIndex = new Map(output.map((slide, index) => [slide.slideKey, index]));
    output.sort((a, b) => {
    const ai = ordered.indexOf(a.slideKey), bi = ordered.indexOf(b.slideKey);
    return (ai < 0 ? ordered.length + originalIndex.get(a.slideKey) : ai) - (bi < 0 ? ordered.length + originalIndex.get(b.slideKey) : bi);
    });
  }
  return output.filter(slide => !item?.deletedSlides?.includes(slide.slideKey));
};
const slides = () => allSlides().filter(slide => !state.setlist[state.activeItem]?.hiddenSlides?.includes(slide.slideKey));
const currentPresentation = () => {
  const all = slides();
  state.activeSlide = Math.max(0, Math.min(state.activeSlide, Math.max(0, all.length - 1)));
  return { title: activeSong()?.title || 'No song', current: all[state.activeSlide] || null, next: all[state.activeSlide + 1] || null, nextSection: all[state.activeSlide + 1]?.section || null, blackout: state.blackout };
};
let saveTimer, savePending = false, saveFailed = false;
let saveQueue = Promise.resolve();
function persistState() {
 const snapshot=clone(state); savePending=true;
 saveQueue=saveQueue.then(async()=>{await window.presenter.save(snapshot);saveFailed=false;}).catch(()=>{saveFailed=true;});
 const pending=saveQueue; pending.then(()=>{if(pending===saveQueue){savePending=false;$('saveStatus').textContent=saveFailed?'Save failed':'Saved locally';}}); return pending;
}
function markRecent(){const song=activeSong();if(!song||song.type==='custom'||song.type==='scripture')return;state.recentSongs=[song.id,...(state.recentSongs||[]).filter(id=>id!==song.id)].slice(0,20);}
function confirmUnsavedService(){const saved=state.services.find(s=>s.id===state.currentServiceId);const ids=new Set(state.setlist.map(i=>i.songId));const changed=saved?JSON.stringify(saved.setlist)!==JSON.stringify(state.setlist)||JSON.stringify(saved.songs||[])!==JSON.stringify(state.songs.filter(s=>ids.has(s.id))):state.setlist.length>0;return !changed||confirm('Changes are not saved to the Service Library. The current workspace is saved automatically. Continue?');}
function tickOperatorStageClock() {
  const el=$('operatorStageClock'), clock=displayConfig.clock;
  el.hidden=!clock?.enabled;
  const preview=$('nextPreview');
  preview.classList.toggle('with-stage-clock',!el.hidden);
  if(el.hidden)return;
  const size=Math.max(1.5,Math.min(6,Number(clock.size)||3));
  el.style.textAlign=['left','center','right'].includes(clock.position)?clock.position:'right';
  el.style.fontSize='clamp(10px, '+size+'cqw, 36px)';
  el.textContent=new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',...(clock.seconds?{second:'2-digit'}:{}),hour12:clock.format!=='24'});
}
let temporaryClear=false;
function update(persist = true) {
  if (persist) { markRecent(); checkpoint(); }
  const p = currentPresentation();
  tickOperatorStageClock();
  const nextItem=state.setlist.slice(state.activeItem+1).find(i=>i.type!=='divider'&&state.songs.some(s=>s.id===i.songId));
  const nextSong=state.songs.find(s=>s.id===nextItem?.songId);
  $('nextSongCue').hidden=!!p.next||!nextSong;
  $('nextSongCue').textContent=nextSong?'Up next: '+nextSong.title:'';
  $('activeTitle').textContent = p.title;
  $('slidePosition').textContent = p.current ? `${p.current.section} · Slide ${state.activeSlide + 1} of ${slides().length}` : 'No slides';
  window.lyricFit.render($('currentPreview'), p.blackout ? ['BLACKOUT'] : temporaryClear ? ['CLEAR'] : (p.current?.lines || ['No slide']), { caps: state.allCaps });
  window.lyricFit.render($('nextPreview'), p.blackout ? ['BLACKOUT'] : (p.next?.lines || ['End of song']), { caps: state.allCaps });
  $('capsButton').classList.toggle('selected', Boolean(state.allCaps));
  $('capsButton').setAttribute('aria-pressed', String(Boolean(state.allCaps)));
  $('flowTitle').textContent = p.title;
  $('blackoutButton').classList.toggle('active', state.blackout);
  $('blackoutButton').textContent = state.blackout ? '● Restore screens (B)' : '● Blackout (B)';
  $('currentServiceLabel').textContent = state.serviceName;
  $('setlist').replaceChildren(...state.setlist.map((item, i) => {
    if (item.type === 'divider') {
      const wrapper = document.createElement('div'); wrapper.className = 'service-divider';
      const label = document.createElement('span'); label.textContent = item.title || 'Section';
      const edit = document.createElement('button'); edit.textContent = '✎'; edit.title = 'Rename divider';
      edit.onclick = () => { const title = prompt('Divider title', item.title); if (title?.trim()) { item.title = title.trim(); update(); } };
      const remove = document.createElement('button'); remove.textContent = '×'; remove.title = 'Remove divider';
      remove.onclick = () => removeServiceItem(item.id);
      wrapper.append(label, edit, remove); attachServiceDrag(wrapper, i); return wrapper;
    }
    const button = document.createElement('button');
    button.className = `setlist-item ${i === state.activeItem ? 'active' : ''}`;
    const title = document.createElement('strong'), subtitle = document.createElement('span');
    title.textContent = state.songs.find(s => s.id === item.songId)?.title || 'Missing song';
    const itemSong = state.songs.find(s => s.id === item.songId);
    subtitle.textContent = `${i + 1} · ${itemSong?.type === 'custom' ? 'Announcement / Slide' : itemSong?.type === 'scripture' ? 'Scripture' : 'Song'}`;
    button.append(title, subtitle);
    button.onclick = () => { temporaryClear=false; state.activeItem = i; state.activeSlide = 0; populateEditor(); update(); };
    const row = document.createElement('div'); row.className = 'service-item-row';
    const remove = document.createElement('button'); remove.className = 'remove-service-item';
    remove.textContent = '×'; remove.title = 'Remove from service (keeps library item)';
    remove.setAttribute('aria-label', 'Remove '+title.textContent+' from service');
    remove.onclick = () => removeServiceItem(item.id);
    row.append(button, remove); attachServiceDrag(row, i);
    return row;
  }));
  $('slideGrid').replaceChildren(...allSlides().map((slide, i) => {
    const item = state.setlist[state.activeItem];
    const hidden = Boolean(item?.hiddenSlides?.includes(slide.slideKey));
    const activeIndex = slides().findIndex(s => s.slideKey === slide.slideKey);
    const card = document.createElement('div');
    card.className = `slide-card ${groupClass(slide.section)} ${activeIndex === state.activeSlide && !hidden ? 'active' : ''} ${hidden ? 'hidden-slide' : ''}`;
    const preview = document.createElement('div'), meta = document.createElement('div');
    preview.className = 'mini-screen';
    window.lyricFit.render(preview, slide.lines, { caps: state.allCaps });
    meta.className = 'meta';
    const name = document.createElement('span'), number = document.createElement('span');
    name.textContent = slide.section; number.textContent = `${i + 1}`;
    const hide = document.createElement('button');
    hide.className = 'hide-slide'; hide.textContent = hidden ? '◉' : '◌';
    hide.title = hidden ? 'Show this slide' : 'Hide this slide from presentation';
    hide.setAttribute('aria-label', hide.title);
    hide.onclick = event => { event.stopPropagation(); item.hiddenSlides ||= []; if (hidden) item.hiddenSlides = item.hiddenSlides.filter(key => key !== slide.slideKey); else item.hiddenSlides.push(slide.slideKey); state.activeSlide = 0; update(); };
    meta.append(name, number, hide); card.append(preview, meta);
    card.onclick = () => { if (hidden) return; temporaryClear=false; state.activeSlide = activeIndex; update(); };
    return card;
  }));
  document.querySelectorAll('.mini-screen').forEach(el => window.lyricFit.fit(el));
  renderArrangement();
  window.presenter.sendPresentation({ ...p, current:temporaryClear?null:p.current, next:temporaryClear?null:p.next, allCaps: Boolean(state.allCaps), fonts: state.fonts || {}, stageClock: displayConfig.clock });
  if (persist) {
    $('saveStatus').textContent = 'Saving…';
    clearTimeout(saveTimer);
    persistState();
  }
}
function populateEditor() {
  const song = activeSong();
  $('songTitle').value = song?.title || '';
  $('lyricsInput').value = song?.source || '';
}
function renderArrangement() {
  const song = activeSong(), item = state.setlist[state.activeItem];
  renderArrangementMenu();
  $('editSongButton').disabled = !song;
  $('editSlidesButton').disabled = !song;
  $('editSongButton').textContent = song?.type === 'scripture' ? '✎ Edit scripture' : '✎ Edit current song';
  $('sectionPalette').replaceChildren(...(song?.sections || []).map(section => {
    const button = document.createElement('button'); button.className = `chip ${groupClass(section.name)}`; button.textContent = `＋ ${section.name}`;
    button.draggable=true;button.title='Click to append or drag into arrangement';
    button.ondragstart=e=>{e.dataTransfer.setData('application/x-screens-group',section.id);e.dataTransfer.effectAllowed='copy';};
    button.onclick = () => { item.sequence.push(section.id); update(); }; return button;
  }));
  $('sequence').replaceChildren(...(item?.sequence || []).map((id, i) => {
    const el = document.createElement('div'); el.className = `sequence-item ${groupClass(song?.sections.find(s => s.id === id)?.name)}`; el.draggable = true;
    el.append(document.createTextNode(song?.sections.find(s => s.id === id)?.name || id));
    const remove = document.createElement('button'); remove.textContent = '×'; remove.title = 'Remove occurrence';
    remove.onclick = () => { changeSequence(item,item.sequence.map((_,j)=>j).filter(j=>j!==i),song); update(); }; el.append(remove);
    el.onclick = event => { if (event.target === remove) return; const first = item.sequence.slice(0, i).reduce((sum, sectionId) => sum + (song?.sections.find(s => s.id === sectionId)?.slides.length || 0), 0); state.activeSlide = first; update(); };
    el.ondragstart = event => { event.dataTransfer.setData('application/x-screens-arrangement', String(i)); el.classList.add('dragging'); };
    el.ondragend = () => el.classList.remove('dragging');
    el.ondragover = event => { if(event.dataTransfer.types.some(t=>['application/x-screens-group','application/x-screens-arrangement'].includes(t))){event.preventDefault();el.classList.add('over');} };
    el.ondragleave = () => el.classList.remove('over');
    el.ondrop = event => {event.preventDefault();event.stopPropagation();const rect=el.getBoundingClientRect();dropArrangement(event,i+(event.clientY>rect.top+rect.height/2?1:0));};
    return el;
  }));
  function dropArrangement(event,to){
    if(!item||!song)return;
    const ids=item.sequence.map((_,i)=>i), group=event.dataTransfer.getData('application/x-screens-group'), raw=event.dataTransfer.getData('application/x-screens-arrangement');
    if(group&&song.sections.some(g=>g.id===group))ids.splice(to,0,{id:group});
    else if(raw!==''&&Number.isInteger(Number(raw))&&Number(raw)>=0&&Number(raw)<ids.length){const from=Number(raw);ids.splice(from,1);ids.splice(to>from?to-1:to,0,from);}
    else return;
    changeSequence(item,ids,song);update();
  }
  $('sequence').ondragover=e=>{if(e.dataTransfer.types.some(t=>['application/x-screens-group','application/x-screens-arrangement'].includes(t)))e.preventDefault();};
  $('sequence').ondrop=e=>{e.preventDefault();dropArrangement(e,item?.sequence.length||0);};
}
function groupClass(name = '') {
  if (/^verse/i.test(name)) return 'group-verse';
  if (/chorus|refrain/i.test(name)) return 'group-chorus';
  if (/bridge/i.test(name)) return 'group-bridge';
  return 'group-other';
}
function removeServiceItem(id) {
  const index = state.setlist.findIndex(item => item.id === id);
  if (index < 0) return;
  const selected = state.setlist[state.activeItem]?.id;
  state.setlist.splice(index, 1);
  if (selected === id) {
    const next = state.setlist.findIndex((item, i) => i >= index && item.type !== 'divider');
    const previous = state.setlist.findLastIndex((item, i) => i < index && item.type !== 'divider');
    state.activeItem = next >= 0 ? next : previous;
    state.activeSlide = 0;
    temporaryClear = true;
  } else {
    state.activeItem = state.setlist.findIndex(item => item.id === selected);
  }
  populateEditor(); update();
}
function appendLibraryItem(song, arrangementId) {
  const wasEmpty = !activeSong();
  state.setlist.push(newServiceItem(song, arrangementId));
  if (wasEmpty) {
    state.activeItem = state.setlist.length - 1; state.activeSlide = 0;
    temporaryClear = true; populateEditor();
  }
  update();
}
function attachServiceDrag(element, index) {
  element.draggable = true;
  element.title = `${element.title ? `${element.title} · ` : ''}Drag to reorder service`;
  element.ondragstart = event => { event.dataTransfer.setData('application/x-service-index', String(index)); element.classList.add('dragging'); };
  element.ondragend = () => element.classList.remove('dragging');
  element.ondragover = event => { if (event.dataTransfer.types.includes('application/x-service-index')) { event.preventDefault(); element.classList.add('drop-target'); } };
  element.ondragleave = () => element.classList.remove('drop-target');
  element.ondrop = event => {
    event.preventDefault(); element.classList.remove('drop-target');
    const raw = event.dataTransfer.getData('application/x-service-index');
    if (raw === '') return;
    const from = Number(raw);
    const selectedId = state.setlist[state.activeItem]?.id;
    if (moveArray(state.setlist, from, index)) { state.activeItem = state.setlist.findIndex(item => item.id === selectedId); update(); }
  };
}
function confirmLibraryDeletion(song) {
  const uses = state.setlist.filter(item => item.songId === song.id).length;
  const savedUses = (state.services || []).reduce((total, service) => total + service.setlist.filter(item => item.songId === song.id).length, 0);
  if (!confirm(`Delete “${song.title}” from its library? It is used ${uses} time(s) in the current service and ${savedUses} time(s) in saved services.`)) return;
  if (!confirm(`SECOND CONFIRMATION: Permanently remove “${song.title}” and all its service occurrences?`)) return;
  state.songs = state.songs.filter(entry => entry.id !== song.id);
  const selectedId = state.setlist[state.activeItem]?.id;
  state.setlist = state.setlist.filter(item => item.songId !== song.id);
  for (const service of state.services || []) { service.setlist = service.setlist.filter(item => item.songId !== song.id); service.songs = (service.songs || []).filter(entry => entry.id !== song.id); }
  state.activeItem = Math.max(0, state.setlist.findIndex(item => item.id === selectedId));
  if (state.setlist[state.activeItem]?.type === 'divider') state.activeItem = state.setlist.findIndex(item => item.songId);
  state.activeSlide = 0; update(); renderLibrary('song'); renderLibrary('slides');
}
function renderSlideEditor() {
  const list = allSlides();
  editorIndex = Math.max(0, Math.min(editorIndex, list.length - 1));
  const selected = list[editorIndex];
  $('slideEditorTitle').textContent = `Edit Slides · ${activeSong()?.title || 'Service item'}`;
  $('editorSlideLabel').textContent = selected ? `${selected.section.toUpperCase()} · SLIDE ${editorIndex + 1} OF ${list.length}` : 'NO SLIDES';
  $('editorText').value = selected?.lines.join('\n') || '';
  $('editorUnique').checked = Boolean(selected && (selected.sectionId == null || selected.individualLink || state.setlist[state.activeItem]?.slideOverrides?.[selected.slideKey]));
  $('editorUnique').disabled = !selected || selected.sectionId == null;
  
  const song=activeSong(), item=state.setlist[state.activeItem], isSong=!!song&&!['custom','scripture'].includes(song.type);
  $('editorGroupControls').hidden=!isSong;
  const groupSelect=$('editorGroup'), targetSelect=$('editorGroupSlide');
  groupSelect.replaceChildren(...(song?.sections||[]).map(g=>{const o=document.createElement('option');o.value=g.id;o.textContent=g.name;return o;}));
  groupSelect.value=selected?.sectionId||song?.sections[0]?.id||'';
  function refreshTargets(){const g=song?.sections.find(x=>x.id===groupSelect.value);targetSelect.replaceChildren(...(g?.slides||[]).map((s,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=(i+1)+' · '+(resolveGroup(song,g.id,i)?.slide.lines||s.lines).join(' / ').slice(0,80);return o;}));}
  groupSelect.onchange=refreshTargets;refreshTargets();targetSelect.value=String(selected?.groupIndex||0);
  if(!targetSelect.value)targetSelect.value='0';
  $('editorLinkStatus').textContent=!selected?'No slide':selected.individualLink?'Individual group link':item?.slideOverrides?.[selected.slideKey]?'Individual text':selected.sharedLink?'Shared group link':selected.sectionId?'Linked to group':'Individual slide';
  for(const id of ['editorLinkGroup','editorNewGroup','editorRenameGroup','editorRestoreGroup'])$(id).disabled=!selected;

  $('editorNotes').value = selected ? state.setlist[state.activeItem]?.slideNotes?.[selected.slideKey] || '' : '';
  $('editorPrevious').disabled = editorIndex === 0;
  $('editorNext').disabled = editorIndex >= list.length - 1;
  window.lyricFit.render($('editorPreview'), selected?.lines || ['No slide'], { caps: state.allCaps });
  $('editorSlideList').replaceChildren(...list.map((slide, index) => {
    const button = document.createElement('button');
    button.className = `editor-slide-item ${groupClass(slide.section)} ${index === editorIndex ? 'selected' : ''}`;
    const heading = document.createElement('strong'); heading.textContent = `${index + 1} · ${slide.section}${slide.individualLink||state.setlist[state.activeItem]?.slideOverrides?.[slide.slideKey]?' · Individual':slide.sharedLink?' · Linked':''}`;
    const excerpt = document.createElement('span'); excerpt.textContent = slide.lines.join(' / ');
    button.append(heading, excerpt);
    button.onclick = () => { editorIndex = index; renderSlideEditor(); };
    button.draggable = true;
    button.ondragstart = event => event.dataTransfer.setData('application/x-slide-index', String(index));
    button.ondragover = event => { event.preventDefault(); button.classList.add('drop-target'); };
    button.ondragleave = () => button.classList.remove('drop-target');
    button.ondrop = event => {
      event.preventDefault(); button.classList.remove('drop-target');
      const from = Number(event.dataTransfer.getData('application/x-slide-index'));
      const keys = allSlides().map(x => x.slideKey);
      if (moveArray(keys, from, index)) { state.setlist[state.activeItem].slideOrder = keys; editorIndex = index; update(); renderSlideEditor(); }
    };
    return button;
  }));
  $('editorSlideList').querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
}
function openSlideEditor() {
  editorIndex = Math.max(0, allSlides().findIndex(slide => slide.slideKey === slides()[state.activeSlide]?.slideKey));
  $('slideEditorDialog').showModal();
  renderSlideEditor();
}
function navigate(delta) {
  temporaryClear=false;
  if (!state) return;
  const last = slides().length - 1;
  if (delta > 0 && state.activeSlide >= last && state.activeItem < state.setlist.length - 1) {
    const nextIndex = state.setlist.findIndex((item, i) => i > state.activeItem && item.type !== 'divider');
    if (nextIndex >= 0) { state.activeItem = nextIndex; state.activeSlide = 0; populateEditor(); }
  }
  else if (delta < 0 && state.activeSlide === 0 && state.activeItem > 0) {
    let previousIndex = -1;
    state.setlist.forEach((item, i) => { if (i < state.activeItem && item.type !== 'divider') previousIndex = i; });
    if (previousIndex >= 0) { state.activeItem = previousIndex; state.activeSlide = Math.max(0, slides().length - 1); populateEditor(); }
  }
  else state.activeSlide = Math.max(0, Math.min(last, state.activeSlide + delta));
  update();
}
async function refreshDisplays() {
  displayList = await window.presenter.displays();
  const result = window.presenter.getDisplayConfig ? await window.presenter.getDisplayConfig() : {config:displayConfig,resolved:{}};
  displayConfig = result.config;
  tickOperatorStageClock();
  window.lyricFit.fit($('nextPreview'));
  for (const role of ['operator','stage','congregation']) {
    const select = $(`${role}Display`); select.replaceChildren();
    const off = document.createElement('option'); off.value=''; off.textContent=role==='operator'?'Primary display':'Disabled'; select.append(off);
    displayList.forEach((d,i)=>{const o=document.createElement('option');o.value=d.id;o.textContent=`${i+1} · ${d.label}${d.primary?' · Primary':''}`;select.append(o);});
    const saved=displayConfig.assignments[role];
    if(saved && !result.resolved[role] && !displayList.some(d=>d.id===saved.id)) { const o=document.createElement('option');o.value=saved.id;o.textContent=`Missing · ${saved.name||saved.id}`;select.append(o); }
    select.value=result.resolved[role] || saved?.id || '';
  }
  $('restoreDisplays').checked=displayConfig.restore; $('operatorFullscreen').checked=displayConfig.operatorFullscreen;
  const c=displayConfig.clock; $('clockEnabled').checked=c.enabled; $('clockSeconds').checked=c.seconds; $('clockPosition').value=c.position; $('clockFormat').value=c.format; $('clockSize').value=c.size;
  $('displayStatus').textContent=window.presenter.desktop ? `${displayList.length} display(s) detected. ${['operator','stage','congregation'].filter(r=>displayConfig.assignments[r]&&!result.resolved[r]).map(r=>r+' missing').join(' · ')}` : 'Browser demo: use windowed previews. Physical screen assignments require the Mac app.';
}
function renderLibrary(kind = 'song') {
  const isSong = kind === 'song';
  const term = $(isSong ? 'songSearch' : 'slidesSearch').value.toLowerCase();
  $(isSong ? 'libraryList' : 'slidesLibraryList').replaceChildren(...state.songs.filter(song => (isSong ? song.type !== 'scripture' && song.type !== 'custom' : song.type === 'scripture' || song.type === 'custom') && song.title.toLowerCase().includes(term)).sort((a,b)=>{if(!isSong||term)return 0;const recent=state.recentSongs||[];const rank=s=>{const i=recent.indexOf(s.id);return i<0?Infinity:i;};return rank(a)-rank(b)||0;}).map(song => {
    const row = document.createElement('div'); row.className = 'library-row';
    const title = document.createElement('strong'); title.textContent = song.title;
    const add = document.createElement('button'); add.className = 'primary'; add.textContent = 'Add to service';
    add.onclick = () => { appendLibraryItem(song); $('slidesLibraryDialog').close(); };
    const del = document.createElement('button'); del.className = 'danger'; del.textContent = 'Delete'; del.onclick = () => confirmLibraryDeletion(song);
    const exp = document.createElement('button'); exp.className='secondary'; exp.textContent='Export'; exp.onclick=()=>exportDoc(()=>window.screensTransfer.item(song),song.title);
    if(isSong){row.classList.add('song-library-row');ensureArrangements(song);const select=document.createElement('select');select.setAttribute('aria-label','Arrangement for '+song.title);for(const a of [{id:'master',name:'Master Arrangement'},...song.arrangements]){const o=document.createElement('option');o.value=a.id;o.textContent=a.name;select.append(o);}add.onclick=()=>{appendLibraryItem(song,select.value);added.textContent=state.setlist.filter(item=>item.songId===song.id).length+' in service';$('libraryStatus').textContent='Added '+song.title+' to '+state.serviceName;};const added=document.createElement('span');added.className='library-item-count';const count=state.setlist.filter(item=>item.songId===song.id).length;added.textContent=count?count+' in service':'';const heading=document.createElement('div');heading.className='library-item-heading';heading.append(title,added);const actions=document.createElement('div');actions.className='library-item-actions';actions.append(select,add,exp,del);row.append(heading,actions);}
    else row.append(title,add,exp,del);return row;
  }));
}
function duplicateName(name) {
  const base = (name.trim() || 'Untitled Service') + ' Copy';
  const used = new Set(state.services.map(s=>s.name.trim().toLowerCase()));
  let candidate = base, suffix = 2;
  while (used.has(candidate.toLowerCase())) candidate = base+' '+suffix++;
  return candidate;
}
function duplicateService(source) {
  const name = duplicateName(source ? source.name : $('serviceName').value);
  const items = source ? source.setlist : state.setlist;
  const songs = source?.songs || state.songs.filter(song => items.some(item => item.songId === song.id));
  const copy = {id:crypto.randomUUID(),name,savedAt:new Date().toISOString(),setlist:clone(items),songs:clone(songs)};
  try { window.screensTransfer.service(copy); } catch(error) { alert('Could not duplicate service: '+error.message); return; }
  state.services.push(copy);
  if (!source) {
    state.currentServiceId=copy.id; state.serviceName=name; $('serviceName').value=name;
  }
  update(); renderServices();
  $('serviceLibraryStatus').textContent='Created “'+name+'”. Original service kept.';
}
function renderServices() {
  $('servicesList').replaceChildren(...state.services.map(service => {
    const row = document.createElement('div'); row.className = 'library-row saved-service-row';
    const title = document.createElement('strong'); title.textContent = `${service.name} · ${new Date(service.savedAt).toLocaleDateString()}${service.id===state.currentServiceId?' · Current':''}`;
    const load = document.createElement('button'); load.className = 'primary'; load.textContent = 'Open';
    load.onclick = () => { if (!confirmUnsavedService() || !confirm(`Open “${service.name}”?`)) return; try { const doc=window.screensTransfer.service({...service,songs:service.songs||state.songs.filter(song=>service.setlist.some(item=>item.songId===song.id))}); const base={...state,services:state.services.filter(s=>s.id!==service.id)}; const opened=window.screensTransfer.merge(base,doc,()=>crypto.randomUUID(),{open:true}).state; const snapshot=opened.services.pop(); opened.services=state.services.map(s=>s.id===service.id?snapshot:opened.services.find(x=>x.id===s.id)); state=opened; state.currentServiceId=snapshot.id; temporaryClear=false; $('serviceName').value=state.serviceName; populateEditor();update();$('servicesDialog').close(); } catch(error){alert(error.message);} };
    const del = document.createElement('button'); del.className = 'secondary'; del.textContent = 'Remove';
    del.onclick = () => { if (!confirm(`Remove saved service “${service.name}”?`)) return; state.services = state.services.filter(s => s.id !== service.id); update(); renderServices(); };
    const exp=document.createElement('button');exp.className='secondary';exp.textContent='Export';exp.onclick=()=>exportDoc(()=>window.screensTransfer.service({...service,songs:service.songs||state.songs.filter(song=>service.setlist.some(item=>item.songId===song.id))}),service.name);
    const dup=document.createElement('button');dup.className='secondary';dup.textContent='Duplicate';dup.setAttribute('aria-label','Duplicate '+service.name);dup.onclick=()=>duplicateService(service);
    const actions=document.createElement('div');actions.className='library-item-actions';actions.append(load,dup,exp,del);
    row.append(title, actions); return row;
  }));
}
function renderQuickSearch() {
  const term = $('quickSearchInput').value.trim().toLowerCase();
  $('quickSearchResults').replaceChildren(...state.songs.filter(song => !term || song.title.toLowerCase().includes(term) || song.source?.toLowerCase().includes(term)).slice(0, 30).map(song => {
    const row = document.createElement('div'); row.className = 'library-row';
    const title = document.createElement('strong'); title.textContent = `${song.type === 'scripture' ? '▣' : '♫'} ${song.title}`;
    const existing = state.setlist.findIndex(item => item.songId === song.id);
    const action = document.createElement('button'); action.className = 'primary'; action.textContent = existing >= 0 ? 'Jump' : 'Add';
    action.onclick = () => { if (existing >= 0) state.activeItem = existing; else { state.setlist.push(newServiceItem(song)); state.activeItem = state.setlist.length - 1; } state.activeSlide = 0; populateEditor(); update(); $('searchDialog').close(); };
    row.append(title, action); return row;
  }));
}
async function exportDoc(build,name){
  try{const doc=build();const filename=(String(name||'Screens').replace(/[^a-zA-Z0-9 ._-]/g,'_').trim().slice(0,100)||'Screens')+'.screens';
    if(window.presenter.exportTransfer){if(await window.presenter.exportTransfer(doc,filename))$('saveStatus').textContent='Exported successfully';}
    else {const url=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
  }catch(error){alert(`Export failed: ${error.message}`);}
}
async function importDoc(text){
  const transfer=window.screensTransfer, makeId=()=>crypto.randomUUID();const doc=transfer.parse(JSON.parse(text),makeId);
  if(!confirm('Import this Screens file? Existing library content will be retained.'))return;
  let open=false;
  if(doc.kind==='service'||doc.kind==='library')open=confirm(doc.kind==='service'?`Open “${doc.payload.name}” now? Cancel keeps it in the Service Library without changing your current service.`:'Open the exported current service now? Cancel merges the library without changing your current service.');
  const base=clone(state);
  if(open&&base.setlist.length){base.services||=[];base.services.push(transfer.snapshot(base,`${base.serviceName} (before import)`,makeId));}
  const result=transfer.merge(base,doc,makeId,{open});
  // An imported service must never take the congregation live automatically.
  clearTimeout(saveTimer);await saveQueue;await window.presenter.save(result.state);state=result.state;populateEditor();update(false);checkpoint();$('serviceName').value=state.serviceName;renderServices();$('saveStatus').textContent='Imported · saved locally';$('servicesDialog').close();
  alert(`Imported ${result.counts.items} library item(s) and ${result.counts.services} service(s). Existing items retained.${result.counts.conflicts?' Conflicting versions were kept separately.':''}`);
}
async function init() {
  if(window.presenter.onUpdateStatus) window.presenter.onUpdateStatus(version=>{const button=$('updateButton');button.hidden=!version;button.textContent=version ? `Update ${version}` : 'Update available';});
  $('updateButton').onclick=()=>{if(state?.blackout) window.presenter.checkUpdates?.();};
  state = await window.presenter.load();
  setInterval(tickOperatorStageClock,1000);
  window.presenter.onUpdateProgress?.(progress=>{const el=$('updateProgress');el.hidden=!progress;el.textContent=progress||'';$('updateButton').disabled=!!progress;});
  state.recentSongs ||= [];
  state.activeItem=Math.max(0,Math.min(Number(state.activeItem)||0,Math.max(0,state.setlist.length-1)));
  state.activeSlide=Number(state.activeSlide)||0;
  $('serviceName').value=state.serviceName||'Current Service';
  window.addEventListener('beforeunload',event=>{if((savePending||saveFailed)&&!confirm('Local saving has not completed. Close anyway?')){event.preventDefault();event.returnValue=false;}});
  if (window.presenter.desktop) state.blackout = true;
  if (window.presenter.getDisplayConfig) displayConfig = (await window.presenter.getDisplayConfig()).config;
  state.outputs ||= { congregation: null, stage: null };
  state.services ||= [];
  state.serviceName ||= 'Current Service';
  state.fonts ||= { congregation: 4, stageCurrent: 4, stageNext: 4.4, weight: 650 };
  if (state.setlist[state.activeItem]?.type === 'divider') state.activeItem = state.setlist.findIndex(item => item.type !== 'divider');
  // Re-paginate earlier saved imports that allowed excessively long lines.
  for (const song of state.songs || []) {
    if (song.layoutVersion >= 2 || song.type === "custom" || !song.source) continue;
    if (song.type === 'scripture') {
      const lines = song.source.replace(/\r\n?/g, '\n').split('\n').map(s => s.trim()).filter(Boolean);
      song.sections = [{ id: 'scripture', name: 'Scripture', slides: window.textPagination.paginateText(lines, song.linesPerSlide || 1, 44) }];
    } else song.sections = parseSections(song.source, song.linesPerSlide || 2);
    song.layoutVersion = 2;
  }
  for(const song of state.songs)ensureArrangements(song);
  populateEditor(); update(false); lastSnapshot = JSON.stringify(state); await refreshDisplays();
  $('undoButton').onclick = () => restoreHistory(history, redoHistory);
  $('redoButton').onclick = () => restoreHistory(redoHistory, history);
  window.addEventListener('resize', () => document.querySelectorAll('.preview-screen,.mini-screen').forEach(el => window.lyricFit.fit(el)));
  $('capsButton').onclick = () => { state.allCaps = !state.allCaps; update(); };
  $('quickSearchButton').onclick = () => { $('quickSearchInput').value = ''; renderQuickSearch(); $('searchDialog').showModal(); $('quickSearchInput').focus(); };
  $('quickSearchInput').oninput = renderQuickSearch;
  $('fontsButton').onclick = () => {
    $('congregationSize').value = state.fonts.congregation; $('stageCurrentSize').value = state.fonts.stageCurrent;
    $('stageNextSize').value = state.fonts.stageNext; $('fontWeight').value = String(state.fonts.weight); $('fontDialog').showModal();
  };
  for (const [id, key] of [['congregationSize', 'congregation'], ['stageCurrentSize', 'stageCurrent'], ['stageNextSize', 'stageNext']]) $(id).oninput = () => { state.fonts[key] = Number($(id).value); update(); };
  $('fontWeight').onchange = () => { state.fonts.weight = Number($('fontWeight').value); update(); };
  $('fontReset').onclick = () => { state.fonts = { congregation: 4, stageCurrent: 4, stageNext: 4.4, weight: 650 }; $('congregationSize').value = 4; $('stageCurrentSize').value = 4; $('stageNextSize').value = 4.4; $('fontWeight').value = '650'; update(); };
  $('nextButton').onclick = () => navigate(1); $('previousButton').onclick = () => navigate(-1);
  $('blackoutButton').onclick = () => { temporaryClear=false; state.blackout = !state.blackout; update(); };
  $('importButton').onclick = () => {
    const title = $('songTitle').value.trim(), source = $('lyricsInput').value;
    if (!title || !source.trim()) { $('buildMessage').textContent = 'Add a title and lyrics first.'; return; }
    const sections = parseSections(source, Number($('lineCount').value));
    if (!sections.length) { $('buildMessage').textContent = 'No lyric lines found.'; return; }
    let song = creatingSong ? null : activeSong();
    if (!song) { const duplicate=state.songs.find(s=>s.type!=='custom'&&s.type!=='scripture'&&s.title.trim().toLowerCase()===title.toLowerCase());if(duplicate&&!confirm(`A song named “${duplicate.title}” already exists. Create a separate copy anyway?`))return; song = { id: crypto.randomUUID() }; state.songs.push(song); state.setlist.push({ id: crypto.randomUUID(), songId: song.id, sequence: [] }); state.activeItem = state.setlist.length - 1; }
    // Rebuilding raw lyrics can invalidate existing arrangement references. Preserve by creating a separate song.
    if(song.sections&&isMusic(song)){
      if(!confirm('Rebuilding lyrics creates a separate song copy to protect all existing groups and arrangements. Continue?'))return;
      song={id:crypto.randomUUID()};state.songs.push(song);state.setlist.push({id:crypto.randomUUID(),songId:song.id,sequence:[]});state.activeItem=state.setlist.length-1;
    }
    Object.assign(song, { title, source, sections, linesPerSlide: Number($('lineCount').value), layoutVersion: 2 });
    ensureArrangements(song);applyArrangement(state.setlist[state.activeItem],song.masterArrangement,'master');
    state.activeSlide = 0; creatingSong = false; $('buildMessage').textContent = `${sections.length} sections imported. Ready to present.`; update(); $('builderDialog').close();
  };
  $('resetSequence').onclick=()=>{const item=state.setlist[state.activeItem],song=activeSong();if(!item||!song)return;if(isMusic(song))switchArrangement(getArrangement(song,item.arrangementId)?item.arrangementId:'master');else{item.sequence=song.sections.map(s=>s.id);update();}};
  $('arrangementSelect').onchange=()=>switchArrangement($('arrangementSelect').value);
  $('saveArrangement').onclick=()=>saveArrangement('save');
  $('newArrangement').onclick=()=>saveArrangement('new');
  $('duplicateMaster').onclick=()=>saveArrangement('duplicate');
  $('saveMaster').onclick=()=>saveArrangement('master');
  $('renameArrangement').onclick=()=>manageArrangement('rename');
  $('deleteArrangement').onclick=()=>manageArrangement('delete');
  $('promoteArrangement').onclick=()=>manageArrangement('promote');
  $('medleyButton').onclick=openMedley;$('medleySearch').oninput=renderMedley;$('saveMedley').onclick=saveMedley;
  $('dividerButton').onclick = () => { $('dividerTitle').value = ''; $('dividerPosition').value = 'before'; $('dividerDialog').showModal(); $('dividerTitle').focus(); };
  $('saveDividerButton').onclick = () => {
    const title = $('dividerTitle').value.trim();
    if (!title) { $('dividerTitle').focus(); return; }
    const where = $('dividerPosition').value;
    const index = where === 'end' ? state.setlist.length : Math.max(0, state.activeItem + (where === 'after' ? 1 : 0));
    state.setlist.splice(index, 0, { id: crypto.randomUUID(), type: 'divider', title });
    if (index <= state.activeItem) state.activeItem++;
    $('dividerDialog').close(); update();
  };
  const panel=document.querySelector('.slides-section');
  panel.classList.toggle('collapsed',!!state.slidesCollapsed);
  $('toggleSlidesButton').textContent=state.slidesCollapsed?'Show slide grid':'Hide slide grid';
  $('toggleSlidesButton').onclick=()=>{state.slidesCollapsed=panel.classList.toggle('collapsed');$('toggleSlidesButton').textContent=state.slidesCollapsed?'Show slide grid':'Hide slide grid';persistState();};
  $('editSlidesButton').onclick = openSlideEditor;
  $('editorPrevious').onclick = () => { editorIndex--; renderSlideEditor(); };
  $('editorNext').onclick = () => { editorIndex++; renderSlideEditor(); };
  function assignGroup(target){
    const slide=allSlides()[editorIndex], song=activeSong(), item=state.setlist[state.activeItem];if(!slide||!song)return false;
    const resolved=resolveGroup(song,target.sectionId,target.index);if(!resolved)return false;
    if(!$('editorUnique').checked&&slide.sourceSectionId!=null){
      if(resolved.group.id===slide.sourceSectionId&&resolved.index===slide.sourceIndex)return false;
      const source=song.sections.find(g=>g.id===slide.sourceSectionId).slides[slide.sourceIndex];
      source.groupLink={sectionId:resolved.group.id,index:resolved.index};
      syncSongSource(song);
    }else{item.slideGroupLinks||={};item.slideGroupLinks[slide.slideKey]={sectionId:resolved.group.id,index:resolved.index};}
    delete item.slideOverrides?.[slide.slideKey];update();renderSlideEditor();return true;
  }
  $('editorLinkGroup').onclick=()=>{const target={sectionId:$('editorGroup').value,index:Number($('editorGroupSlide').value)};assignGroup(target);};
  $('editorNewGroup').onclick=()=>{const slide=allSlides()[editorIndex],song=activeSong();if(!slide||!song)return;const name=prompt('New group name',slide.section+' (Unique)')?.trim();if(!name)return;const id=crypto.randomUUID();song.sections.push({id,name,slides:[{lines:[...slide.lines]}]});assignGroup({sectionId:id,index:0});syncSongSource(song);update();};
  $('editorRenameGroup').onclick=()=>{const slide=allSlides()[editorIndex],song=activeSong(),group=song?.sections.find(g=>g.id===slide?.sectionId);if(!group)return;const name=prompt('Rename group throughout song',group.name)?.trim();if(!name)return;group.name=name;syncSongSource(song);update();renderSlideEditor();};
  $('editorRestoreGroup').onclick=()=>{const slide=allSlides()[editorIndex],song=activeSong(),item=state.setlist[state.activeItem];if(!slide)return;
    if(slide.individualLink||item.slideOverrides?.[slide.slideKey]){delete item.slideGroupLinks?.[slide.slideKey];delete item.slideOverrides?.[slide.slideKey];}
    else if(slide.sharedLink&&confirm('Restore original group for all matching slides?')){delete song.sections.find(g=>g.id===slide.sourceSectionId).slides[slide.sourceIndex].groupLink;syncSongSource(song);}
    else if(song.type==='medley'){const g=song.sections.find(g=>g.id===slide.sectionId);const original=g?.originalSlides?.[slide.groupIndex];if(original&&confirm('Restore this medley slide to the copied original lyrics?')){g.slides[slide.groupIndex].lines=clone(original.lines);syncSongSource(song);}}
    update();renderSlideEditor();
  };
  $('editorUnique').onchange = () => {
    const slide = allSlides()[editorIndex]; if (!slide || slide.sectionId == null) return;
    const item = state.setlist[state.activeItem]; item.slideOverrides ||= {};
    if ($('editorUnique').checked) item.slideOverrides[slide.slideKey] = [...slide.lines];
    else { if (!confirm('Discard this unique edit and use the shared group?')) { $('editorUnique').checked = true; return; } delete item.slideOverrides[slide.slideKey]; delete item.slideGroupLinks?.[slide.slideKey]; }
    update(); renderSlideEditor();
  };
  $('editorText').oninput = () => {
    const slide = allSlides()[editorIndex]; if (!slide) return;
    const lines = $('editorText').value.replace(/\r\n?/g, '\n').split('\n');
    const item = state.setlist[state.activeItem];
    if ($('editorUnique').checked || slide.sectionId == null) { item.slideOverrides ||= {}; item.slideOverrides[slide.slideKey] = lines; }
    else { const group = activeSong().sections.find(s => s.id === slide.sectionId); group.slides[slide.groupIndex].lines = lines; syncSongSource(activeSong()); }
    window.lyricFit.render($('editorPreview'), lines, { caps: state.allCaps });
    allSlides().forEach((entry, index) => { const excerpt = $('editorSlideList').children[index]?.querySelector('span'); if (excerpt) excerpt.textContent = entry.lines.join(' / '); });
    update();
  };
  $('editorNotes').oninput = () => { const slide = allSlides()[editorIndex]; if (!slide) return; const item = state.setlist[state.activeItem]; item.slideNotes ||= {}; item.slideNotes[slide.slideKey] = $('editorNotes').value; update(); };
  // Structural changes in shared scope update the target group and shift existing positional keys safely.
  function changeGroupSlides(slide,remove,insert){
    const song=activeSong(),group=song?.sections.find(g=>g.id===slide.sectionId);if(!group)return false;
    const at=remove?slide.groupIndex:slide.groupIndex+1;
    // A linked target cannot be deleted while other slots reference it; preserve existing links.
    const links=[...song.sections.flatMap(g=>g.slides.map(s=>s.groupLink).filter(Boolean)),...[...state.setlist.filter(i=>i.songId===song.id),...(song.masterArrangement?[song.masterArrangement]:[]),...(song.arrangements||[])].flatMap(i=>Object.values(i.slideGroupLinks||{}))];
    if(remove&&(group.slides.length===1||links.some(l=>l.sectionId===group.id&&l.index===at))){alert('This is the last slide or is linked elsewhere. Use individual editing or restore the links first.');return false;}
    for(const item of [...state.setlist.filter(i=>i.songId===song.id),...(song.masterArrangement?[song.masterArrangement]:[]),...(song.arrangements||[])]){
      remapKeys(item,k=>{const m=k.match(/^(\d+):(\d+)$/);if(!m||item.sequence[Number(m[1])]!==group.id)return k;const n=Number(m[2]);if(remove&&n===at)return null;return m[1]+':'+(n>=at?n+(remove?-1:1):n);});
    }
    for(const l of links)if(l.sectionId===group.id&&l.index>=at)l.index+=remove?-1:1;
    group.slides.splice(at,remove?1:0,...(remove?[]:[{lines:insert}]));
    syncSongSource(song);return true;
  }
  $('editorDelete').onclick = () => {
    const slide = allSlides()[editorIndex]; if (!slide) return;
    const item = state.setlist[state.activeItem];
    if(!$('editorUnique').checked&&slide.sectionId!=null&&!['custom','scripture'].includes(activeSong()?.type)){if(!changeGroupSlides(slide,true))return;}
    else {item.deletedSlides ||= [];item.deletedSlides.push(slide.slideKey);}
    editorIndex = Math.min(editorIndex, allSlides().length - 1); update(); renderSlideEditor();
  };
  function insertExtra(lines) {
    const slide = allSlides()[editorIndex]; if (!slide) return;
    const item = state.setlist[state.activeItem];
    if(!$('editorUnique').checked&&slide.sectionId!=null&&!['custom','scripture'].includes(activeSong()?.type)){if(changeGroupSlides(slide,false,lines)){editorIndex++;update();renderSlideEditor();}return;}
    item.customSlides ||= [];
    item.customSlides.push({ id: crypto.randomUUID(), after: slide.slideKey, section: slide.section, lines });
    item.slideOrder = []; editorIndex++; update(); renderSlideEditor();
  }
  $('editorDuplicate').onclick = () => insertExtra([...allSlides()[editorIndex]?.lines || []]);
  $('editorBlank').onclick = () => insertExtra(['']);
  $('editorReset').onclick = () => {
    const slide = allSlides()[editorIndex]; if (!slide) return;
    const item = state.setlist[state.activeItem]; delete item.slideOverrides?.[slide.slideKey]; delete item.slideGroupLinks?.[slide.slideKey];
    update(); renderSlideEditor();
  };
  $('editorSplit').onclick = () => {
    const slide = allSlides()[editorIndex]; if (!slide) return;
    const text = $('editorText').value; const point = $('editorText').selectionStart;
    if (point <= 0 || point >= text.length) { alert('Place your cursor between the text you want on the two slides.'); return; }
    const first = text.slice(0, point).trim(), second = text.slice(point).trim();
    if (!first || !second) return;
    const item = state.setlist[state.activeItem]; item.slideOverrides ||= {}; item.customSlides ||= [];
    if(!$('editorUnique').checked&&slide.sectionId!=null&&!['custom','scripture'].includes(activeSong()?.type)){
      const group=activeSong().sections.find(g=>g.id===slide.sectionId);
      group.slides[slide.groupIndex].lines=first.split('\n');
      if(changeGroupSlides(slide,false,second.split('\n'))){editorIndex++;update();renderSlideEditor();}return;
    }
    item.slideOverrides[slide.slideKey] = first.split('\n');
    item.customSlides.push({ id: crypto.randomUUID(), after: slide.slideKey, section: slide.section, lines: second.split('\n') });
    update(); editorIndex++; renderSlideEditor();
  };
  $('scriptureButton').onclick = () => { $('scriptureReference').value = ''; $('scriptureText').value = ''; $('scriptureMessage').textContent = ''; $('saveScriptureButton').textContent = 'Add passage to service'; $('scriptureDialog').dataset.editId = ''; $('scriptureDialog').showModal(); };
  $('saveScriptureButton').onclick = () => {
    const reference = $('scriptureReference').value.trim();
    const body = $('scriptureText').value.trim();
    if (!reference || !body) { $('scriptureMessage').textContent = 'Enter the scripture reference and text.'; return; }
    const normalized = body.replace(/\r\n?/g, '\n');
    const verseNumbers = [...normalized.matchAll(/(?:^|\n)\s*(?:\[(\d{1,3})\]|(\d{1,3})[.:]?)\s+(?=\S)/g)].map(match => Number(match[1] || match[2]));
    const lines = window.textPagination.wrapAuthoredLines(normalized.split('\n').map(s => s.trim()).filter(Boolean), 52);
    const sections = [{ id: 'scripture', name: 'Scripture', slides: [{ lines }] }];
    const existing = $('scriptureDialog').dataset.editId;
    let song = existing ? state.songs.find(s => s.id === existing) : null;
    if (!song) { song = { id: crypto.randomUUID() }; state.songs.push(song); state.setlist.push({ id: crypto.randomUUID(), songId: song.id, sequence: ['scripture'] }); state.activeItem = state.setlist.length - 1; }
    Object.assign(song, { title: reference, reference, source: body, sections, type: 'scripture', detectedVerses: verseNumbers, layoutVersion: 3 });
    state.setlist[state.activeItem].hiddenSlides = [];
    state.setlist[state.activeItem].slideOverrides = {};
    state.setlist[state.activeItem].customSlides = [];
    state.activeSlide = 0; update(); $('scriptureDialog').close();
  };
  $('addSongButton').onclick = () => { creatingSong = true; $('songTitle').value = ''; $('lyricsInput').value = ''; $('buildMessage').textContent = ''; $('builderHeading').textContent = 'Add New Song'; $('builderDialog').showModal(); $('songTitle').focus(); };
  $('editSongButton').onclick = () => {
    if (activeSong()?.type === 'scripture') {
      const song = activeSong(); $('scriptureReference').value = song.reference || ''; $('scriptureText').value = song.source || ''; $('scriptureDialog').dataset.editId = song.id; $('saveScriptureButton').textContent = 'Update passage'; $('scriptureMessage').textContent = ''; $('scriptureDialog').showModal(); return;
    }
    creatingSong = false; populateEditor(); $('builderHeading').textContent = 'Edit Song'; $('buildMessage').textContent = ''; $('builderDialog').showModal();
  };
  $('screenButton').onclick = async () => { await refreshDisplays(); $('displayDialog').showModal(); };
  $('libraryButton').onclick = () => { $('libraryStatus').textContent=''; renderLibrary('song'); $('libraryDialog').showModal(); $('songSearch').focus(); };
  $('addToServiceButton').onclick = () => $('libraryButton').click();
  $('slidesLibraryButton').onclick = () => { renderLibrary('slides'); $('slidesLibraryDialog').showModal(); };
  $('announcementButton').onclick = $('newCustomSlideButton').onclick = () => { $('slidesLibraryDialog').close(); $('customSlideTitle').value = ''; $('customSlideText').value = ''; $('customSlideDialog').showModal(); };
  $('saveCustomSlideButton').onclick = () => {
    const title = $('customSlideTitle').value.trim(), source = $('customSlideText').value.trim();
    if (!title) { $('customSlideTitle').focus(); return; }
    const id = crypto.randomUUID();
    const song = { id, type: 'custom', title, source, sections: [{ id: 'custom', name: 'Custom', slides: (source || title).split(/\n\s*\n/).map(block => ({ lines: block.split('\n') })) }], layoutVersion: 3 };
    state.songs.push(song); state.setlist.push({ id: crypto.randomUUID(), songId: id, sequence: ['custom'] });
    state.activeItem = state.setlist.length - 1; state.activeSlide = 0; $('customSlideDialog').close(); update();
  };
  $('songSearch').oninput = () => renderLibrary('song');
  $('slidesSearch').oninput = () => renderLibrary('slides');
  $('servicesButton').onclick = () => { $('serviceName').value = state.serviceName; $('serviceLibraryStatus').textContent=''; renderServices(); $('servicesDialog').showModal(); };
  $('saveServiceButton').onclick = () => { const name = $('serviceName').value.trim() || 'Untitled Service'; const matches = state.services.filter(s => s.name.trim().toLowerCase() === name.toLowerCase()); const current = state.services.find(s=>s.id===state.currentServiceId); if(current && matches.some(s=>s.id!==current.id) && !matches.some(s=>s.id===current.id)){alert('A different service already uses that name. Choose another name.');return;} const existing = current || matches.sort((a,b) => String(b.savedAt).localeCompare(String(a.savedAt)))[0]; if (existing && !confirm(`Replace saved service “${existing.name}”?`)) return; state.serviceName = name; const referenced = new Set(state.setlist.map(item => item.songId).filter(Boolean)); const snapshot = { id: existing?.id || crypto.randomUUID(), name, setlist: clone(state.setlist), songs: clone(state.songs.filter(song => referenced.has(song.id))), savedAt: new Date().toISOString() }; if (existing) state.services = state.services.map(s => s.id === existing.id ? snapshot : s); else state.services.push(snapshot); state.currentServiceId = snapshot.id; update(); renderServices(); };
  $('duplicateServiceButton').onclick = () => duplicateService();
  $('newServiceButton').onclick = () => { if (!confirmUnsavedService() || !confirm('Start a blank service?')) return; state.setlist = []; state.activeItem = 0; state.activeSlide = 0; state.currentServiceId = null; state.serviceName = 'New Service'; $('serviceName').value = state.serviceName; update(); $('servicesDialog').close(); };
  $('exportServiceButton').onclick=()=>exportDoc(()=>window.screensTransfer.service(window.screensTransfer.snapshot(state,$('serviceName').value||state.serviceName,()=>crypto.randomUUID())), $('serviceName').value||state.serviceName);
  $('exportCurrentItem').onclick=()=>{const item=state.setlist[state.activeItem];if(!item||item.type==='divider')return alert('Select a presentation first.');exportDoc(()=>window.screensTransfer.service(window.screensTransfer.snapshot(state,activeSong().title,()=>crypto.randomUUID(),[item])),activeSong().title);};
  $('exportBackupButton').onclick=()=>exportDoc(()=>window.screensTransfer.library(state,()=>crypto.randomUUID()),'Screens Library');
  $('importBackupButton').onclick=async()=>{try{if(window.presenter.importTransfer){const text=await window.presenter.importTransfer();if(text!==null)await importDoc(text);}else $('backupFile').click();}catch(error){alert(`Import failed: ${error.message}`);}};
  $('backupFile').onchange=async()=>{const file=$('backupFile').files?.[0];try{if(file){if(file.size>25*1024*1024)throw Error('Transfer exceeds 25 MB.');await importDoc(await file.text());}}catch(error){alert(`Import failed: ${error.message}`);}finally{$('backupFile').value='';}};
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => $(b.dataset.close).close());
  $('refreshDisplays').onclick=refreshDisplays;
  $('identifyDisplays').onclick=()=>window.presenter.identifyDisplays?.();
  $('applyDisplays').onclick=async()=>{
    if(!window.presenter.applyDisplayConfig) return;
    const assignments={};
    for(const role of ['operator','stage','congregation']) {const id=$(`${role}Display`).value; assignments[role]=displayList.find(d=>d.id===id) || (id && displayConfig.assignments[role]?.id===id ? displayConfig.assignments[role]:null);}
    const ids=Object.values(assignments).filter(Boolean).map(d=>d.id);
    if(new Set(ids).size!==ids.length || (!assignments.operator && Object.values(assignments).some(d=>d?.primary))) { $('displayStatus').textContent='Choose a separate physical screen for every view.';return; }
    try { const r=await window.presenter.applyDisplayConfig({...displayConfig,assignments,restore:$('restoreDisplays').checked,operatorFullscreen:$('operatorFullscreen').checked});displayConfig=r.config;await refreshDisplays();$('displayStatus').textContent+=' · Saved'; } catch(e){$('displayStatus').textContent=e.message;}
  };
  const changeClock=async()=>{const clock={enabled:$('clockEnabled').checked,seconds:$('clockSeconds').checked,position:$('clockPosition').value,format:$('clockFormat').value,size:Number($('clockSize').value)};try{displayConfig.clock=window.presenter.setStageClock?await window.presenter.setStageClock(clock):clock;update(false);}catch(e){$('displayStatus').textContent=e.message;}};
  for(const id of ['clockEnabled','clockSeconds','clockPosition','clockFormat','clockSize']) $(id).onchange=changeClock;
  document.querySelectorAll('[data-open-output]').forEach(b=>b.onclick=()=>window.presenter.openOutput(b.dataset.openOutput,null));
  document.querySelectorAll('[data-close-output]').forEach(b=>b.onclick=()=>window.presenter.closeOutput(b.dataset.closeOutput));
  window.presenter.onDisplaysChanged(refreshDisplays);
  document.addEventListener('keydown', event => {
    const tag = event.target.tagName;
    if ((event.metaKey || event.ctrlKey) && event.code === 'KeyK') { event.preventDefault(); $('quickSearchButton').click(); return; }
    if ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ' && !['INPUT','TEXTAREA','SELECT'].includes(tag)) { event.preventDefault(); if(!state.blackout && !document.querySelector('dialog[open]')) return; (event.shiftKey ? $('redoButton') : $('undoButton')).click(); return; }
    if (['INPUT','TEXTAREA','SELECT'].includes(tag) || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return;
    if (event.code === 'ArrowRight' || event.code === 'Space') { event.preventDefault(); navigate(1); }
    if (event.code === 'ArrowLeft') { event.preventDefault(); navigate(-1); }
    if (event.code === 'KeyB') { event.preventDefault(); temporaryClear=false; state.blackout = !state.blackout; update(); }
    if (event.code === 'KeyC' && !event.repeat) { event.preventDefault(); temporaryClear=!temporaryClear; update(false); }
  });
}
init().catch(error => { $('saveStatus').textContent = `Startup error: ${error.message}`; });
