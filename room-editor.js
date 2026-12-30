import {setupRunway,runwayPlan} from './runway-editor.js';
import {fragment} from './navigation.js';
import {graphics} from './graphics.js';
import {newBay,isBay} from './rack.js';
import {odf,linkedIds,rackRow,fitManagers,managerSize,checkRoom,newRoom,footprint,readRoom,roomFile,firstFree,projectionWarnings,faces} from './room.js';

const $=id=>document.getElementById(id);
const number=n=>n.toLocaleString('en-GB');
const mm=n=>number(n)+' mm';
const count=room=>room.places.filter(p=>p.id).length;
const quantity=(n,noun)=>n+' '+noun+(n===1?'':'s');

function summary(r) {
  const frames=r.places.filter(p=>p.odf).length;
  return [quantity(count(r),'rack'),frames && quantity(frames,'ODF')].filter(Boolean).join(' · ');
}

export function setupRooms({rooms,rackMap,save,openRack,changed,addBays}) {
  const plan=$('plan'), canvas=$('room-scene');
  const grid=$('room-grid'), labels=$('room-labels');
  const status=message=>$('room-status').textContent=message;
  let loading;
  let current=-1,selected=-1,mode='orbit',view,racks,dirty=true;
  const room=()=>rooms[current];
  const active=()=>!$('room-editor').hidden;
  const currentPlace=()=>room().places[selected];
  const isPlan=()=>mode==='plan';
  const runway=setupRunway(room,()=>room().places.map(p=>footprint(p,racks)),next=>commit(next,selected),paint);
  faces.forEach((name,i)=>$('facing').add(new Option(name,i)));

  function gallery() {
    close();
    $('back-room').hidden=true;
    $('new-room').hidden=false;
    racks=rackMap();
    $('rooms').replaceChildren(...rooms.map((r,i)=>{
      const card=document.createElement('button');
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox',[0,0,r.width,r.depth].join(' '));
      function rect(box,color) {
        const el=document.createElementNS(svg.namespaceURI,'rect');
        for (const [k,v] of Object.entries({x:box.x,y:box.z,width:box.width,height:box.depth,fill:color}))
          el.setAttribute(k,v);
        svg.append(el);
      }
      rect({...r,x:0,z:0},'white');
      for(const p of r.places) {
        const b=footprint(p,racks);
        rect({...b,width:b.width*.97,depth:b.depth*.97},p.id || p.odf?'#21486d':p.manager?'#526487':'#ffbd58');
      }
      const info=document.createElement('span'), title=document.createElement('strong');
      title.textContent=r.name;
      info.append(title,'Data room · '+summary(r),document.createElement('br'),number(r.width)+' × '+mm(r.depth));
      card.append(svg,info);
      card.onclick=()=>open(i);
      return card;
    }));
  }
  function close() {
    view?.clear();
    $('room-editor').hidden=true;
    $('new').hidden=$('import').hidden=false;
  }
  function open(i,selection=-1,preset='orbit',options={}) {
    if (!rooms[i]) return;
    grid.checked=options.grid??true;
    labels.checked=options.labels??true;
    current=i;
    selected=Number.isInteger(selection) && rooms[i].places[selection]?selection:-1;
    racks=rackMap();
    $('gallery').hidden=$('new-room').hidden=$('paste-layout').hidden=true;
    $('new').hidden=$('import').hidden=$('back-room').hidden=true;
    $('browse').hidden=$('export').hidden=$('room-editor').hidden=false;
    document.querySelector('main').hidden=true;
    window.scrollTo(0,0);
    dirty=true;
    status('');
    controls();
    changeView(preset);
  }
  function changeView(next) {
    mode=next;
    canvas.hidden=isPlan();
    $('floor').hidden=!isPlan();
    $('room-fit').hidden=isPlan();
    for (const b of document.querySelectorAll('[data-room]')) b.setAttribute('aria-pressed',b.dataset.room===mode);
    $('room-hint').textContent=isPlan()?'Double-click a rack to open · Drag to move (10 mm) · Teal edge faces front':'Double-click a rack to open · Drag to orbit · Scroll to zoom';
    if (!isPlan() && !view) {
      $('room-fit').disabled=true;
      $('room-hint').textContent='Loading 3D room…';
      loading??=graphics('room').then(({roomView})=>{
        if (!active() || isPlan()) return;
        view=roomView(canvas,select,openProject);
        $('room-fit').disabled=false;
        changeView(mode);
      }).catch(()=>{
        if (!active() || isPlan()) return;
        changeView('plan');
        status('3D view is unavailable. You can still edit the floor plan.');
      }).finally(()=>{loading=null;});
    } else {
      paint();
      if (!isPlan()) view.open(current+1,mode);
    }
    changed();
  }
  function paint() {
    if (isPlan()) drawPlan();
    else if (!view) return;
    else if (dirty) {
      view.draw(room(),racks,selected,grid.checked,labels.checked,runway.visible);
      dirty=false;
    } else view.options(grid.checked,labels.checked,runway.visible);
  }
  for (const b of document.querySelectorAll('[data-room]')) b.onclick=()=>changeView(b.dataset.room);
  grid.onchange=labels.onchange=()=>{paint();changed();};
  $('room-fit').onclick=()=>view.fit(mode);
  function select(index) {
    selected=index;
    status('');
    inspector();
    if (isPlan()) highlight();
    else view?.select(index);
    changed();
  }
  function controls() {
    runway.controls();
    const r=room();
    $('room-name').textContent=r.name;
    $('room-size').textContent=[r.width,r.depth,r.height].map(number).join(' × ')+' mm';
    const managers=r.places.filter(p=>p.manager).length;
    const reserved=r.places.filter(p=>p.space).length;
    $('room-count').textContent=[summary(r),managers && quantity(managers,'cable manager'),
      reserved && quantity(reserved,'reserved space')].filter(Boolean).join(' · ');
    const choices=[...racks].filter(([id,rack])=>!isBay(rack) && !r.places.some(p=>linkedIds(p).includes(id)));
    $('available').replaceChildren(...choices.map(([id,r])=>new Option(r.name+' · '+r.units+'U',id)));
    $('add-rack').disabled=$('available').disabled=!choices.length;
    if (!choices.length) $('available').add(new Option('All racks placed'));
    $('placements').replaceChildren(new Option('Select a placement…','-1'),...r.places.map((p,i)=>
      new Option(footprint(p,racks).name+(p.space?' · Reserved':p.manager?' · '+p.x+', '+p.z:''),i)));
    $('projection').textContent=projectionWarnings(r,racks).join(' ');
    inspector();
  }
  function inspector() {
    $('placements').value=selected;
    const p=currentPlace();
    $('placement').hidden=!p;
    if (!p) return;
    const b=footprint(p,racks);
    $('odf-inspector').hidden=!p.odf;
    if (p.odf) {
      const totals=p.bays.map(id=>racks.get(id).items.reduce((n,item)=>n+(item.cassettes?.filter(Boolean).length ?? 0),0));
      $('odf-totals').textContent='Cassettes · '+totals[0]+' left · '+totals[1]+' right';
      $('odf-doors').replaceChildren(...odf.doors.map((door,i)=>{
        const label=document.createElement('label');
        const input=document.createElement('input');
        input.type='checkbox';
        input.checked=p.doors[i];
        input.onchange=()=>{
          const doors=p.doors.slice();
          doors[i]=input.checked;
          commit(replace({...p,doors}),selected);
        };
        label.append(input,door.name);
        return label;
      }));
    }
    $('place-info').textContent=(p.odf?odf.brand+' '+odf.name+' · 2 × '+odf.bay.units+'U':b.rack?b.rack.name+' · '+b.rack.units+'U · '+(b.rack.style==='two-post'?'2-post':'4-post'):p.manager?managerSize(p.width)+' cable manager · '+mm(p.height)+' tall':'Reserved')+
      ' · '+b.width+' × '+mm(b.depth);
    $('alias').value=p.label || p.space || '';
    $('alias').placeholder=p.odf?odf.name:b.rack?.name || '';
    $('alias').required=!!p.space;
    $('open-linked').hidden=$('managers').hidden=!p.id;
    $('reserved-size').hidden=!!(p.id || p.odf);
    $('space-width').value=p.width??'';
    $('space-depth').value=p.depth??'';
    $('pos-x').value=p.x;
    $('pos-z').value=p.z;
    $('facing').value=p.turn;
  }
  function commit(next,index) {
    checkRoom(next,racks);
    rooms[current]=next;
    selected=index;
    status('');
    save();
    controls();
    dirty=true;
    paint();
    changed();
  }
  function add(p) {
    const r=room(), placed=firstFree(r,racks,{...p,turn:0});
    commit({...r,places:[...r.places,placed]},r.places.length);
    if (!isPlan()) changeView('plan');
  }
  function replace(p) {
    const places=room().places.slice();
    places[selected]=p;
    return {...room(),places};
  }
  $('placements').onchange=e=>select(Number(e.target.value));
  $('add-rack').onclick=()=>{
    try { add({id:$('available').value}); } catch(e) {status(e.message);}
  };
  $('placement').onsubmit=e=>{
    e.preventDefault();
    const p={...currentPlace(),x:$('pos-x').valueAsNumber,z:$('pos-z').valueAsNumber,turn:Number($('facing').value)};
    const name=$('alias').value.trim();
    if (p.manager) Object.assign(p,{width:$('space-width').valueAsNumber,depth:$('space-depth').valueAsNumber});
    if (p.space) Object.assign(p,{space:name,width:$('space-width').valueAsNumber,depth:$('space-depth').valueAsNumber});
    else if (name) p.label=name;
    else delete p.label;
    try { commit(replace(p),selected); } catch(e) {status(e.message);}
  };
  $('unplace').onclick=()=>commit({...room(),places:room().places.filter((_,i)=>i!==selected)},-1);
  function openProject(id) {
    openRack([...racks.keys()].indexOf(id),{room:current+1,from:mode,roomGrid:grid.checked,roomLabels:labels.checked});
  }
  $('open-linked').onclick=()=>openProject(currentPlace().id);
  $('bay-left').onclick=()=>openProject(currentPlace().bays[0]);
  $('bay-right').onclick=()=>openProject(currentPlace().bays[1]);
  $('odf-spec').href=odf.source;
  $('add-odf').textContent='+ Add '+odf.name+' ODF';
  $('odf-cancel').onclick=()=>$('odf-dialog').close();
  $('add-odf').onclick=()=>{
    const f=$('odf-settings').elements;
    $('odf-heading').textContent=odf.brand+' '+odf.name;
    $('odf-size').textContent='2 × '+odf.bay.units+'U · '+[odf.width,odf.depth,odf.height].map(number).join(' × ')+' mm';
    $('odf-error').textContent='';
    f.name.value=odf.name;
    const used=new Set(room().places.flatMap(linkedIds));
    const available=[...racks].filter(([id,r])=>isBay(r) && !used.has(id));
    for (const select of [f.left,f.right]) {
      select.replaceChildren(new Option('Create new bay',''),...available.map(([id,r])=>new Option(r.name,id)));
    }
    $('odf-dialog').showModal();
  };
  $('odf-settings').onsubmit=e=>{
    e.preventDefault();
    const f=e.target.elements, label=f.name.value.trim();
    try {
      if (!label) throw Error('Enter a frame name.');
      const created=new Map();
      const bays=[f.left,f.right].map((field,i)=>{
        if (field.value) return field.value;
        const name=label+(i?' right':' left');
        if ([...racks.values()].some(r=>r.name===name)) throw Error('Select the existing bay or choose another frame name.');
        const id=crypto.randomUUID();
        created.set(id,newBay(name));
        return id;
      });
      const candidate=new Map([...racks,...created]);
      const p=firstFree(room(),candidate,{odf:odf.id,bays,label,turn:0,doors:odf.doors.map(()=>false)});
      const next={...room(),places:[...room().places,p]};
      checkRoom(next,candidate);
      addBays(created);
      racks=rackMap();
      commit(next,next.places.length-1);
      $('odf-dialog').close();
      if (!isPlan()) changeView('plan');
    } catch (error) { $('odf-error').textContent=error.message; }
  };

  const form=$('manager-settings'), dialog=$('manager-dialog');
  const start=$('row-start'), between=$('row-between'), end=$('row-end'), depth=$('row-depth');
  for (const field of [start,between,end]) {
    field.add(new Option('None',0));
    field.add(new Option('S · 120 mm · Covered',120));
    field.add(new Option('M · 200 mm · Open',200));
  }
  $('row-cancel').onclick=()=>dialog.close();
  $('managers').onclick=()=>{
    let layout;
    try { layout=rackRow(room(),racks,selected); }
    catch (err) { status(err.message); return; }
    const {row,axis}=layout;
    const frames=row.filter(p=>p.id);
    const existing=row.find(p=>p.manager);
    const names=frames.map(p=>footprint(p,racks).name);
    $('row-order').textContent=(axis==='x'?'From left to right':'From far wall to entrance')+
      ' · '+names.join(' → ')+'. The row starts at '+mm(row[0][axis])+'.';
    start.value=existing?(row[0].width??0):120;
    between.disabled=frames.length===1;
    between.value=existing?(row.slice(1,-1).find(p=>p.manager)?.width??0):200;
    end.value=existing?(row.at(-1).width??0):120;
    depth.value=existing?.depth??300;
    const settings=()=>({start:+start.value,between:+between.value,end:+end.value,depth:depth.valueAsNumber});
    form.oninput=()=>{
      const preview=[];
      let length=0;
      function spacer(width) {
        if (width) preview.push(managerSize(width));
        length+=width;
      }
      frames.forEach((p,i)=>{
        spacer(i?+between.value:+start.value);
        preview.push(names[i]);
        length+=racks.get(p.id).width;
      });
      spacer(+end.value);
      $('row-preview').textContent=preview.join(' – ')+' · '+mm(length);
      $('row-error').textContent='';
      try { fitManagers(room(),racks,selected,settings()); }
      catch (err) { $('row-error').textContent=err.message; }
    };
    form.oninput();
    form.onsubmit=e=>{
      e.preventDefault();
      try {
        const id=currentPlace().id;
        const next=fitManagers(room(),racks,selected,settings());
        commit(next,next.places.findIndex(p=>p.id===id));
        dialog.close();
      } catch(err) { $('row-error').textContent=err.message; }
    };
    dialog.showModal();
  };

  function settings(kind) {
    const reserve=kind==='reserve', create=kind==='new';
    const defaults=create?newRoom('Room '+(rooms.length+1)):reserve?{name:'Reserved',width:600,depth:600}:room();
    const f=$('room-settings').elements;
    $('room-heading').textContent=reserve?'Reserve floor space':create?'New data room':'Edit room';
    $('room-save').textContent=reserve?'Reserve space':'Save room';
    $('room-error').textContent='';
    $('ceiling').hidden=f.height.disabled=reserve;
    for (const key of ['name','width','depth','height']) f[key].value=defaults[key]??'';
    $('room-settings').onsubmit=e=>{
      e.preventDefault();
      const dims={width:f.width.valueAsNumber,depth:f.depth.valueAsNumber};
      const name=f.name.value.trim();
      try {
        if (reserve) add({...dims,space:name});
        else {
          const r={...defaults,...dims,name,height:f.height.valueAsNumber};
          if (create) addRoom(r);
          else { commit(r,selected); if (!isPlan()) view?.fit(); }
        }
        $('room-dialog').close();
      } catch(err) { $('room-error').textContent=err.message; }
    };
    $('room-dialog').showModal();
  }
  function addRoom(r) {
    checkRoom(r,rackMap());
    rooms.push(r);
    open(rooms.length-1,-1,r.places.length?'orbit':'plan');
    save();
  }
  $('new-room').onclick=()=>settings('new');
  $('edit-room').onclick=()=>settings('edit');
  $('reserve').onclick=()=>settings('reserve');
  $('room-cancel').onclick=()=>$('room-dialog').close();

  function resizePlan() {
    if (!active() || !isPlan()) return;
    const area=$('floor'),r=room();
    const scale=Math.min(area.clientWidth/r.width,area.clientHeight/r.depth);
    const step=Math.max(r.width,r.depth)>20000?1000:250;
    Object.assign(plan.style,{width:r.width*scale+'px',height:r.depth*scale+'px',backgroundSize:step*scale+'px '+step*scale+'px'});
  }
  new ResizeObserver(resizePlan).observe($('floor'));
  function highlight() {
    plan.querySelectorAll('button').forEach((el,i)=>el.setAttribute('aria-pressed',i===selected));
  }
  function locate(el,p) {
    el.style.left=p.x/room().width*100+'%';
    el.style.top=p.z/room().depth*100+'%';
  }
  // Keep the button in place through both clicks. Only commit a drag once
  // the pointer has travelled far enough to distinguish it from a click.
  function startDrag(e,el,p,i) {
    if (e.button!==0 || !e.isPrimary) return;
    el.setPointerCapture(e.pointerId);
    select(i);
    let next;
    const scale=room().width/plan.getBoundingClientRect().width;
    const snap=(v,d)=>Math.round((v+d*scale)/10)*10;
    el.onpointermove=move=>{
      if (move.pointerId!==e.pointerId) return;
      const dx=move.clientX-e.clientX,dz=move.clientY-e.clientY;
      if (!next && Math.hypot(dx,dz)<3) return;
      next={...p,x:snap(p.x,dx),z:snap(p.z,dz)};
      locate(el,next);
      $('pos-x').value=next.x;
      $('pos-z').value=next.z;
      try { checkRoom(replace(next),racks); status(''); el.classList.remove('invalid'); }
      catch(err) { status(err.message); el.classList.add('invalid'); }
    };
    el.onlostpointercapture=()=>{
      el.onpointermove=el.onpointerup=el.onlostpointercapture=null;
      if (next) { locate(el,p); el.classList.remove('invalid'); inspector(); }
    };
    el.onpointerup=up=>{
      if (up.pointerId!==e.pointerId || !next) return;
      try { commit(replace(next),i); } catch(err) { status(err.message); }
    };
  }
  function drawPlan() {
    const r=room();
    plan.classList.toggle('lines',grid.checked);
    plan.dataset.width=mm(r.width);
    plan.dataset.depth=mm(r.depth);
    resizePlan();
    plan.replaceChildren(...r.places.map((p,i)=>{
      const b=footprint(p,racks),el=document.createElement('button');
      el.textContent=labels.checked?(p.manager?managerSize(p.width):b.name):'';
      if (p.manager) el.className='manager';
      el.title=b.name+' · '+b.width+' × '+mm(b.depth);
      el.setAttribute('aria-label',b.name);
      el.dataset.turn=p.turn;
      if (p.space) el.className='space';
      if (p.odf) el.className='odf';
      el.style.width=b.width/r.width*100+'%';
      el.style.height=b.depth/r.depth*100+'%';
      locate(el,p);
      el.onclick=e=>{if (e.detail===0) select(i);};
      if (p.id) {
        el.title+=' · Double-click to open';
        el.ondblclick=()=>openProject(p.id);
      }
      el.onpointerdown=e=>startDrag(e,el,p,i);
      return el;
    }));
    if (r.runway && runway.visible) plan.append(runwayPlan(r));
    highlight();
  }
  return {
    gallery,active,close,open,
    hash:()=>fragment('room',current+1,mode,{
      place:selected<0?null:selected+1,grid:grid.checked?null:0,labels:labels.checked?null:0
    }),
    importRoom:data=>addRoom(readRoom(data,rackMap())),
    exportRoom:()=>roomFile(room(),racks),
    checkRack(id,next) {
      const updated=rackMap();
      updated.set(id,next);
      for (const r of rooms) if (r.places.some(p=>linkedIds(p).includes(id))) {
        try { checkRoom(r,updated); }
        catch(err) { throw Error(r.name+' · '+err.message); }
      }
    }
  };
}
