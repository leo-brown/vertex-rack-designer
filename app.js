import {rackHistory,rackShortcut} from './edit-history.js';
import {fragment,navigation,initialPage} from './navigation.js';
import {linkedIds,odf} from './room.js';
import {setupRooms} from './room-editor.js';
import {openWorkspace} from './workspace.js';
import {devices,deviceFor,defaultDevice,variantsFor} from './catalog.js';
import {removeDevice,setBatteryLead,growRack,setSecondPsu,newRack,limits,setModule,validate,insert,move,readLayout} from './rack.js';
import {batteryPair,address,itemAt,sideOf,facing,span,clearance,isComms,isBay,commsWidth,postDepth,freeUnit,innerOffset} from './mounting.js';
import {showContents,showClearance} from './rack-panel.js';
import {graphics} from './graphics.js';

const $ = id => document.getElementById(id);
// Start the private fetch in parallel with the requested 3D modules.
const opening=openWorkspace();
const initial=initialPage();
if (initial.mode && initial.mode!=='plan') graphics(initial.kind).catch(()=>{});
const storage=await opening;
if (storage) start(storage);

function start(storage) {
const mm = n => n.toLocaleString('en-GB') + ' mm';
const styleName = rack => isBay(rack) ? odf.name+' bay' : isComms(rack) ? '2-post comms' : '4-post standard';
let racks = [newRack()], index = 0, selected = null, socket = null, type = defaultDevice;
let creating = false, view, loadingView, stopCards, pendingMode='iso';
let rackIds=[], rooms=[], designer, returnRoom;
let appearance='colour';
const pages=navigation(currentPage,restorePage);
function rackMap() {
  return new Map(racks.map((r,i)=>{
    rackIds[i] ??= crypto.randomUUID?.() ?? 'rack-'+i;
    return [rackIds[i],r];
  }));
}
const rack = () => racks[index];
const current = () => itemAt(rack(),selected);

const edits=rackHistory();
const snapshot=()=>({rack:rack(),selected,socket,rail:$('mount-side').value,mode:view?.mode || pendingMode});
function historyButtons() {
  for (const action of ['undo','redo']) $(action).disabled=!edits.can(rackIds[index],action);
}
function remember(group) {
  edits.record(rackIds[index],snapshot(),group);
  historyButtons();
}
function restoreEdit(action) {
  const id=rackIds[index];
  try {
    const state=edits.step(id,action,snapshot(),next=>designer.checkRack(id,validate(next)));
    if (!state) return;
    racks[index]=state.rack;
    selected=state.selected;
    socket=state.socket;
    $('mount-side').value=state.rail;
    save();
    render();
    if (state.mode!==(view?.mode || pendingMode)) orient(state.mode);
  } catch (error) { notify(error.message); }
}

function notify(message='') {
  $('notice').textContent = $('gallery-status').textContent = message;
}

function save() {
  try {
    rackMap();
    storage.save({racks,rackIds,rooms});
    notify();
  } catch {
    notify('Local storage unavailable. Export your layout to keep it.');
    $('room-status').textContent=$('notice').textContent;
  }
}

function button(text,action) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = text;
  el.onclick = action;
  return el;
}

function orient(mode) {
  pendingMode=mode;
  for (const el of document.querySelectorAll('[data-view]'))
    el.setAttribute('aria-pressed',el.dataset.view===mode);
  if (mode !== 'detail' && mode !== 'face') $('camera').value = mode;
  view?.orient(mode,current(),socket);
  pages.changed();
}

function select(location) {
  selected=location ? address(location.u,location.side) : null;
  if (selected) $('mount-side').value=sideOf(selected);
  socket=null;
  render();
}

// List picks and explicit placements can be on the far side of the rack.
// Leave manual 3D picks and isolated device inspections at their own angle.
function reveal(location) {
  select(location);
  const mode=view?.mode || pendingMode;
  if ((mode==='front' || mode==='iso') && facing(location)<0) orient('rear');
  if (mode==='rear' && facing(location)>0) orient('front');
}

function suggestedUnit() {
  return freeUnit(rack(),span(type),$('mount-side').value,devices[type].depth);
}

function chooseUnit(autoPlace=true) {
  const size = span(type);
  $('unit').max = rack().units-size+1;
  if (autoPlace) {
    $('unit').value=suggestedUnit() ?? '';
    $('unit').dataset.suggested=$('unit').value;
  }
  $('mount-label').textContent = size===1 ? 'Mount at' : 'Bottom U';
  fit();
}

function fit() {
  const u = $('unit').valueAsNumber;
  let message = '';
  try {
    if (!Number.isInteger(u) && suggestedUnit()===null) {
      // A too-deep device needs a different rail or frame, even in an empty rack.
      insert({...rack(),items:[]},type,1,$('mount-side').value);
      throw Error('No free '+span(type)+'U position on these rails for this device.');
    }
    insert(rack(),type,u,$('mount-side').value);
  } catch (error) {
    message = error.message;
  }
  $('fit').textContent = message;
  $('place').disabled = !!message;
}

function moduleTotal() {
  const count = current().modules.filter(label=>label!==null).length;
  const {bays,fibres}=devices[current().type].module;
  $('module-total').textContent = count+' / '+bays.length+' · '+(count*fibres)+'F';
}

// Keep the input nodes in place so typing and tabbing do not interrupt the camera or focus.
function showBays(device) {
  const bays=$('bays');
  if (bays.dataset.model===current().type) return;
  bays.dataset.model=current().type;
  bays.replaceChildren();
  $('module-title').textContent=device.module.name;
  $('module-spec').textContent=device.module.type+' ↗';
  for (const [i,{name:position}] of device.module.bays.entries()) {
    const bay = document.createElement('div');
    const label = document.createElement('label');
    const fitted = document.createElement('input');
    fitted.type = 'checkbox';
    const text = document.createElement('input');
    text.type = 'text';
    text.maxLength = device.module.labelLimit;
    text.setAttribute('aria-label',position+' module label');
    label.append(fitted,position);
    bay.append(label,text);
    $('bays').append(bay);
    let typing;
    text.onfocus=()=>{typing=Symbol();};
    function updateModule(event) {
      const next=setModule(rack(),selected,i,fitted.checked ? text.value : null);
      remember(event?.target===text?typing:null);
      racks[index]=next;
      save();
      moduleTotal();
      if (event?.target===text) view?.updateLabels(current());
      else view?.update(rack(),current(),socket);
    }
    fitted.onchange = ()=>{
      text.disabled = !fitted.checked;
      text.placeholder = fitted.checked ? 'Label' : 'Empty';
      if (!fitted.checked) text.value = '';
      updateModule();
    };
    text.oninput = updateModule;
  }
}

function render() {
  historyButtons();
  const r = rack();
  const item = current();
  $('rack-title').textContent = r.name;
  $('dimensions').textContent = `${r.units}U  ·  ${r.width} × ${r.depth} mm`;
  $('rack-style').textContent = styleName(r);
  $('spacing-label').textContent = isComms(r) ? 'Post depth' : 'Rail spacing';
  $('spacing').textContent = mm(isComms(r) ? postDepth : clearance(r));
  showContents(r,item,reveal);
  chooseUnit();
  $('inspection').hidden = !item;
  if (item) {
    const device = deviceFor(item);
    $('model').textContent = device.brand+' '+device.model;
    const variants=variantsFor(device);
    $('variant-field').hidden = !variants.length;
    if (variants.length) {
      $('variant-name').textContent=device.variantGroup+' variant';
      $('variant').replaceChildren(...variants.map(id=>new Option(devices[id].model,id)));
      $('variant').value=item.type;
    }
    $('device-label').value = item.label || '';
    $('status-field').hidden = !device.status;
    if (device.status) {
      $('status-led').replaceChildren(...Object.entries(device.status.modes).map(([value,label])=>new Option(label,value)));
      $('status-led').value=item.statusLed ?? device.status.default;
    }
    const cassette=device.geometry.kind==='cassette';
    $('cassette-editor').hidden=!cassette;
    if (cassette) {
      const slots=item.cassettes ?? Array(device.geometry.levels).fill(null);
      const states=[null,...Object.keys(device.geometry.labels)];
      $('cassette-total').textContent=slots.filter(Boolean).length+' / '+slots.length;
      $('cassette-slots').replaceChildren(...slots.map((fitted,i)=>{
        const el=button(String(i+1),()=>{
          const cassettes=slots.slice();
          cassettes[i]=states[(states.indexOf(fitted)+1)%states.length];
          apply({...r,items:r.items.map(part=>part===item?{...item,cassettes}:part)},selected);
        });
        el.title='Cassette '+(i+1)+' · '+(fitted || 'empty');
        el.setAttribute('aria-label',el.title);
        el.setAttribute('aria-pressed',!!fitted);
        if (fitted) el.style.backgroundColor=device.geometry.labels[fitted];
        return el;
      }));
    }
    $('module-editor').hidden = !item.modules;
    if (item.modules) {
      showBays(device);
      $('module-spec').href = device.moduleSource;
      moduleTotal();
      item.modules.forEach((label,i)=>{
        const [toggle,text] = $('bays').children[i].querySelectorAll('input');
        toggle.checked = label!==null;
        text.value = label ?? '';
        text.disabled = !toggle.checked;
        text.placeholder = toggle.checked ? 'Label' : 'Empty';
      });
    }
    $('depth').textContent = mm(device.depth);
    $('mount-warning').textContent = device.mountWarning ?? '';
    $('mount-warning').hidden = !device.fourPost || !isComms(r);
    showClearance(r,item,mm);
    $('destination').max = r.units-span(item.type)+1;
    $('move-label').textContent = span(item.type)===1 ? 'Position' : 'Bottom U';
    $('destination').value = item.u;
    $('spec').hidden = !device.source;
    if (device.source) $('spec').href = device.source;
    else $('spec').removeAttribute('href');
    $('power-title').hidden = $('power').hidden = !device.sockets.length;
    const pair=batteryPair(r,item);
    $('battery-accessory').hidden=!pair;
    if (pair) {
      $('battery-lead').checked=!!pair.battery.batteryLead;
      $('inspect-lead').hidden=!pair.battery.batteryLead || pair.battery===item;
    }
    $('optional-power').hidden = device.optionalSocket===undefined;
    if (device.optionalSocket!==undefined) {
      const matching = r.items.filter(part=>part.type===item.type);
      const fitted = matching.filter(part=>part.secondPsu).length;
      $('second-psu').checked = !!item.secondPsu;
      $('fit-all-psus').hidden = matching.length<2 || fitted===matching.length;
      $('fit-all-psus').textContent = 'Fit second AC PSU to all '+device.name+' units';
      $('psu-count').hidden = matching.length<2;
      $('psu-count').textContent = fitted+' of '+matching.length+' with dual AC power';
    }
    $('power').replaceChildren(...device.sockets.map((x,i)=>{
      const el = button(item.batteryLead ? 'View battery lead' : device.inlet || 'PSU '+(i+1)+' · IEC C14',()=>{
        socket = i;
        render();
        orient('detail');
      });
      el.setAttribute('aria-pressed',i===socket);
      return el;
    }));
  }
  view?.update(r,item,socket);
  pages.changed();
}

function apply(next,location=null,focus=select) {
  remember();
  racks[index] = next;
  save();
  focus(location);
}

function showGallery() {
  designer.gallery();
  returnRoom=null;
  pages.changed();
  view?.stopFlashing();
  $('paste-layout').hidden = $('gallery').hidden = false;
  document.querySelector('main').hidden = true;
  $('browse').hidden = $('export').hidden = true;
  $('search').value = '';
  const list = $('projects');
  list.replaceChildren();
  const images = racks.map((layout,i)=>{
    const card = button('',()=>openRack(i));
    const image = document.createElement('canvas');
    image.width=480;
    image.height=320;
    image.setAttribute('aria-hidden','true');
    const name = document.createElement('strong');
    name.textContent = layout.name;
    const meta = document.createElement('span');
    meta.textContent = `${styleName(layout)} · ${layout.units}U · ${layout.width} × ${layout.depth} mm · ${layout.items.length} ${layout.items.length === 1 ? 'device' : 'devices'}`;
    card.append(image,name,meta);
    list.append(card);
    return image;
  });
  stopCards?.();
  graphics('rack').then(({previews})=>{
    if (!$('gallery').hidden && images[0]?.isConnected) stopCards=previews(racks,images);
  }).catch(()=>notify('3D previews unavailable. You can still open a rack.'));
  $('gallery-status').textContent = $('notice').textContent;
  window.scrollTo(0,0);
}

$('search').oninput = event=>{
  const query = event.target.value.trim().toLowerCase();
  const cards = [...$('projects').children,...$('rooms').children];
  cards.forEach(card=>{card.hidden = !card.textContent.toLowerCase().includes(query);});
  $('gallery-status').textContent = cards.every(card=>card.hidden) ? 'No matching projects.' : '';
};
$('browse').onclick = showGallery;
document.querySelector('.brand').onclick = event=>{
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  showGallery();
};

function loadRackView() {
  if (view || loadingView) return;
  loadingView=graphics('rack').then(({createView,previews})=>{
    const canvas=$('scene');
    if (document.querySelector('main').hidden) return;
    view=createView(canvas,select);
    view.setProject(rackIds[index]);
    view.update(rack(),current(),socket);
    view.style(appearance);
    view.setGrid($('grid').checked);
    orient(pendingMode);
    previews();
  }).catch(()=>notify('3D view requires WebGL. Rack editing and export are available.'))
    .finally(()=>{loadingView=null;});
}

function openRack(i,options={}) {
  stopCards?.();
  if (document.fullscreenElement===$('room-stage')) document.exitFullscreen().catch(()=>{});
  roomFull(false);
  designer.close();
  const room=rooms[options.room-1];
  const place=room?.places.findIndex(p=>linkedIds(p).includes(rackIds[i]));
  returnRoom=place>=0?{id:options.room,place,mode:options.from,grid:options.roomGrid,labels:options.roomLabels}:null;
  $('back-room').hidden=!returnRoom;
  $('new-room').hidden=true;
  $('paste-layout').hidden = $('gallery').hidden = true;
  document.querySelector('main').hidden = false;
  $('browse').hidden = $('export').hidden = false;
  window.scrollTo(0,0);
  index = i;
  if (!rackIds[i]) save();
  view?.setProject(rackIds[i]);
  selected=itemAt(rack(),options) ? address(options.u,options.side) : null;
  $('mount-side').value=sideOf(selected);
  const mode=!current() && ['face','detail'].includes(options.mode) ? 'iso' : options.mode || 'iso';
  socket=mode==='detail' && Number.isInteger(options.socket) &&
    deviceFor(current()).sockets[options.socket]!=null ? options.socket : null;
  if (options.library && Object.hasOwn(devices,options.library)) type=options.library;
  for (const card of $('catalog').children) card.setAttribute('aria-pressed',card.dataset.device===type);
  render();
  setStyle(options.style || appearance);
  $('grid').checked=options.grid??$('grid').checked;
  view?.setGrid($('grid').checked);
  orient(mode);
  loadRackView();
}
$('back-room').onclick=()=>{
  if (!returnRoom) return;
  view?.stopFlashing();
  designer.open(returnRoom.id-1,returnRoom.place,returnRoom.mode,returnRoom);
};

function currentPage() {
  if (designer.active()) return designer.hash();
  if (!$('gallery').hidden) return '#projects';
  return fragment('rack',rackIds[index],view?.mode || pendingMode,{
    u:selected?.u, side:selected?.side, socket, style:appearance==='colour'?null:appearance, grid:$('grid').checked?null:0,
    library:type===defaultDevice?null:type, room:returnRoom?.id,from:returnRoom?.mode,
    roomGrid:returnRoom?.grid===false?0:null,roomLabels:returnRoom?.labels===false?0:null
  });
}
function restorePage(page) {
  view?.stopFlashing();
  // Native fullscreen needs a user gesture. On reload, use our CSS equivalent.
  const roomPage=page.kind==='room' && rooms[page.id-1];
  const rackPage=page.kind==='rack' && rackIds.includes(page.id);
  if (document.fullscreenElement && (!page.full ||
      document.fullscreenElement!==(roomPage ? $('room-stage') : document.querySelector('main .workspace'))))
    document.exitFullscreen().catch(()=>{});
  roomFull(!!(roomPage && page.full));
  rackFull(!!(rackPage && page.full));
  if (roomPage) {
    designer.open(page.id-1,page.place-1,page.mode,page);
  } else if (rackPage) {
    openRack(rackIds.indexOf(page.id),{...page,library:page.library || defaultDevice});
  } else showGallery();
}

function showStyle(event) {
  const form = $('configure').elements;
  const comms = form.rackStyle.value === 'two-post';
  if (event) {
    // Remember the two styles separately if the user toggles back.
    form.width.dataset[comms?'four':'two']=form.width.value;
    form.width.value=form.width.dataset[comms?'two':'four'] ?? (comms?commsWidth:newRack().width);
  }
  $('width-label').textContent = comms ? 'Base width (mm)' : 'Width (mm)';
  $('depth-label').textContent = comms ? 'Foot depth (mm)' : 'Depth (mm)';
  $('plates-field').hidden = $('open-field').hidden = comms;
  $('inner-field').hidden=form.innerOffset.disabled=comms || (!creating && isBay(rack()));
  $('inset-field').hidden = form.inset.disabled = comms;
  $('style-hint').textContent = comms
    ? 'A '+commsWidth+' mm base sits flush with the posts for side cable managers. The fixed 2U base and 1U header are outside the usable height.'
    : 'Outer inset is measured from each frame edge. Inner offset is measured from each outer rail. Enter 0 to omit inner rails.';
  $('error').textContent = '';
}
for (const radio of document.querySelectorAll('[name=rackStyle]')) radio.onchange = showStyle;

function configure(isNew) {
  creating = isNew;
  const values = isNew ? newRack('Rack '+(racks.length+1)) : rack();
  $('title').textContent = isNew ? 'New rack' : 'Edit rack';
  const inputs = $('configure').elements;
  inputs.name.value = values.name;
  inputs.innerOffset.value=innerOffset(values);
  inputs.innerOffset.placeholder='Auto';
  delete inputs.width.dataset.two;
  delete inputs.width.dataset.four;
  for (const [field,[min,max]] of Object.entries(limits)) {
    Object.assign(inputs[field],{min,max,value:values[field]});
  }
  $('grow').hidden = true;
  $('insert-at').value = $('insert-at').max = values.units+1;
  $('insert-fill').selectedIndex=0;
  inputs.units.oninput=()=>{
    $('grow').hidden = creating || inputs.units.valueAsNumber<=values.units;
  };
  const fixed=isBay(values);
  $('configure').querySelector('.styles').hidden=fixed;
  for (const field of Object.keys(limits)) inputs[field].readOnly=fixed;
  inputs.rackStyle.value = values.style;
  inputs.endPlates.checked = !!values.endPlates;
  inputs.openRear.checked = !!values.openRear;
  showStyle();
  if (fixed) {
    $('plates-field').hidden=$('open-field').hidden=true;
    $('style-hint').textContent=odf.name+' bay dimensions are fixed by the distribution frame.';
  }
  $('dialog').showModal();
}

$('configure').onsubmit = event => {
  event.preventDefault();
  const form = event.target.elements;
  const next = {...(creating ? newRack() : rack()),name:form.name.value.trim(),style:!creating && isBay(rack())?'odf':form.rackStyle.value};
  if (!form.innerOffset.disabled && form.innerOffset.value!=='') next.innerOffset=form.innerOffset.valueAsNumber;
  else delete next.innerOffset;
  if (!isComms(next) && form.endPlates.checked) next.endPlates=true;
  else delete next.endPlates;
  if (!isComms(next) && form.openRear.checked) next.openRear = true;
  else delete next.openRear;
  for (const field of Object.keys(limits)) {
    if (!form[field].disabled) next[field] = form[field].valueAsNumber;
  }
  try {
    let location=selected;
    if (!creating && next.units>rack().units) {
      const at=$('insert-at').valueAsNumber;
      next.items=growRack(rack(),next.units,at,$('insert-fill').selectedIndex===1).items;
      if (selected?.u>=at) location=address(selected.u+next.units-rack().units,selected.side);
    }
    validate(next);
    if (!creating) designer.checkRack(rackIds[index],next);
    if (creating) racks.push(next);
    $('dialog').close();
    if (creating) openRack(racks.length-1);
    else {
      apply(next,location);
      orient('iso');
    }
  } catch (error) {
    $('error').textContent = error.message;
  }
};

$('new').onclick = ()=>configure(true);
$('settings').onclick = ()=>configure(false);
$('cancel').onclick = ()=>$('dialog').close();
$('export').onclick = ()=>{
  const file=designer.active()?designer.exportRoom():{version:1,rack:rack()};
  const data = JSON.stringify(file,null,2);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data],{type:'application/json'}));
  a.download = (file.room || file.rack).name+'.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
function importLayout(text) {
  const data = JSON.parse(text);
  if (data?.room) return designer.importRoom(data);
  const layouts = (Array.isArray(data) ? data : [data]).map(readLayout);
  if (!layouts.length) throw Error('No layouts found.');
  for (const layout of layouts) racks.push(layout);
  if (layouts.length===1) openRack(racks.length-1);
  else {
    save();
    showGallery();
  }
}
$('paste-layout').onclick = ()=>{
  $('layout-error').textContent = '';
  $('layout-text').value = '';
  $('layout-dialog').showModal();
};
$('paste-cancel').onclick = ()=>$('layout-dialog').close();
$('paste-form').onsubmit = event=>{
  event.preventDefault();
  try {
    importLayout($('layout-text').value);
    $('layout-text').value = '';
    $('layout-dialog').close();
  } catch (error) {
    $('layout-error').textContent = 'Import failed. '+error.message;
  }
};
$('import').onclick = ()=>$('file').click();
$('file').onchange = async event=>{
  const file = event.target.files[0];
  if (!file) return;
  try {
    importLayout(await file.text());
  } catch (error) {
    notify('Import failed. '+error.message);
  }
  event.target.value = '';
};

for (const [id,device] of Object.entries(devices)) {
  const el = button('',()=>{
    const unit=$('unit');
    const autoPlace=!unit.value || unit.dataset.suggested===unit.value;
    type = id;
    pages.changed();
    for (const card of $('catalog').children) card.setAttribute('aria-pressed',card===el);
    chooseUnit(autoPlace);
  });
  el.dataset.device = id;
  el.setAttribute('aria-pressed',id===type);
  el.innerHTML = '<canvas width="310" height="130" aria-hidden="true"></canvas><span><small></small><strong></strong><small></small></span>';
  const [brand,name,description]=el.lastChild.children;
  brand.textContent=device.brand;
  name.textContent=device.name;
  description.textContent=device.type;
  $('catalog').append(el);
}
$('mount-side').onchange=()=>chooseUnit();
$('unit').oninput=fit;
function place(event) {
  event.preventDefault();
  const adding=event.target.id==='add';
  const u=$(adding?'unit':'destination').valueAsNumber;
  const side=$(adding?'mount-side':'move-side').value;
  try {
    const next=adding ? insert(rack(),type,u,side) : move(rack(),selected,u,side);
    apply(next,address(u,side),reveal);
  } catch (error) { notify(error.message); }
}
$('add').onsubmit=$('move').onsubmit=place;
$('variant').onchange = event=>{
  const item=current(), type=event.target.value;
  if (!item || !variantsFor(devices[item.type]).includes(type)) return;
  try {
    const items=rack().items.map(part=>part===item ? {...part,type} : part);
    apply(validate({...rack(),items}),selected);
  } catch (error) {
    event.target.value=item.type;
    notify(error.message);
  }
};
$('device-label').onchange = event=>{
  const item = current();
  if (!item) return;
  const label = event.target.value.trim();
  if (label===(item.label || '')) {
    event.target.value=label;
    return;
  }
  remember();
  if (label) item.label = label;
  else delete item.label;
  const row = $('contents').querySelector('[aria-pressed=true]');
  row.lastChild.textContent = label || devices[item.type].name;
  event.target.value = label;
  save();
};
$('status-led').onchange = event=>{
  remember();
  current().statusLed = event.target.value;
  save();
  view?.update(rack(),current(),socket);
};
$('battery-lead').onchange=event=>{
  try { apply(setBatteryLead(rack(),selected,event.target.checked),selected); }
  catch (error) {
    event.target.checked=!event.target.checked;
    notify(error.message);
  }
};
$('inspect-lead').onclick=()=>{
  const {battery}=batteryPair(rack(),current());
  selected=address(battery.u,battery.side);
  socket=0;
  render();
  orient('detail');
};
$('second-psu').onchange = event=>apply(setSecondPsu(rack(),selected,event.target.checked),selected);
$('fit-all-psus').onclick = ()=>apply(setSecondPsu(rack(),null,true,current().type),selected);
function removeSelected() {
  const item=current();
  if (!item) return;
  apply(removeDevice(rack(),item));
}
$('remove').onclick=removeSelected;
for (const action of ['undo','redo']) $(action).onclick=()=>restoreEdit(action);
document.addEventListener('keydown',event=>{
  if (document.querySelector('main').hidden || document.querySelector('dialog[open]')) return;
  const action=rackShortcut(event);
  if (!action) return;
  event.preventDefault();
  if (event.repeat) return;
  if (action==='remove') removeSelected();
  else restoreEdit(action);
});
for (const [id,mode] of [['inspect','detail'],['face','face']]) {
  $(id).onclick = ()=>{
    socket = null;
    render();
    orient(mode);
  };
}
for (const el of document.querySelectorAll('[data-view]')) el.onclick = ()=>{
  socket = null;
  render();
  orient(el.dataset.view);
};
function setStyle(mode) {
  appearance=mode;
  for (const el of document.querySelectorAll('[data-style]')) el.setAttribute('aria-pressed',el.dataset.style===mode);
  view?.style(mode);
  pages.changed();
}
for (const el of document.querySelectorAll('[data-style]')) el.onclick=()=>setStyle(el.dataset.style);
$('grid').onchange = event=>{view?.setGrid(event.target.checked);pages.changed();};
$('fit-view').onclick = ()=>view?.fit();
$('camera').onchange = event=>orient(event.target.value);
function setupFullscreen(workspace,button) {
  function fullscreen(active) {
    if (workspace.classList.contains('full-screen')===active) return;
    workspace.classList.toggle('full-screen',active);
    pages.changed();
    button.textContent = active ? 'Exit full screen' : 'Full screen';
    button.setAttribute('aria-pressed',active);
  }
  button.onclick = async ()=>{
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (workspace.classList.contains('full-screen')) fullscreen(false);
    else {
      try { await workspace.requestFullscreen(); }
      catch { fullscreen(true); }
    }
  };
  document.addEventListener('fullscreenchange',()=>fullscreen(document.fullscreenElement===workspace));
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !document.fullscreenElement) fullscreen(false);
  });
  return fullscreen;
}
const rackFull=setupFullscreen(document.querySelector('main .workspace'),$('fullscreen'));
const roomFull=setupFullscreen($('room-stage'),$('room-fullscreen'));

if (storage.workspace) ({racks,rackIds,rooms}=storage.workspace);
document.body.classList.remove('loading');
designer=setupRooms({rooms,rackMap,save,openRack,changed:pages.changed,
  addBays(entries) {
    for (const [id,bay] of entries) {
      rackIds.push(id);
      racks.push(bay);
    }
  }
});
pages.restore();
}
