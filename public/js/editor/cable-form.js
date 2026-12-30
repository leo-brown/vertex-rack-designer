import {$} from '../ui.js';
import {defaults,powerLead,powerLeads,terminations,portKey} from '../core/cables.js';
import {cableDraft} from '../core/cable-draft.js';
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

// Bind a temporary layout to the device, port and cable controls.
export function editCable(context,original,estimate,picks) {
  const {room,racks,commit,commitRack}=context;
  const draft=cableDraft(context,original,picks);
  const {owner,initial}=draft;
  const dialog=$('connection-dialog'),form=$('connection-form'),info=$('cable-estimate');
  const type=$('cable-type'),mode=$('cable-mode'),length=$('cable-length');
  const lead=$('power-lead'),colour=$('power-colour');
  lead.replaceChildren(...powerLeads.map((l,i)=>new Option(l.name,String(i))));
  if (initial?.type==='power') lead.value=String(powerLeads.indexOf(powerLead(initial.ends)));
  let stockColour=initial?.type==='power'?initial.jacket.toLowerCase():defaults.power.jacket;
  const manager=$('cable-manager');
  manager.value=initial?.managerSide??'';
  const jacket=$('cable-colour'),diameter=$('cable-diameter');
  const fields=['a','b'].map(k=>({device:$('device-'+k),port:$('cable-'+k),end:$('end-'+k)}));
  $('cable-heading').textContent=original?'Edit cable':'Add cable';
  $('cable-remove').hidden=!original;
  $('cable-remove').onclick=()=>{
    commit({...owner,cables:owner.cables.filter(c=>c!==original)},new Map());
    dialog.close();
  };
  $('cable-cancel').onclick=()=>dialog.close();
  const bundle=type.querySelector('[value="bundle"]');
  bundle.hidden=bundle.disabled=!room;
  type.value=initial?.type??'fibre';
  mode.value=initial?.mode??'duplex';
  length.value=(initial?.length??(room?7000:1000))/1000;
  jacket.value=initial?.type==='power'?defaults.fibre.jacket:initial?.jacket??defaults.fibre.jacket;
  diameter.value=initial?.diameter??defaults.fibre.diameter;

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

  // Keep a selection across field changes only while it remains compatible.
  function populate(i,opening=false,resetEnd=false) {
    const f=fields[i];
    const options=draft.available(i,{type:type.value,mode:mode.value,lead:powerLeads[lead.value]},fields[0].choice);
    const target=opening?initial?.ends[i]:null;
    const key=target?portKey(target):f.port.value;
    const selected=options.find(p=>portKey(p.end)===key);
    const wanted=opening?selected?.deviceKey:f.device.value;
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
    const previous=opening?target?.termination:resetEnd?null:f.end.value;
    f.end.replaceChildren(...terminations.map(t=>new Option(t,t)));
    f.end.value=fixed || previous || f.choice?.defaultEnd || 'LC/UPC';
    f.end.disabled=!!fixed || !f.choice;
    f.end.title=fixed?'Fixed panel adaptor':'Select the connector and polish for this end';
  }

  // Convert metres to millimetres at the form boundary.
  function candidate() {
    const chosen=fields.map(f=>f.choice);
    if (chosen.some(p=>!p)) throw Error(type.value==='bundle'?
      'Choose a fitted Outgoing tray and a rack module. Both ends are bare splices.':
      draft.allowLocal(type.value)?'Choose a free outlet and compatible device input.':
      room?'Choose a free port in each of two racks or ODF bays.':'Choose two free ports in this rack.');
    const cable={type:type.value,length:Math.round(length.valueAsNumber*1000),
      jacket:type.value==='power'?colour.value:jacket.value,diameter:diameter.valueAsNumber};
    if (cable.type==='bundle' && manager.value) cable.managerSide=manager.value;
    if (cable.type==='fibre') cable.mode=mode.value;
    return draft.preview(chosen,cable,fields.map(f=>f.end.value));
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
    try {
      if (result.local) commitRack(result.rackId,result.next);
      else commit(result.next,result.pending);
      dialog.close();
    } catch (error) { info.textContent=error.message; }
  };
  showFields();
  populate(0,true);populate(1,true);
  preview();
  dialog.showModal();
}
