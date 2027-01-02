import {$,button,quantity,setPressed} from './ui.js';
import {setFibreNote,setFibreService,fibreNoteLimit} from './core/rack.js';
import {metroView} from './metro.js';
import {moduleName} from './core/metro.js';
import {fibreMap,servedStreets} from './core/fibre-map.js';

// Make compact module codes and port numbers searchable with or without spaces.
const normalise=value=>value.toLowerCase().replace(/\s*[-–]\s*/g,'-').replace(/(pon|f)\s+(\d)/g,'$1$2');
const shortCode=code=>code?.replace(/\s*[-–]\s*/g,'-');
const describe=p=>[p.rackName,p.device,p.label].join(' · ');

// Keep socket numbers separate from the end device's own port number.
function columns(row) {
  const {incoming,via,destination,node,status}=row;
  const out=via.find(p=>p.tray),panel=via.find(p=>!p.tray);
  const module=panel && deviceModule(panel);
  const code=shortCode(out?.tag?.code)||out?.tray;
  return [node,incoming.tray+' / '+incoming.number,
    out && [code,out.face && out.tag?.code?out.face.replace('Tray ',''):null].filter(Boolean).join(' · '),
    out?.number,panel?.rackName,module,panel?.number,
    destination?.deviceName||status,destination?.label];
}

// The first part of the catalogue label is the fitted module's physical bay.
function deviceModule(port) {
  return 'U'+port.item.u+' · '+moduleName(port);
}

// A disclosure shows every intermediate port, even for a longer patch chain.
function appendRow(body,row,edit,editService) {
  const tr=body.insertRow(),id='F'+row.number;
  tr.dataset.status=row.status;
  const toggle=button(id,()=>{
    const open=toggle.getAttribute('aria-expanded')==='true';
    toggle.setAttribute('aria-expanded',String(!open));
    if (open) return tr.nextElementSibling.remove();
    const detail=body.insertRow(tr.sectionRowIndex+1);
    detail.className='fibre-detail';
    const cell=detail.insertCell();
    cell.colSpan=tr.cells.length;
    const steps=document.createElement('ol');
    for (const p of [row.incoming,...row.via,row.destination].filter(Boolean)) {
      const step=document.createElement('li');
      step.textContent=describe(p);
      steps.append(step);
    }
    cell.append(steps);
    const streets=servedStreets(row.destination);
    if (streets.length) cell.append('Streets served · '+streets.join(', '));
    if (edit) {
      const evidence=document.createElement('section'),note=document.createElement('p');
      evidence.className='fibre-evidence';
      note.textContent=row.note;
      evidence.append(button(row.serviceId?'Edit service ID':'Add service ID',editService));
      evidence.append(button(row.note?'Edit evidence':'Add evidence',edit));
      if (row.note) evidence.append(note);
      cell.append(evidence);
    }
  });
  toggle.setAttribute('aria-expanded','false');
  toggle.title='Show full route for '+id;
  tr.insertCell().append(toggle);
  for (const value of columns(row)) tr.insertCell().textContent=value??'';
  if (row.serviceId && editService) {
    const badge=button('#'+row.serviceId,editService);
    badge.className='evidence-badge';
    badge.title='Edit service ID';
    tr.cells[1].append(badge);
  }
  if (row.note && edit) {
    const badge=button('Evidence',()=>toggle.click());
    badge.className='evidence-badge';
    badge.title=row.note;
    tr.cells[1].append(badge);
  }
  return toggle;
}

export const isFibreView=mode=>mode==='fibres' || mode==='metro';

// Share the incoming cable picker, route index and search semantics between
// the table and diagram. Neither view changes the room's physical patches.
export function fibreTable(commitRack) {
  const root=$('fibre-map'),list=$('fibre-cables'),picker=$('fibre-picker');
  const search=$('fibre-search'),status=$('fibre-status'),body=$('fibre-rows'),empty=$('fibre-empty');
  let project,selected,preferred,groups=[],rows=[],map=false;
  const metro=metroView(select,({group,row})=>{
    preferred=group.id;
    status.value='';
    search.value='F'+row.number;
    document.querySelector('[data-room="fibres"]').click();
  });

  if (commitRack) search.placeholder='Find a fibre, service ID, node, port or evidence…';

  function editField(row,group,field) {
    const panel=field==='panel',service=field==='serviceId';
    const value=panel?group.panelNote:row[field];
    const {end,item}=row.incoming;
    const pair=!panel && group.rows.find(r=>r.incoming.item===item && r.incoming.end.port===row.pairPort);
    const dialog=document.createElement('dialog');
    dialog.className='evidence-editor';
    dialog.setAttribute('aria-labelledby','evidence-title');
    dialog.innerHTML=`<h2 id="evidence-title"></h2><p></p>
      ${service?'<label>Service ID<input type="text" inputmode="numeric" autofocus placeholder="#12345"></label>':
        '<label>Evidence and notes<textarea rows="8" autofocus placeholder="Source, date, observations and anything still to verify"></textarea></label>'}
      <label class="pair"><input type="checkbox"><span></span></label>
      <p>${service?'Printed as #ID on automatic labels along this fibre. Clear to remove.':'Clear the text and save to remove the note.'} Hidden from shared views and demos.</p>
      <p role="alert" hidden></p><div class="actions"></div>`;
    dialog.querySelector('h2').textContent=panel?group.name:'F'+row.number+' · '+group.name;
    dialog.querySelector('p').textContent=panel?group.bay+' · U'+item.u+' · Whole panel':describe(row.incoming);
    const input=dialog.querySelector('textarea,input[type=text]'),both=dialog.querySelector('.pair input');
    if (!service) input.maxLength=fibreNoteLimit;
    input.value=value;
    both.parentElement.hidden=!pair;
    if (pair) {
      both.checked=!!value && pair[field]===value;
      both.nextElementSibling.textContent=(pair[field] && pair[field]!==value?'Replace '+(service?'#'+pair[field]:'evidence')+' on ':'Also apply to ')+'F'+pair.number+' (duplex pair)';
    }
    const save=button(service?'Save service ID':'Save evidence',()=>{
      const ports=[panel?'panel':end.port];
      if (pair && both.checked) ports.push(pair.incoming.end.port);
      const scroll=body.closest('.sheet-scroll');
      const position=[scroll.scrollLeft,scroll.scrollTop];
      try {
        reopen=panel?null:{end,item};
        const update=service?setFibreService:setFibreNote;
        commitRack(end.rack,update(activeRacks.get(end.rack),item,ports,input.value));
        dialog.close();
        scroll.scrollTo(...position);
      } catch (error) {
        const alert=dialog.querySelector('[role=alert]');
        alert.textContent=error.message;
        alert.hidden=false;
      } finally { reopen=null; }
    });
    save.className='primary';
    dialog.querySelector('.actions').append(button('Cancel',()=>dialog.close()),save);
    dialog.onclose=()=>dialog.remove();
    root.append(dialog);
    dialog.showModal();
  }

  let activeRacks,reopen;
  function filter() {
    const words=normalise(search.value).trim().split(/\s+/);
    const matches=rows.filter(({row,text,group})=>(!selected || group.id===selected) &&
      (!status.value || row.status===status.value) &&
      words.every(word=>/^f\d+$/.test(word)?row.number===Number(word.slice(1)):text.includes(word)));
    const message=groups.length?'No fibres match these filters.':'No incoming fibres. Fit a Cablelink panel or an incoming ODF cassette to list its fibres.';
    if (map) return metro.draw(matches,groups,message,!!(search.value.trim() || status.value));
    body.replaceChildren();
    for (const {row,group} of matches) {
      const toggle=appendRow(body,row,commitRack && (()=>editField(row,group,'note')),
        commitRack && (()=>editField(row,group,'serviceId')));
      const {end}=row.incoming;
      if (reopen && end.rack===reopen.end.rack && end.port===reopen.end.port &&
          row.incoming.item.u===reopen.item.u && row.incoming.item.type===reopen.item.type) toggle.click();
    }
    body.closest('.sheet-scroll').scrollTop=0;
    const g=groups.find(g=>g.id===selected);
    $('fibre-count').textContent=g?matches.length+' of '+quantity(g.rows.length,'fibre')+' · '+g.routed+' routed':'';
    empty.hidden=!!matches.length;
    empty.textContent=message;
  }

  function select(group,remember=true) {
    selected=group?.id;
    if (remember) preferred=selected;
    picker.value=selected??'';
    groups.forEach((g,i)=>setPressed(list.children[i],g===group));
    const heading=$('fibre-name');
    heading.textContent=group?[group.bay,group.name].join(' · '):'Incoming cables';
    if (commitRack && group?.panelNote!==undefined) {
      const panel=button(group.panelNote?'Panel evidence':'Add panel evidence',()=>editField(group.rows[0],group,'panel'));
      panel.className='link';
      panel.title=group.panelNote;
      heading.append(' · ',panel);
    }
    filter();
  }
  picker.onchange=()=>select(groups.find(g=>g.id===picker.value));
  search.oninput=status.onchange=filter;

  function show(room,racks,links,mode) {
    const key=room.guid??room;
    if (key!==project) {
      preferred=undefined;
      search.value=status.value='';
      project=key;
    }
    map=mode==='metro';
    root.hidden=false;
    $('metro').hidden=!map;
    root.querySelector('.fibre-layout').hidden=map;
    $('fibre-title').textContent=(map?'Fibre Map':'Cable Plan')+' · '+room.name;
    activeRacks=racks;
    groups=fibreMap(room,racks,links);
    const multiple=room.places.filter(p=>p.odf).length>1;
    list.replaceChildren();
    picker.replaceChildren();
    if (map) picker.add(new Option('All incoming cables',''));
    for (const g of groups) {
      g.title=multiple?g.bay+' · '+g.name:g.name;
      const entry=button('',()=>select(g)),swatch=document.createElement('i'),count=document.createElement('small');
      swatch.style.backgroundColor=g.colour||'#acbace';
      count.textContent=g.routed+' / '+g.rows.length;
      count.title='Routed fibres / total fibres';
      entry.append(swatch,g.title,count);
      list.append(entry);
      picker.add(new Option(g.title,g.id));
    }
    rows=groups.flatMap(group=>group.rows.map(row=>({row,group,text:normalise([group.title,group.panelNote,'F'+row.number,row.note,row.serviceId && '#'+row.serviceId,...servedStreets(row.destination),...columns(row),
      ...[row.incoming,...row.via,row.destination].filter(Boolean).map(describe)].join(' '))})));
    picker.disabled=status.disabled=search.disabled=!groups.length;
    // The table needs a default cable. Only an explicit choice should narrow the map.
    const fallback=map?undefined:groups.find(g=>g.routed)??groups[0];
    select(groups.find(g=>g.id===preferred)??fallback,false);
  }
  return {show,hide(){root.hidden=true;}};
}
