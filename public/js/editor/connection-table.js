import {$,button,quantity} from '../ui.js';
import {cableSpec,readCables,powerLead} from '../core/cables.js';
import {jacketControl} from './cable-form.js';
import {linkedIds} from '../core/room.js';
import {devices} from '../core/catalog.js';
import {displayName} from '../core/rack.js';

// Change only the physical lead properties. Preserve untouched legacy records,
// endpoint identities and row order during a multi-row save.
export function updateLeads(owner,changes,room) {
  const cables=owner.cables.map(c=>changes.has(c)?{...cableSpec(c),...changes.get(c)}:c);
  readCables(cables,room?key=>key:undefined);
  return {...owner,cables};
}

// Include documented fibre destinations even when the remote socket is
// unknown or outside this room. A drawn lead absorbs its own note below.
export function pendingHandoffs(racks,ids,links) {
  const connected=new Map();
  for (const {ports} of links) for (const p of ports) if (p?.handoff) {
    if (!connected.has(p.item)) connected.set(p.item,new Set());
    connected.get(p.item).add((p.end.bank??'QSFP28')+' '+p.end.port);
  }
  const result=[];
  for (const id of new Set(ids)) {
    const rack=racks.get(id);
    for (const item of rack.items) {
      if (!item.fibreNotes || devices[item.type].geometry.kind!=='network') continue;
      for (const [key,note] of Object.entries(item.fibreNotes)) {
        if (connected.get(item)?.has(key)) continue;
        const address=key==='uplink'?'Port TBC':key;
        result.push({from:[displayName(rack),item.label||devices[item.type].name,'U'+item.u,address].join(' · '),note});
      }
    }
  }
  return result;
}

// Keep the table open after committing edits through the existing cable form.
// Both the room and rack editors rebuild their connection lists on every save.
export function bindTable(context,edit,description) {
  const {room,id,racks,links,commit,inspect,openLabels}=context;
  const owner=room||racks.get(id);
  const dialog=$('cable-table'),sheet=$('room-sheet'),form=$('table-form');
  const body=$('cable-rows'),search=$('table-search'),type=$('table-type');
  const visible=()=>room?!sheet.hidden:dialog.open;
  const closeTable=()=>room?context.returnToRoom():dialog.close();
  function openTable() {
    if (visible()) return;
    search.value=type.value='';
    (room?sheet:dialog).append(form);
    if (room) sheet.hidden=false;
    body.closest('.sheet-scroll').scrollTop=0;
    populate();
    if (!room) dialog.showModal();
    search.focus({preventScroll:true});
  }
  if (!room) $('rack-table').onclick=openTable;
  if (visible() && form.parentElement===(room?sheet:dialog)) populate();

  return openTable;

  // Construct the rows lazily to avoid adding work to room loads and 3D pans.
  function populate() {
    const changes=new Map(),actions=[$('table-add')],rows=[];
    const feedback=$('table-feedback'),save=$('table-save'),close=$('table-close');
    const scroll=body.closest('.sheet-scroll'),top=scroll.scrollTop;
    $('table-title').textContent='Connections · '+(room?room.name:displayName(owner));
    body.replaceChildren();
    $('table-add').onclick=()=>edit();
    const labels=$('table-labels');
    actions.push(labels);
    labels.onclick=()=>openLabels(rows.filter(entry=>entry.link && !entry.row.hidden).map(entry=>entry.link));
    close.onclick=()=>{
      changes.clear();
      status();
      closeTable();
    };
    dialog.oncancel=event=>{
      if (changes.size && !confirm('Discard unsaved cable changes?')) event.preventDefault();
    };

    // Show a live spare-length estimate without rebuilding any 3D geometry.
    function status() {
      const dirty=changes.size>0;
      feedback.textContent=dirty?quantity(changes.size,'change')+' pending. Save or discard before opening another cable.':
        'Edit jacket, diameter and length here. Use Edit to change ports or routing.';
      save.disabled=!dirty;
      close.textContent=dirty?'Discard':room?'Back to room':'Close';
      for (const action of actions) action.disabled=dirty;
    }

    // Search both ends, including service labels and any onward splice.
    const normalise=text=>text.toLowerCase().replace(/\s*[-–]\s*/g,'-');
    function filter() {
      const words=normalise(search.value).trim().split(/\s+/);
      let count=0;
      for (const entry of rows) {
        entry.row.hidden=!!(type.value && type.value!==entry.type) || !words.every(w=>entry.text.includes(w));
        if (!entry.row.hidden) count++;
      }
      $('table-count').textContent=count+' of '+quantity(rows.length,'connection');
      $('table-empty').hidden=count!==0;
      labels.disabled=!!changes.size || !rows.some(entry=>entry.link && !entry.row.hidden);
    }

    for (const link of links) {
      const {cable,ports,localName}=link,spec=cableSpec(cable);
      const row=body.insertRow(),editable=room?!!link.room:!link.room;
      const fields=[];
      for (const p of ports) {
        const cell=row.insertCell();
        const title=document.createElement('strong');
        title.textContent=p?(localName||p.rackName||displayName(racks.get(p.end.rack)))+' · '+p.device:'Disconnected';
        cell.append(title,' ');
        const tag=p?.tag;
        if (tag) {
          const marker=document.createElement('span');
          marker.className='tray-marker';
          marker.style.backgroundColor=tag.colour;
          cell.append(marker);
        }
        cell.append(p?.label??'');
        if (p?.handoff) {
          const note=document.createElement('small');
          note.textContent=p.handoff;
          cell.append(note);
        }
      }
      const kind=row.insertCell();
      kind.textContent=description(link);
      if (link.feed) {
        const note=document.createElement('small');
        note.textContent=link.feed.name;
        kind.append(note);
      }
      if (link.through) {
        const note=document.createElement('small');
        note.textContent='Through coupler to '+link.through;
        kind.append(note);
      }
      for (const s of link.splices??[]) {
        const note=document.createElement('small');
        note.textContent='Via '+s.title;
        kind.append(note);
      }
      for (const [name,initial,label] of [['jacket',spec.jacket,'Jacket'],['diameter',spec.diameter,'Diameter in mm'],['length',spec.length/1000,'Length in m']]) {
        const cell=row.insertCell();
        const caption=label+' · row '+(rows.length+1);
        if (name==='jacket') {
          const locked=spec.type==='power'?powerLead(spec.ends).jacket:null;
          const control=jacketControl(spec.type,initial,locked,editable,caption);
          cell.append(control);
          fields.push(control.querySelector('input'));
          continue;
        }
        const input=document.createElement('input');
        input.type='number';
        input.min=name==='diameter'?'0.1':'0.001';
        if (name==='diameter') input.max='30';
        input.step=name==='diameter'?'any':'0.001';
        input.required=true;
        input.name=name;
        input.setAttribute('aria-label',caption);
        input.value=initial;
        input.disabled=!editable;
        cell.append(input);
        fields.push(input);
      }
      const route=row.insertCell(),tools=row.insertCell();
      const trace=button('Trace',()=>{closeTable();inspect(link);});
      tools.append(trace);
      actions.push(trace);
      if (editable || (room && ['fibre','ethernet','aoc','dac10','dac','breakout'].includes(spec.type))) {
        const change=button('Edit',()=>editable?edit(cable):context.editLocal(link));
        tools.append(change);
        actions.push(change);
      } else {
        const hint=document.createElement('small');
        hint.textContent='Edit in '+(link.room?.name||localName);
        tools.append(hint);
      }
      function measure(length) {
        const remaining=(length-link.used)/1000;
        route.classList.toggle('short',!!link.error||remaining<0);
        route.textContent=link.error || (link.used/1000).toFixed(2)+' m';
        if (!link.error && Number.isFinite(remaining)) {
          if (link.room && spec.type==='power' && link.via) {
            const via=document.createElement('small');
            via.textContent=link.via;
            route.append(via);
          }
          const spare=document.createElement('small');
          spare.textContent=Math.abs(remaining).toFixed(2)+(remaining<0?' m short':' m spare');
          route.append(spare);
        }
      }
      measure(spec.length);
      row.oninput=()=>{
        const [colour,size,metres]=fields;
        const length=Math.round(metres.valueAsNumber*1000),jacket=colour.value,diameter=size.valueAsNumber;
        if (length===spec.length && jacket===spec.jacket.toLowerCase() && diameter===spec.diameter) changes.delete(cable);
        else changes.set(cable,{length,jacket,diameter});
        row.classList.toggle('changed',changes.has(cable));
        measure(length);
        status();
      };
      const text=[...row.cells].map(cell=>cell.querySelector('select')?.selectedOptions[0].text??cell.textContent);
      rows.push({row,link,type:spec.type,text:normalise(text.join(' '))});
    }
    const ids=room?room.places.flatMap(linkedIds):[id];
    for (const {from,note} of pendingHandoffs(racks,ids,links)) {
      const row=body.insertRow();
      row.insertCell().textContent=from;
      row.insertCell().textContent=note;
      const info=row.insertCell();
      info.colSpan=6;
      info.textContent='Fibre handoff · physical route unrecorded';
      rows.push({row,type:'fibre',text:normalise([from,note,info.textContent].join(' '))});
    }
    search.oninput=type.onchange=filter;
    // Reveal a filtered-out invalid input before the browser tries to focus it.
    form.noValidate=true;
    form.onsubmit=event=>{
      event.preventDefault();
      if (!changes.size) return;
      const invalid=form.querySelector('input:invalid');
      if (invalid) {
        search.value=type.value='';
        filter();
        invalid.reportValidity();
        return;
      }
      try {
        commit(updateLeads(owner,changes,room),new Map());
        feedback.textContent=quantity(changes.size,'change')+' saved';
      } catch (err) { feedback.textContent=err.message; }
    };
    filter();
    status();
    scroll.scrollTop=top;
  }
}
