import {devices} from './catalog.js';
import {usedUnits,unitRange} from './rack.js';
import {railNames,railSides,sideOf,facing,deviceGap,footMargin,isComms,railDepth,installedDepth} from './mounting.js';

const $=id=>document.getElementById(id);

function railPicker(id,sides,value) {
  const picker=$(id);
  picker.parentElement.hidden=sides.length===1;
  picker.replaceChildren(...sides.map(side=>new Option(railNames[side],side)));
  picker.value=sides.includes(value) ? value : 'front';
}

function usageRow(rack,side) {
  const count=usedUnits(rack,side);
  const row=document.createElement('div');
  const bar=document.createElement('span');
  bar.style.setProperty('--used',100*count/rack.units+'%');
  row.append(railNames[side],bar,count+' / '+rack.units+' U');
  return row;
}

export function showContents(rack,item,select) {
  const sides=railSides(rack);
  railPicker('mount-side',sides,$('mount-side').value || sideOf(item));
  railPicker('move-side',sides,sideOf(item));
  $('usage').textContent=rack.items.length+(rack.items.length===1?' device':' devices');
  $('bar').replaceChildren(...sides.map(side=>usageRow(rack,side)));

  const list=$('contents');
  list.replaceChildren();
  if (!rack.items.length) list.textContent='Choose a device and mounting position to start.';
  const order=part=>sides.indexOf(sideOf(part));
  for (const part of [...rack.items].sort((a,b)=>b.u-a.u || order(a)-order(b))) {
    const row=document.createElement('button');
    row.type='button';
    row.onclick=()=>select(part);
    row.title=devices[part.type].model;
    row.setAttribute('aria-pressed',part===item);
    const tag=document.createElement('span');
    tag.textContent=unitRange(part);
    if (sides.length>1) tag.append(document.createElement('br'),railNames[sideOf(part)]);
    row.append(tag,part.label || devices[part.type].name);
    list.append(row);
  }
}

// Report the first obstruction behind a chassis, or its projection beyond
// the frame. The back of a rear-mounted chassis points towards the aisle.
export function showClearance(rack,item,mm) {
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
