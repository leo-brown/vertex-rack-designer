import {$,metres} from '../ui.js';
import {supportsManager,defaults,assemblyBanks,isDac,powerLead,powerLeads,pairStart,terminations,portKey} from '../core/cables.js';
import {cableDraft} from '../core/cable-draft.js';
import {displayName} from '../core/rack.js';

const colours={
  Black:defaults.power.jacket, White:'#f5f5f5', Blue:defaults.ethernet.jacket,
  Orange:'#ee6622', Red:'#db283e', Yellow:defaults.fibre.jacket, Green:'#22995a',
  Grey:'#8a929c', Purple:'#a377cd', Pink:'#e277ac'
};
const fibreColours={
  'Yellow · OS1 / OS2':colours.Yellow,
  'Orange · OM1 / OM2':colours.Orange,
  'Aqua · OM3 / OM4':'#21bda8',
  'Violet · OM4 (EU)':'#c04b95',
  'Lime · OM5':'#86c83a',
  'Grey · OM1 (EU)':colours.Grey,
  'Black · Outdoor':colours.Black
};
const palettes={
  aoc:{'Light blue':defaults.aoc.jacket,...fibreColours},
  fibre:fibreColours, bundle:fibreColours,
  ethernet:colours, dac10:colours, dac:colours, breakout:colours,
  power:{Black:colours.Black,White:colours.White,Blue:colours.Blue,Orange:colours.Orange,
    Red:colours.Red,Green:colours.Green,Grey:colours.Grey,Yellow:colours.Yellow}
};

// The swatch holds the saved hex value, including colours imported from older layouts.
export function jacketControl(type,current,locked,editable,label) {
  const control=document.createElement('span');
  control.className='jacket-control';
  const select=document.createElement('select');
  const custom=new Option();
  select.setAttribute('aria-label',label);
  const picker=document.createElement('input');
  picker.type='color';
  picker.value=locked??current;
  picker.title='Override jacket colour';
  picker.setAttribute('aria-label',picker.title+' · '+label);
  const options=Object.entries(palettes[type]).filter(([,value])=>!locked || value===locked);
  select.replaceChildren(...options.map(([name,value])=>new Option(name,value)));
  select.disabled=picker.disabled=!!locked || !editable;
  function sync() {
    select.value=picker.value;
    if (select.selectedIndex<0) {
      custom.text='Custom · '+picker.value;
      custom.value=picker.value;
      select.append(custom);
      select.value=picker.value;
    }
  }
  picker.oninput=sync;
  select.oninput=()=>{picker.value=select.value;};
  sync();
  control.append(select,picker);
  return control;
}

// Bind a temporary layout to the device, port and cable controls.
export function editCable(context,original,estimate,picks) {
  const {room,racks,commit,commitRack}=context;
  const draft=cableDraft(context,original,picks);
  const {owner,initial}=draft;
  const dialog=$('connection-dialog'),form=$('connection-form'),info=$('cable-estimate');
  const type=$('cable-type'),mode=$('cable-mode'),length=$('cable-length');
  const lead=$('power-lead'),colour=$('cable-colour');
  lead.replaceChildren(...powerLeads.map((l,i)=>new Option(l.name,String(i))));
  for (const [i,profile] of powerLeads.entries())
    lead.options[i].disabled=profile.outlet==='32A' && !room?.places.some(p=>p.powerId);
  if (initial?.type==='power') lead.value=String(powerLeads.indexOf(powerLead(initial.ends)));
  let stockColour=initial?.type==='power'?initial.jacket.toLowerCase():defaults.power.jacket;
  const tabs=$('aoc-tabs');
  tabs.value=initial?.pullTabs===false?'no':'yes';
  const powerRoute=$('power-route');
  powerRoute.value=initial?.powerRoute??'';
  const manager=$('cable-manager');
  manager.value=initial?.managerSide??'';
  // Keep the routing choices editable even when the selected lead is short.
  function managerOptions(patch,lengths) {
    for (const option of manager.options) {
      const side=option.value;
      const title=side?(side==='left'?'Left manager':'Right manager'):(patch?'Direct':'Automatic');
      const used=lengths?.[side];
      option.disabled=!!lengths && used==null;
      option.text=title+(option.disabled?' · unavailable':used==null?'':' · '+metres(used));
    }
  }
  managerOptions(false);
  // Keep the local patch picker separate. An overhead fibre can use a
  // different side at each rack, or leave either drop on Automatic.
  const drops=['a','b'].map((key,i)=>{
    const id='fibre-manager-'+key;
    let select=$(id);
    if (!select) {
      select=manager.cloneNode(true);
      select.id=id;
      select.options[0].text='Automatic';
      const label=document.createElement('label');
      label.append('Routing (facing the rack)',select);
      $('end-'+key).closest('fieldset').append(label);
    }
    select.value=initial?.ends[i]?.managerSide??'';
    return select;
  });
  const diameter=$('cable-diameter');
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
  let jacket;
  diameter.value=initial?.diameter??defaults.fibre.diameter;

  // Preserve a custom length while switching media, otherwise use the stock length.
  let customLength=!!original;
  function showFields(current=defaults[type.value].jacket) {
    const power=type.value==='power';
    mode.parentElement.hidden=type.value!=='fibre';
    lead.parentElement.hidden=!power;
    tabs.parentElement.hidden=type.value!=='aoc';
    const control=jacketControl(type.value,power?stockColour:current,
      power?powerLeads[lead.value].jacket:null,true,'Jacket colour');
    colour.replaceChildren('Jacket colour',control);
    jacket=control.querySelector('input');
    for (const [i,legend] of form.querySelectorAll('legend').entries())
      legend.textContent=type.value==='breakout'?(i?'End B · Four consecutive SFP ports':'End A · QSFP+'):power?(i?'End B · Device input':'End A · Power outlet'):(i?'End B':'End A');
  }

  // Keep a selection across field changes only while it remains compatible.
  function populate(i,opening=false,resetEnd=false) {
    const f=fields[i];
    const options=draft.available(i,{type:type.value,mode:mode.value,lead:powerLeads[lead.value]},fields[1-i].choice);
    const target=opening?initial?.ends[i]:null;
    // Both halves of a panel adaptor pick its duplex address. Retain the
    // actual socket until the user explicitly selects a different one.
    const optical=type.value==='fibre';
    if (opening || resetEnd) f.exact=target;
    const desired=optical && f.exact && mode.value==='duplex'?pairStart(f.exact):f.exact;
    const key=desired?portKey(desired):f.port.value;
    const selected=options.find(p=>portKey(p.end)===key);
    const wanted=opening?selected?.deviceKey:f.device.value;
    const devices=new Map(options.map(p=>[p.deviceKey,p]));
    const prompt=type.value==='bundle'?(i?'Rack module':'Outgoing tray'):'Choose a device';
    f.device.replaceChildren(new Option(devices.size?prompt:'No compatible free ports',''));
    const groups=new Map();
    for (const [value,p] of devices) {
      const name=p.rackName??displayName(racks.get(p.rackId));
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
    // A single free IEC port needs no second selection, e.g. the UPS C19.
    f.choice=type.value==='power' && bank.length===1?bank[0]:bank.find(p=>portKey(p.end)===key);
    f.port.value=f.choice?portKey(f.choice.end):'';
    if (optical && resetEnd) f.exact=f.choice?.end;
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
    if (type.value==='power' && chosen.some(p=>!p)) {
      const {outlet,inlet}=powerLeads[lead.value];
      throw Error('Choose a free '+outlet+' outlet and a '+inlet+' input on another device.');
    }
    if (type.value==='aoc' && chosen.some(p=>!p)) throw Error('Choose a free SFP28 port on each device.');
    if (isDac(type.value) && chosen.some(p=>!p)) throw Error(type.value==='breakout'?
      'Choose a QSFP+ port and four free consecutive SFP+ or SFP28 ports.':'Choose two free '+assemblyBanks[type.value][0][0]+' ports.');
    if (chosen.some(p=>!p)) throw Error(type.value==='bundle'?
      'Choose a fitted Outgoing tray and a rack module. Both ends are bare splices.':
      type.value==='fibre'?'Choose two free fibre ports.':
      'Choose two free Ethernet ports.');
    // Use the rack length for a local patch picked from the room.
    if (room && !customLength && ['fibre','ethernet','aoc'].includes(type.value))
      length.value=chosen[0].rackId===chosen[1].rackId?1:7;
    const cable={type:type.value,length:Math.round(length.valueAsNumber*1000),
      jacket:jacket.value,diameter:diameter.valueAsNumber};
    if (!powerRoute.parentElement.hidden && powerRoute.value) cable.powerRoute=powerRoute.value;
    if (!manager.parentElement.hidden && manager.value) cable.managerSide=manager.value;
    if (cable.type==='fibre') cable.mode=mode.value;
    if (cable.type==='aoc' && tabs.value==='no') cable.pullTabs=false;
    return draft.preview(chosen,cable,fields.map(f=>f.end.value),
      drops.map(d=>d.parentElement.hidden?'':d.value));
  }

  // Validate against the same routes that will be drawn after saving.
  function preview() {
    // A captive plug fits the same outlet without a separate extension.
    const captive=fields[1].choice?.captive;
    for (const [i,profile] of powerLeads.entries())
      lead.options[i].text=captive && lead.selectedIndex===i?profile.inlet+' · captive lead':profile.name;
    const [a,b]=fields.map(f=>f.choice);
    const interRack=room && type.value==='power' && a && b && a.rackId!==b.rackId && a.end.bank!=='32A';
    powerRoute.parentElement.hidden=!interRack;
    powerRoute.querySelector('[value="underfloor"]').disabled=powerLeads[lead.value].outlet!=='C19';
    if (powerRoute.selectedOptions[0]?.disabled) powerRoute.value='';
    const patch=supportsManager(type.value) && (!room || (a && b && a.rackId===b.rackId));
    for (const drop of drops)
      drop.parentElement.hidden=!(room && a && b && !patch && type.value==='fibre');
    manager.parentElement.hidden=!patch && !['aoc','bundle'].includes(type.value);
    managerOptions(patch);
    if (manager.parentElement.hidden) manager.value='';
    try {
      const result=candidate();
      const {route,lengths}=result;
      if (patch) managerOptions(true,lengths);
      info.textContent=(captive?'Direct captive lead · ':'')+(route.via?route.via+' · ':'')+estimate(route);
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
    if (type.value==='power' && colour.contains(field)) stockColour=jacket.value;
    if (field===lead) showFields();
    if (field===type) {
      if (!customLength) length.value=(defaults[type.value].length??(room?7000:1000))/1000;
      diameter.value=defaults[type.value].diameter;
      showFields();
    }
    if (field===type || field===mode || field===lead) {
      fields[1].choice=null;
      populate(0,false,field===type);
      populate(1,false,field===type);
    }
    for (const [i,f] of fields.entries()) {
      if (field!==f.port && field!==f.device) continue;
      populate(i,false,true);
      if (!i || type.value==='power' || Object.hasOwn(assemblyBanks,type.value)) populate(1-i);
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
  showFields(initial?.jacket);
  populate(0,true);
  populate(1,true);
  // When starting at an inlet, remove its own device from the source list.
  if (fields[1].choice?.type==='power') populate(0);
  preview();
  dialog.showModal();
}
