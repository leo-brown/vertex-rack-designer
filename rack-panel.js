import {$,button,mm,quantity} from './ui.js';
import {devices,variantsFor} from './catalog.js';
import {usedUnits,unitRange} from './rack.js';
import {batteryPair,span,railNames,railSides,sideOf,facing,deviceGap,footMargin,isComms,railDepth,installedDepth} from './mounting.js';

// Rebuild the available choices and keep the previous rail if possible.
function railPicker(id,sides,value) {
  const picker=$(id);
  picker.parentElement.hidden=sides.length===1;
  picker.replaceChildren(...sides.map(side=>new Option(railNames[side],side)));
  picker.value=sides.includes(value) ? value : 'front';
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

// List devices from the top down and show usage for each mounting face.
export function showContents(rack,item,select) {
  const sides=railSides(rack);
  railPicker('mount-side',sides,$('mount-side').value || sideOf(item));
  railPicker('move-side',sides,sideOf(item));
  $('usage').textContent=quantity(rack.items.length,'device');
  $('bar').replaceChildren(...sides.map(side=>usageRow(rack,side)));

  const list=$('contents');
  list.replaceChildren();
  if (!rack.items.length) list.textContent='Choose a device and mounting position to start.';
  // Break ties at the same U using the physical order of the rails.
  const order=part=>sides.indexOf(sideOf(part));
  for (const part of [...rack.items].sort((a,b)=>b.u-a.u || order(a)-order(b))) {
    const row=button(part.label || devices[part.type].name,()=>select(part));
    row.title=devices[part.type].model;
    row.setAttribute('aria-pressed',part===item);
    const tag=document.createElement('span');
    tag.textContent=unitRange(part);
    if (sides.length>1) tag.append(document.createElement('br'),railNames[sideOf(part)]);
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
  if (margin<0) label=isComms(rack)?'Past rear of feet':end==='rear'?'Rear overhang':'Front overhang';
  if (gap<=margin) label='Gap to next chassis';
  $('clearance-label').textContent=label+(depth>device.depth?' incl. lead':'');
  $('clearance').textContent=mm(Math.abs(Math.min(gap,margin)));
}

// Each model supplies its own label colours and cassette count.
export function showCassettes(item,device,onChange) {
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
        onChange(cassettes);
      });
      el.title='Cassette '+(i+1)+' · '+(fitted || 'empty');
      el.setAttribute('aria-label',el.title);
      el.setAttribute('aria-pressed',!!fitted);
      if (fitted) el.style.backgroundColor=device.geometry.labels[fitted];
      return el;
    }));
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
    const name=item.batteryLead ? 'View battery lead' : device.inlet || 'PSU '+(i+1)+' · IEC C14';
    const el=button(name,()=>inspect(i));
    el.setAttribute('aria-pressed',i===socket);
    return el;
  }));
}
