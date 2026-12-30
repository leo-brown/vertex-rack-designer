import {$} from '../ui.js';
import {connectionPorts,forMode} from '../core/ports.js';
import {cableSpec,defaults,powerLeads,powerLead,terminations,portKey,socketKeys,readCables} from '../core/cables.js';
import {roomRoutes,rackRoutes} from '../core/routes.js';
import {linkedIds} from '../core/room.js';
import {displayName} from '../core/rack.js';

// Present the stock jacket colours by name, including in the connections table.
const jackets={Black:'#23262c',White:'#f5f5f5',Blue:'#3275cd',Orange:'#ee6622',Red:'#db283e'};
export function powerColours(select,profile,current) {
  if (profile.jacket) current=profile.jacket;
  const options=Object.entries(jackets)
    .filter(([,value])=>!profile.jacket || profile.jacket===value)
    .map(([name,value])=>new Option(name,value));
  if (!Object.values(jackets).includes(current)) options.push(new Option(current,current));
  select.replaceChildren(...options);
  select.value=current;
  select.disabled=!!profile.jacket;
}

// Collect sockets across the two scopes without assigning IDs to saved items.
// A rack may occur in several room designs which share its local patch cords.
function inventory(racks,projects,rooms,room,original) {
  const occupied=new Set(),ids=new Map(),ports=[];
  function mark(cable,rack) {
    if (cable===original) return;
    const spec=cableSpec(cable);
    for (const end of spec.ends) for (const key of socketKeys({...end,rack:rack??end.rack},spec.mode))
      occupied.add(key);
  }
  for (const layout of room?[room]:rooms) for (const c of layout.cables??[]) mark(c);
  for (const rackId of projects) {
    const rack=racks.get(rackId);
    for (const c of rack.cables??[]) mark(c,rackId);
    for (const port of connectionPorts(rack,room?rackId:undefined)) {
      if (!port.end.device) {
        if (!ids.has(port.item)) ids.set(port.item,crypto.randomUUID());
        port.end.device=ids.get(port.item);
      }
      port.rackId=rackId;
      port.deviceKey=JSON.stringify([rackId,port.end.device]);
      ports.push(port);
    }
  }
  return {ports,occupied,ids};
}

// Keep the two endpoint pickers small even in rooms with thousands of fibres.
export function editCable({room,id,racks,rooms,commit},original,estimate) {
  const owner=room||racks.get(id),saved=original && cableSpec(original);
  const projects=room?room.places.flatMap(linkedIds):[id];
  const {ports,occupied,ids}=inventory(racks,projects,rooms,room,original);
  const dialog=$('connection-dialog'),form=$('connection-form'),info=$('cable-estimate');
  const type=$('cable-type'),mode=$('cable-mode'),length=$('cable-length');
  const lead=$('power-lead'),colour=$('power-colour');
  lead.replaceChildren(...powerLeads.map((l,i)=>new Option(l.name,String(i))));
  if (saved?.type==='power') lead.value=String(powerLeads.indexOf(powerLead(saved.ends)));
  let stockColour=saved?.type==='power'?saved.jacket.toLowerCase():defaults.power.jacket;
  const manager=$('cable-manager');
  manager.value=saved?.managerSide??'';
  const jacket=$('cable-colour'),diameter=$('cable-diameter');
  const fields=['a','b'].map(k=>({device:$('device-'+k),port:$('cable-'+k),end:$('end-'+k)}));
  const outgoing=new Set(room?.places.filter(p=>p.odf).map(p=>p.bays[1]));
  $('cable-heading').textContent=original?'Edit cable':'Add cable';
  $('cable-remove').hidden=!original;
  $('cable-remove').onclick=()=>{
    commit({...owner,cables:owner.cables.filter(c=>c!==original)},new Map());
    dialog.close();
  };
  $('cable-cancel').onclick=()=>dialog.close();
  const bundle=type.querySelector('[value="bundle"]');
  bundle.hidden=bundle.disabled=!room;
  type.value=saved?.type??'fibre';
  mode.value=saved?.mode??'duplex';
  length.value=(saved?.length??(room?7000:1000))/1000;
  jacket.value=saved?.jacket??defaults.fibre.jacket;
  diameter.value=saved?.diameter??defaults.fibre.diameter;

  // Preserve a custom length while switching media, otherwise use the stock length.
  let customLength=!!original;
  function showFields() {
    const power=type.value==='power';
    mode.parentElement.hidden=type.value!=='fibre';
    lead.parentElement.hidden=colour.parentElement.hidden=!power;
    jacket.parentElement.hidden=power;
    if (power) powerColours(colour,powerLeads[lead.value],stockColour);
    for (const [i,legend] of form.querySelectorAll('legend').entries())
      legend.textContent=power?(i?'Device input':'Power outlet'):(i?'End B':'End A');
  }

  // A duplex occupies both panel sockets but only one pluggable optical cage.
  function available(i) {
    const a=fields[0].choice;
    const count=type.value==='fibre'?mode.value:undefined;
    return ports.filter(p=>{
      if (p.type!==type.value) return false;
      if (type.value==='power') {
        const profile=powerLeads[lead.value];
        if (p.end.bank!==(i?profile.inlet:profile.outlet) || (i && a?.item===p.item)) return false;
      }
      if (type.value==='bundle' && (i?p.role!=='modular':p.role!=='cassette' || !outgoing.has(p.rackId))) return false;
      if (i && a && (room?a.rackId===p.rackId:portKey(a.end)===portKey(p.end))) return false;
      return !socketKeys({...p.end,rack:p.rackId},count).some(key=>occupied.has(key));
    }).map(p=>forMode(p,count)).filter(Boolean);
  }

  // Rebuild only the affected end. Keep a selection when it remains compatible.
  function populate(i,initial=false,resetEnd=false) {
    const f=fields[i],options=available(i);
    const target=initial?saved?.ends[i]:null;
    const key=target?portKey(target):f.port.value;
    const selected=options.find(p=>portKey(p.end)===key);
    const wanted=initial?selected?.deviceKey:f.device.value;
    const devices=new Map(options.map(p=>[p.deviceKey,p]));
    const prompt=type.value==='bundle'?(i?'Rack module':'Outgoing tray'):'Choose a device';
    f.device.replaceChildren(new Option(devices.size?prompt:'No compatible free ports',''));
    const groups=new Map();
    for (const [value,p] of devices) {
      const name=displayName(racks.get(p.rackId));
      if (!groups.has(p.rackId)) {
        const group=document.createElement('optgroup');
        group.label=name;
        groups.set(p.rackId,group);
        f.device.append(group);
      }
      groups.get(p.rackId).append(new Option((room?name+' · ':'')+p.device,value));
    }
    f.device.value=devices.has(wanted)?wanted:'';
    const bank=options.filter(p=>p.deviceKey===f.device.value);
    f.port.replaceChildren(new Option('Choose a port',''),...bank.map(p=>new Option(p.label,portKey(p.end))));
    f.port.disabled=!bank.length;
    f.choice=bank.find(p=>portKey(p.end)===key);
    f.port.value=f.choice?key:'';
    const optical=type.value==='fibre';
    f.end.parentElement.hidden=!optical;
    const fixed=f.choice?.fixed;
    const previous=initial?target?.termination:resetEnd?null:f.end.value;
    f.end.replaceChildren(...terminations.map(t=>new Option(t,t)));
    f.end.value=fixed || previous || f.choice?.defaultEnd || 'LC/UPC';
    f.end.disabled=!!fixed || !f.choice;
    f.end.title=fixed?'Fixed panel adaptor':'Select the connector and polish for this end';
  }

  // Preview temporary copies. Cancel must not create device IDs or change layouts.
  function candidate() {
    const chosen=fields.map(f=>f.choice);
    if (chosen.some(p=>!p)) throw Error(type.value==='bundle'?
      'Choose a fitted Outgoing tray and a rack module. Both ends are bare splices.':
      room?'Choose a free port in each of two racks or ODF bays.':'Choose two free ports in this rack.');
    const pending=new Map(chosen.filter(p=>ids.has(p.item)).map(p=>[p.item,p.end.device]));
    const cable={type:type.value,length:Math.round(length.valueAsNumber*1000),
      jacket:type.value==='power'?colour.value:jacket.value,diameter:diameter.valueAsNumber,ends:chosen.map(p=>({...p.end}))};
    if (original?.guid) cable.guid=original.guid;
    if (cable.type==='bundle' && manager.value) cable.managerSide=manager.value;
    if (cable.type==='fibre') {
      cable.mode=mode.value;
      cable.ends.forEach((end,i)=>{end.termination=fields[i].end.value;});
    }
    // Keep the edited row in place when returning to the connections table.
    const cables=original?owner.cables.map(c=>c===original?cable:c):[...(owner.cables??[]),cable];
    readCables(cables,room?key=>key:undefined);
    const preview=new Map(racks);
    for (const key of new Set(chosen.map(p=>p.rackId))) {
      const rack=racks.get(key);
      const items=rack.items.map(item=>pending.has(item)?{...item,deviceId:pending.get(item)}:item);
      preview.set(key,{...rack,items});
    }
    const next={...(room||preview.get(id)),cables};
    if (!room) preview.set(id,next);
    const routes=room?roomRoutes(next,preview):rackRoutes(id,preview,[]);
    const route=routes.find(r=>r.cable===cable);
    if (route.error) throw Error(route.error);
    return {next,pending,route};
  }

  // Validate against the same routes that will be drawn after saving.
  function preview() {
    manager.parentElement.hidden=type.value!=='bundle';
    try {
      const result=candidate();
      const {route}=result;
      info.textContent=(route.via?route.via+' · ':'')+estimate(route);
      info.className=route.spare<0?'short':'';
      $('cable-save').disabled=false;
      return result;
    } catch (error) {
      info.textContent=error.message;
      info.className='short';
      $('cable-save').disabled=true;
    }
  }
  form.oninput=event=>{
    const field=event.target;
    if (field===length) customLength=true;
    if (field===colour) stockColour=colour.value;
    if (field===lead) showFields();
    if (field===type) {
      if (!customLength) length.value=(defaults[type.value].length??(room?7000:1000))/1000;
      diameter.value=defaults[type.value].diameter;
      jacket.value=defaults[type.value].jacket;
      showFields();
    }
    if (field===type || field===mode || field===lead) {
      populate(0,false,field===type);
      populate(1,false,field===type);
    }
    for (const [i,f] of fields.entries()) {
      if (field!==f.port && field!==f.device) continue;
      populate(i,false,true);
      if (!i) populate(1);
    }
    preview();
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const result=preview();
    if (!result) return;
    try { commit(result.next,result.pending);dialog.close(); }
    catch (error) { info.textContent=error.message; }
  };
  showFields();
  populate(0,true);populate(1,true);
  preview();
  dialog.showModal();
}
