import {adaptorName} from '../core/cassettes.js';
import {$,button,mm,quantity} from '../ui.js';
import {devices,variantsFor} from '../core/catalog.js';
import {usedUnits,unitRange} from '../core/rack.js';
import {batteryPair,span,railNames,railSides,sideOf,orientationOf,isBay,facing,deviceGap,footMargin,isComms,railDepth,installedDepth} from '../core/mounting.js';

// Rebuild the available choices and keep the previous rail if possible.
function railPicker(id,sides,value) {
  const picker=$(id);
  picker.parentElement.hidden=sides.length===1;
  if (picker.length!==sides.length || sides.some((side,i)=>picker.options[i].value!==side))
    picker.replaceChildren(...sides.map(side=>new Option(railNames[side],side)));
  picker.value=sides.includes(value) ? value : 'front';
}

// Group by the model family so new catalogue entries appear automatically.
export function groupCatalogue(picker) {
  const groups=[
    ['Spacers & cable management',['blank','brush','breakout']],
    ['Network devices',['network']],
    ['Patch panels & fibre',['coupler','modular','cassette','patch']],
    ['Power',['power','pdu']],
    ['Servers & storage',['server','storage']],
    ['Other',null]
  ];
  const remaining=new Map(Object.entries(devices));
  for (const [name,kinds] of groups) {
    const group=document.createElement('optgroup');
    group.label=name;
    for (const [id,device] of remaining) {
      if (kinds && !kinds.includes(device.geometry.kind)) continue;
      group.append(new Option(device.name+' · '+device.units+'U',id));
      remaining.delete(id);
    }
    if (group.childElementCount) picker.append(group);
  }
}

// Measure occupancy independently for each rail pair.
function usageRow(rack,side) {
  const count=usedUnits(rack,side);
  const row=document.createElement('div');
  const bar=document.createElement('span');
  bar.style.setProperty('--used',100*count/rack.units+'%');
  row.append(railNames[side],bar,count+' / '+rack.units+' U');
  return row;
}

// Layout edits replace the rack. Selection alone only changes two buttons.
let contents;

// List devices from the top down and show usage for each mounting face.
export function showContents(rack,item,select) {
  const sides=railSides(rack);
  railPicker('mount-side',sides,$('mount-side').value || sideOf(item));
  railPicker('move-side',sides,sideOf(item));
  railPicker('slot-side',sides,$('mount-side').value);
  for (const prefix of ['mount','move','slot'])
    $(prefix+'-orientation').parentElement.hidden=isBay(rack);
  if (isBay(rack)) $('mount-orientation').value='front';
  const orientation=$('move-orientation');
  orientation.value=orientationOf(item);
  if (item?.orientation) orientation.dataset.manual='true';
  else delete orientation.dataset.manual;
  if (contents?.rack===rack && contents.select===select) {
    contents.rows.get(contents.item)?.setAttribute('aria-pressed','false');
    contents.rows.get(item)?.setAttribute('aria-pressed','true');
    contents.item=item;
    return;
  }
  contents={rack,item,select,rows:new Map()};
  $('usage').textContent=quantity(rack.items.length,'device');
  $('bar').replaceChildren(...sides.map(side=>usageRow(rack,side)));

  const list=$('contents');
  list.replaceChildren();
  if (!rack.items.length) list.textContent='Choose a device and mounting position to start.';
  // Break ties at the same U using the physical order of the rails.
  const order=part=>sides.indexOf(sideOf(part));
  for (const part of [...rack.items].sort((a,b)=>b.u-a.u || order(a)-order(b))) {
    const row=button(part.label || devices[part.type].name,()=>select(part));
    contents.rows.set(part,row);
    row.title=devices[part.type].model;
    row.setAttribute('aria-pressed',part===item);
    const tag=document.createElement('span');
    tag.textContent=unitRange(part);
    if (sides.length>1) tag.append(document.createElement('br'),railNames[sideOf(part)]);
    if (part.orientation) tag.append(document.createElement('br'),'Faces '+orientationOf(part));
    row.prepend(tag);
    list.append(row);
  }
}

// Report the first obstruction behind a chassis, or its projection beyond
// the frame. The back of a rear-mounted chassis points towards the aisle.
export function showClearance(rack,item) {
  const device=devices[item.type];
  const end=facing(item)>0 ? 'rear' : 'front';
  const gap=deviceGap(rack,item);
  const open=isComms(rack) || rack.openRear;
  const depth=installedDepth(rack,item);
  const margin=open ? footMargin(rack,{depth},item) : railDepth(rack,item)-depth;
  let label='To '+end+(isComms(rack)?' of feet':open?' of frame':' rails');
  if (margin<0) label=isComms(rack)?'Past '+end+' of feet':end==='rear'?'Rear overhang':'Front overhang';
  if (gap<=margin) label='Gap to next chassis';
  $('clearance-label').textContent=label+(depth>device.depth?' incl. lead':'')+(item.railExtension?' · '+mm(item.railExtension)+' extension':'');
  $('clearance').textContent=mm(Math.abs(Math.min(gap,margin)));
}

// Draw a compact physical overview and edit all trays in one undoable change.
export function showCassettes(item,device,onChange,openTray) {
  const cassette=device.geometry.kind==='cassette';
  $('cassette-editor').hidden=!cassette;
  if (!cassette) return;
  const slots=item.cassettes ?? Array(device.geometry.levels).fill(null);
  const edit=index=>editTrays(item,device,slots,index,onChange);
  $('cassette-total').textContent=slots.filter(Boolean).length+' / '+slots.length;
  $('edit-trays').onclick=()=>edit();
  $('cassette-slots').replaceChildren(...slots.map((fitted,i)=>{
    const tag=item.trayLabels?.[i];
    const el=button(String(i+1),()=>fitted?openTray(i):edit(i));
    el.title=['Cassette '+(i+1),tag?.code,tag?.service,fitted?adaptorName(device.geometry,fitted):'empty'].filter(Boolean).join(' · ');
    el.setAttribute('aria-label',el.title);
    if (fitted) el.style.borderBottom='5px solid '+(tag?.colour??device.geometry.labels[fitted]);
    return el;
  }));
}

// Preserve slot addresses, independent of the order shown to the operator.
function editTrays(item,device,slots,index,onChange) {
  const dialog=$('tray-dialog'),body=$('tray-rows');
  $('tray-chassis').textContent=device.name+' · U'+item.u;
  body.replaceChildren();
  const rows=slots.map((fitted,i)=>{
    const tag=item.trayLabels?.[i];
    const row=body.insertRow(0);
    row.insertCell().textContent=i+1;
    const fit=document.createElement('select');
    fit.add(new Option('Empty',''));
    for (const name of Object.keys(device.geometry.labels))
      fit.add(new Option(adaptorName(device.geometry,name),name));
    fit.value=fitted??'';
    const [code,service,colour]=Array.from({length:3},()=>document.createElement('input'));
    code.maxLength=16;
    service.maxLength=32;
    code.value=tag?.code??'';
    service.value=tag?.service??'';
    colour.type='color';
    colour.value=tag?.colour??device.geometry.labels[fitted]??'#eff1f0';
    [fit,code,service,colour].forEach((field,n)=>{
      field.setAttribute('aria-label','Slot '+(i+1)+' '+['adaptors','label','service','colour'][n]);
      row.insertCell().append(field);
    });
    let custom=!!tag;
    colour.oninput=()=>{custom=true;};
    fit.onchange=()=>{
      code.disabled=service.disabled=colour.disabled=!fit.value;
      if (fit.value && !custom) colour.value=device.geometry.labels[fit.value];
    };
    fit.onchange();
    return {fit,code,service,colour};
  });
  $('tray-cancel').onclick=()=>dialog.close();
  $('tray-form').onsubmit=event=>{
    event.preventDefault();
    const updated={...item,cassettes:rows.map(r=>r.fit.value||null)};
    updated.trayLabels=rows.map(({fit,code,service,colour},i)=>{
      const old=item.trayLabels?.[i];
      const preserve=old && fit.value===slots[i] && (old.format || old.fibres);
      if (!fit.value || (!preserve && !code.value.trim() && !service.value.trim() && colour.value===device.geometry.labels[fit.value])) return null;
      return {...(preserve?old:{}),code:code.value.trim(),service:service.value.trim(),colour:colour.value};
    });
    if (!updated.trayLabels.some(Boolean)) delete updated.trayLabels;
    onChange(updated);
    dialog.close();
  };
  dialog.showModal();
  if (index!==undefined) {
    const {fit,code}=rows[index];
    (code.disabled?fit:code).focus();
  }
}

// Render the selected model and restrict variants to its catalogue family.
export function showDevice(r,item,device) {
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
  $('depth').textContent = mm(device.depth);
  $('mount-warning').textContent = device.mountWarning ?? '';
  $('mount-warning').hidden = !device.fourPost || !isComms(r);
  showClearance(r,item);
  $('destination').max = r.units-span(item.type)+1;
  $('move-label').textContent = span(item.type)===1 ? 'Position' : 'Bottom U';
  $('destination').value = item.u;
  $('spec').hidden = !device.source;
  if (device.source) $('spec').href = device.source;
  else $('spec').removeAttribute('href');
}

// Keep optional accessories separate from the physical inlet selector.
export function showPower(r,item,device,socket,inspect) {
  $('power-title').textContent=device.socketFace==='front' ? 'Front power' : 'Rear power';
  $('power-panel').hidden = $('power').hidden = !device.sockets.length;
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
    const name=item.batteryLead ? 'View battery lead' : device.inlet || 'PSU '+(i+1)+' · IEC C14';
    const el=button(name,()=>inspect(i));
    el.setAttribute('aria-pressed',i===socket);
    return el;
  }));
}
