import {fibreTable,isFibreView} from '../fibre-table.js';
import {setupRoomDemos} from '../demo/library.js';
import {visibleTypes} from '../cable-filter.js';
import {portLinker} from './port-link.js';
import {roomRoutes} from '../core/routes.js';
import {showConnections,preference,cableInspector} from './connection-editor.js';
import {frameSpec,managerFor,frameById,bayModel} from '../core/catalog.js';
import {$,pressed,setPressed,mm,number,quantity,svg} from '../ui.js';
import {floorPlan} from '../floor-plan.js';
import {setupRunway} from './runway-editor.js';
import {fragment} from '../navigation.js';
import {graphics} from '../render/graphics.js';
import {newBay,isBay,displayName,rackDetails} from '../core/rack.js';
import {unplace,linkedIds,rackRow,fitManagers,managerSize,checkRoom,newRoom,roomColours,footprint,readRoom,roomFile,firstFree,projectionWarnings,faces} from '../core/room.js';

// Count standalone racks separately from distribution frames.
const count=room=>room.places.filter(p=>p.id).length;

// Describe the equipment groups on a room card.
function summary(r) {
  const frames=r.places.filter(p=>p.odf).length;
  return [quantity(count(r),'rack'),frames && quantity(frames,'ODF')].filter(Boolean).join(' · ');
}

// Share a single room selection between the plan, inspector and 3D scene.
export function setupRooms({rooms,rackMap,labelProfile,save,openRack,changed,addBays,canShare,demo,remember,historyButtons,commitRack,editTracedCable,openLabels,openTray}) {
  const plan=$('plan'), canvas=$('room-scene');
  let links=[];
  const routes=preference('room-routes',paint);
  const grid=$('room-grid'), labels=$('room-labels');
  canvas.setAttribute('aria-label',canvas.getAttribute('aria-label')+' Click a fibre, RJ45 or power port to link.');
  const trace=cableInspector($('room-stage'),link=>{
    if (!isPlan()) view?.highlight(link);
  },editTracedCable,openLabels);
  const linker=portLinker($('room-stage'),trace);
  // Show room feedback without replacing the current selection.
  const status=message=>$('room-status').textContent=message;
  let loading;
  let current=-1,selected=-1,mode='orbit',view,racks,dirty=true;
  let openTable,previousMode='orbit';
  // Resolve the latest saved version of the active room.
  const room=()=>rooms[current];
  // Indicate whether navigation should preserve a room route.
  const active=()=>!$('room-editor').hidden;
  // Resolve the selected placement after edits to the room.
  const currentPlace=()=>room().places[selected];
  // Identify the editable floor plan independently of WebGL availability.
  const isPlan=()=>mode==='plan';
  const inTable=()=>mode==='connections' || isFibreView(mode);
  const fibres=fibreTable(commitRack);
  const sheet=$('room-sheet');
  const canLeave=()=>!active() || mode!=='connections' || $('table-save').disabled ||
    confirm('Discard unsaved cable changes?');
  const runway=setupRunway(room,()=>room().places.map(p=>footprint(p,racks)),next=>commit(next,selected),paint);
  faces.forEach((name,i)=>$('facing').add(new Option(name,i)));

  // Draw room previews directly from their physical footprints.
  function gallery() {
    close();
    $('back-room').hidden=true;
    $('new-room').hidden=false;
    racks=rackMap();
    $('rooms').replaceChildren(...rooms.map((r,i)=>{
      const card=document.createElement('button');
      const thumbnail=svg('svg',{viewBox:[0,0,r.width,r.depth].join(' ')});
      // Place a scaled floor rectangle in the room thumbnail.
      function rect({x,z,width,depth},fill) {
        thumbnail.append(svg('rect',{x,y:z,width,height:depth,fill}));
      }
      rect({...r,x:0,z:0},'white');
      for(const p of r.places) {
        const b=footprint(p,racks);
        rect({...b,width:b.width*.97,depth:b.depth*.97},p.id || p.odf?'#21486d':p.manager?'#526487':'#ffbd58');
      }
      const info=document.createElement('span'), title=document.createElement('strong');
      title.textContent=r.name;
      info.append(title,'Data room · '+summary(r),document.createElement('br'),number(r.width)+' × '+mm(r.depth));
      card.append(thumbnail,info);
      // Open the room represented by this thumbnail.
      card.onclick=()=>open(i);
      return card;
    }));
  }

  // A linked rack can return to this scene. Release it on edits, when
  // visiting the gallery or when navigating outside the current room.
  function invalidate() {
    if (!dirty && !active()) view?.clear();
    dirty=true;
  }

  // Preserve at most one scene while the linked rack editor is open.
  function close(returnId) {
    demos.close();
    linker.cancel();
    trace.close();
    if (dirty || returnId!==current+1) {
      view?.clear();
      dirty=true;
    }
    sheet.hidden=true;
    fibres.hide();
    $('room-editor').hidden=true;
    $('new').hidden=$('import').hidden=false;
  }

  // Restore an existing room and its linked rack references.
  function open(i,selection=-1,preset='orbit',options={}) {
    if (!rooms[i]) return;
    setPressed(grid,options.grid??true);
    for (const panel of document.querySelectorAll('#room-editor details')) panel.open=false;
    sheet.hidden=true;
    fibres.hide();
    if (current!==i) {
      previousMode='orbit';
      dirty=true;
    }
    current=i;
    demos.open(i,room());
    selected=Number.isInteger(selection) && rooms[i].places[selection]?selection:-1;
    racks=rackMap();
    $('gallery').hidden=$('new-room').hidden=$('paste-layout').hidden=true;
    $('new').hidden=$('import').hidden=$('back-room').hidden=true;
    $('share').hidden=!canShare;
    $('browse').hidden=$('export').hidden=$('room-editor').hidden=false;
    document.querySelector('main').hidden=true;
    window.scrollTo(0,0);
    status('');
    controls();
    changeView(preset);
  }

  // Initialise 3D on demand and keep the plan usable if loading fails.
  function changeView(next) {
    if (mode==='connections' && next==='connections' && !sheet.hidden) return;
    if (!sheet.hidden && !canLeave()) return;
    if (next==='connections' && mode!=='connections') previousMode=mode;
    trace.close();
    mode=next;
    sheet.hidden=true;
    fibres.hide();
    for (const b of document.querySelectorAll('[data-room]')) b.setAttribute('aria-pressed',b.dataset.room===mode);
    if (inTable()) {
      linker.cancel();
      if (isFibreView(mode)) fibres.show(room(),racks,links,mode);
      else openTable();
      changed();
      return;
    }
    if (isPlan()) linker.cancel();
    canvas.hidden=isPlan();
    $('floor').hidden=!isPlan();
    $('room-demo').hidden=$('room-fit').hidden=isPlan();
    $('room-hint').textContent=isPlan()?'Double-click a rack or bay to open · Drag to move (10 mm) · Teal edge faces front':'Double-click a rack or bay to open · Click a fibre, RJ45 or power port to link';
    if (!isPlan() && !view) {
      $('room-fit').disabled=true;
      $('room-hint').textContent='Loading 3D room…';
      loading??=graphics('room').then(({roomView})=>{
        if (!active() || isPlan() || inTable()) return;
        view=roomView(canvas,select,openProject,trace.show,linker);
        $('room-demo').disabled=$('room-fit').disabled=false;
        changeView(mode);
      }).catch(()=>{
        if (!active() || isPlan() || inTable()) return;
        changeView('plan');
        status('3D view is unavailable. You can still edit the floor plan.');
      }).finally(()=>{loading=null;});
    } else {
      paint();
      if (!isPlan()) view.open(current+1,mode);
    }
    changed();
  }

  // Rebuild geometry only when the room has changed.
  function paint() {
    if (isFibreView(mode)) return fibres.show(room(),racks,links,mode);
    if (inTable()) return;
    if (isPlan()) {
      trace.close();
      return drawPlan();
    }
    if (!view) return;
    const types=visibleTypes(routes,trace);
    if (dirty) {
      view.draw(room(),racks,selected,pressed(grid),pressed(labels),runway.visible,links,types,labelProfile());
      dirty=false;
    } else {
      view.options(pressed(grid),pressed(labels),runway.visible,types);
      if (view.selection!==selected) view.select(selected);
    }
  }
  for (const b of document.querySelectorAll('[data-room]')) b.onclick=()=>changeView(b.dataset.room);
  $('room-table').onclick=()=>changeView('connections');
  grid.onclick=labels.onclick=()=>{paint();changed();};
  $('room-fit').onclick=()=>view.fit(mode);
  // A plan has no perspective camera. Let the studio fit the room in
  // that case, without changing the view the user will return to.
  let openingDemo=0;
  const demos=setupRoomDemos(demo,async(request,id,play)=>{
    linker.cancel();
    trace.close();
    status('');
    const ticket=++openingDemo;
    const ready=()=>ticket===openingDemo && demos.current(request) && active() && !inTable();
    try {
      const [studio,record]=await Promise.all([
        import('../demo/studio.js'),id && request({action:'demoLoad',id})
      ]);
      if (!ready()) return;
      // Resolve rack replacements made since the room view was painted.
      const layout=room(),currentRacks=rackMap();
      const routes=roomRoutes(layout,currentRacks);
      if (play) studio.previewDemo(layout,currentRacks,routes,record.demo,labelProfile());
      else await studio.editDemo(layout,currentRacks,routes,isPlan()?null:view?.pose(),{request,server:!!demo,record,settings:labelProfile()});
    } catch (err) { if (ready()) status(err.message); }
  });
  // Synchronise the inspector and highlight without rebuilding the plan.
  function select(index) {
    linker.cancel();
    trace.close();
    selected=index;
    status('');
    inspector();
    $('placement-tools').open=true;
    $('placement').querySelector('details').open=false;
    if (isPlan()) highlight();
    else view?.select(index);
    changed();
  }

  // Refresh placement choices, dimensions and available projects.
  function controls() {
    historyButtons();
    trace.close();
    runway.controls();
    // Picking and highlighting share the route objects used by the scene.
    if (dirty) links=roomRoutes(room(),racks);
    openTable=showConnections({room:room(),rooms,racks,links,linker,commitRack,openLabels,inspect:trace.show,
      returnToRoom:()=>changeView(previousMode),editLocal:editTracedCable,
      // Only the two newly connected devices need persistent identities.
      commit(next,pending) {
        checkRoom(next,racks);
        for (const [item,deviceId] of pending) item.deviceId=deviceId;
        commit(next,selected);
      }
    });
    const r=room();
    $('room-name').textContent=r.name;
    $('room-size').textContent=[r.width,r.depth,r.height].map(number).join(' × ')+' mm';
    const managers=r.places.filter(p=>p.manager).length;
    const reserved=r.places.filter(p=>p.space).length;
    $('room-count').textContent=[summary(r),managers && quantity(managers,'cable manager'),
      reserved && quantity(reserved,'reserved space')].filter(Boolean).join(' · ');
    equipmentChoices(r);
    $('placements').replaceChildren(new Option('Select a placement…','-1'),...r.places.map((p,i)=>
      new Option(footprint(p,racks).name+(p.space?' · Reserved':p.manager?' · '+p.x+', '+p.z:''),i)));
    $('projection').textContent=projectionWarnings(r,racks).join(' ');
    inspector();
  }

  // Show controls appropriate to the selected footprint.
  function inspector() {
    $('placements').value=selected;
    const p=currentPlace();
    $('placement').hidden=!p;
    $('door-action').hidden=true;
    if (!p) return;
    const b=footprint(p,racks);
    const door=$('manager-door');
    door.hidden=!p.manager || !managerFor(p.width).covered;
    $('door-action').hidden=door.hidden;
    $('door-action').textContent=door.textContent=p.doorOpen?'Refit lid':'Remove lid';
    const odf=frameById(p.odf);
    $('odf-inspector').hidden=!odf;
    if (odf) {
      $('odf-spec').href=odf.source;
      const totals=p.bays.map(id=>racks.get(id).items.reduce((n,item)=>n+(item.cassettes?.filter(Boolean).length ?? 0),0));
      $('odf-totals').textContent='Cassettes · '+totals[0]+' Incoming · '+totals[1]+' Outgoing';
      const trays=p.bays.flatMap((id,i)=>racks.get(id).items.flatMap(item=>
        (item.cassettes??[]).flatMap((fit,slot)=>fit?[{id,item,slot,side:i?'Outgoing':'Incoming'}]:[])));
      const picker=$('odf-tray');
      picker.replaceChildren(new Option(trays.length?'Choose a cassette…':'No fitted cassettes',''),
        ...trays.map(({item,slot,side},n)=>new Option([side,'U'+item.u,'Cassette '+(slot+1),
          item.trayLabels?.[slot]?.code,item.trayLabels?.[slot]?.service].filter(Boolean).join(' · '),n)));
      picker.disabled=!trays.length;
      picker.onchange=()=>{
        if (picker.value==='') return;
        openProject(null,trays[Number(picker.value)]);
        picker.value='';
      };
      $('odf-doors').replaceChildren(...odf.doors.map((door,i)=>{
        const label=document.createElement('label');
        const input=document.createElement('input');
        input.type='checkbox';
        input.checked=p.doors[i];
        // Update just this door while preserving the other panels.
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
    if (b.rack && rackDetails(b.rack)) $('place-info').append(document.createElement('br'),rackDetails(b.rack));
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
    $('floor-port').parentElement.hidden=!p.id;
    $('floor-port').checked=!!p.floorPort;
  }

  // Validate the whole room before replacing the saved layout.
  function commit(next,index) {
    checkRoom(next,racks);
    remember();
    rooms[current]=next;
    save();
    refresh(index);
  }

  // A restored layout or a cable edit may have replaced a linked rack.
  function refresh(index=selected) {
    racks=rackMap();
    selected=room().places[index]?index:-1;
    status('');
    dirty=true;
    controls();
    paint();
    changed();
  }

  // Place the new object in free space and switch to its plan position.
  function add(p) {
    const r=room(), placed=firstFree(r,racks,{...p,turn:0});
    commit({...r,places:[...r.places,placed]},r.places.length);
    $('placement-tools').open=true;
    if (!isPlan()) changeView('plan');
  }

  // Prepare a candidate layout without mutating the selection.
  function replace(p) {
    const places=room().places.slice();
    places[selected]=p;
    return {...room(),places};
  }
  // The door state belongs to this placement, even when a row is refitted.
  $('door-action').onclick=$('manager-door').onclick=()=>{
    const p=currentPlace();
    // End the temporary 3D inspection so a refitted lid is visible at once.
    commit(replace({...p,doorOpen:!p.doorOpen}),p.doorOpen && !isPlan()?-1:selected);
  };
  $('placements').onchange=e=>select(Number(e.target.value));
  const picker=$('available'),addEquipment=$('add-equipment');
  // Keep saved racks separate from products that create their own bays.
  function equipmentChoices(layout) {
    const placed=new Set(layout.places.flatMap(linkedIds));
    const available=[...racks].filter(([id,r])=>!isBay(r) && !placed.has(id));
    const frames=frameSpec.distributionFrames;
    picker.replaceChildren(new Option('Choose equipment…',''));
    // Empty categories stay out of the menu, including rack-only catalogues.
    function group(label,options) {
      if (!options.length) return;
      const section=document.createElement('optgroup');
      section.label=label;
      section.append(...options);
      picker.append(section);
    }
    group('Saved racks',available.map(([id,r])=>new Option(r.name+' · '+r.units+'U',id)));
    group('Optical distribution frames',frames.map(f=>new Option(f.brand+' '+f.name+' · '+f.part,'frame:'+f.id)));
    picker.disabled=picker.options.length===1;
    addEquipment.disabled=true;
  }
  picker.onchange=()=>{addEquipment.disabled=!picker.value;};
  // Frame entries have a prefix that cannot occur in a saved rack ID.
  addEquipment.onclick=()=>{
    const id=picker.value;
    if (!id) return;
    if (id.startsWith('frame:')) return configureFrame(frameById(id.slice(6)));
    try { add({id}); } catch(e) {status(e.message);}
  };
  // Edit the room alias and orientation independently of the linked project.
  $('placement').onsubmit=e=>{
    e.preventDefault();
    const p={...currentPlace(),x:$('pos-x').valueAsNumber,z:$('pos-z').valueAsNumber,turn:Number($('facing').value)};
    const name=$('alias').value.trim();
    if (p.id && $('floor-port').checked) p.floorPort=true;
    else delete p.floorPort;
    if (p.manager) Object.assign(p,{width:$('space-width').valueAsNumber,depth:$('space-depth').valueAsNumber});
    if (p.manager && !managerFor(p.width)?.covered) delete p.doorOpen;
    if (p.space) Object.assign(p,{space:name,width:$('space-width').valueAsNumber,depth:$('space-depth').valueAsNumber});
    else if (name) p.label=name;
    else delete p.label;
    try { commit(replace(p),selected); } catch(e) {status(e.message);}
  };
  // Remove only this placement, even when the rack appears in other rooms.
  function removeSelected() {
    if (!currentPlace()) return;
    try { commit(unplace(room(),selected),-1); }
    catch (err) { status(err.message); }
  }
  $('unplace').onclick=removeSelected;
  // Carry the current room view into the linked rack's return route.
  function openProject(id,tray) {
    if (tray) {
      trace.close();
      linker.cancel();
      openTray(tray);
      return;
    }
    openRack([...racks.keys()].indexOf(id),{room:current+1,from:mode,roomGrid:pressed(grid)});
  }
  $('open-linked').onclick=()=>openProject(currentPlace().id);
  $('bay-left').onclick=()=>openProject(currentPlace().bays[0]);
  $('bay-right').onclick=()=>openProject(currentPlace().bays[1]);
  let chosenFrame;
  $('odf-cancel').onclick=()=>$('odf-dialog').close();
  // Offer unattached bay projects alongside newly created bays.
  function configureFrame(odf) {
    chosenFrame=odf;
    const f=$('odf-settings').elements;
    $('odf-heading').textContent=odf.brand+' '+odf.name;
    $('odf-part').textContent='Part '+odf.part+' · Specifications ↗';
    $('odf-part').href=odf.source;
    $('odf-size').textContent='2 × '+odf.bay.units+'U · '+[odf.width,odf.depth,odf.height].map(number).join(' × ')+' mm';
    $('odf-error').textContent='';
    const names=new Set([...racks.values()].map(displayName));
    let name=odf.name;
    for (let i=2;names.has(name+' Incoming') || names.has(name+' Outgoing');i++) name=odf.name+' '+i;
    f.name.value=name;
    const used=new Set(room().places.flatMap(linkedIds));
    const available=[...racks].filter(([id,r])=>isBay(r) && bayModel(r)===odf && !used.has(id));
    for (const select of [f.left,f.right]) {
      select.replaceChildren(new Option('Create new bay',''),...available.map(([id,r])=>new Option(displayName(r),id)));
    }
    $('odf-dialog').showModal();
  }
  // Validate the entire frame before registering any new bay projects.
  $('odf-settings').onsubmit=e=>{
    e.preventDefault();
    const odf=chosenFrame,f=e.target.elements,label=f.name.value.trim();
    try {
      if (!label) throw Error('Enter a frame name.');
      const created=new Map();
      const bays=[f.left,f.right].map((field,i)=>{
        if (field.value) return field.value;
        const name=label+(i?' Outgoing':' Incoming');
        if ([...racks.values()].some(r=>r.name===name)) throw Error('Select the existing bay or choose another frame name.');
        const id=crypto.randomUUID();
        created.set(id,newBay(name,odf));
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
  const {sizes,defaults:rowDefaults}=frameSpec.managers;
  for (const field of [start,between,end]) {
    field.add(new Option('None',0));
    for (const size of sizes) {
      const finish=size.covered?'Removable lid':size.clipCover?'Clip-on cover':'Open';
      field.add(new Option([size.name,mm(size.width),finish].join(' · '),size.width));
    }
  }
  $('row-cancel').onclick=()=>dialog.close();
  // Use the actual row as the starting point and preserve any omitted managers.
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
    start.value=existing?(row[0].width??0):rowDefaults.start;
    between.disabled=frames.length===1;
    between.value=existing?(row.slice(1,-1).find(p=>p.manager)?.width??0):rowDefaults.between;
    end.value=existing?(row.at(-1).width??0):rowDefaults.end;
    depth.value=existing?.depth??rowDefaults.depth;
    const projection=$('row-projection');
    projection.disabled=projection.parentElement.hidden=racks.get(currentPlace().id).style==='two-post';
    projection.value=layout.projection;
    // Read one set of measurements for both preview and submission.
    const rowSettings=()=>({start:+start.value,between:+between.value,end:+end.value,depth:depth.valueAsNumber,
      projection:projection.valueAsNumber});
    // Preview the resulting length and flag invalid placements before saving.
    form.oninput=()=>{
      const preview=[];
      let length=0;
      // Include only fitted managers in the row length and order.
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
      try { fitManagers(room(),racks,selected,rowSettings()); }
      catch (err) { $('row-error').textContent=err.message; }
    };
    form.oninput();
    // Keep the same rack selected even if manager indices have changed.
    form.onsubmit=e=>{
      e.preventDefault();
      try {
        const id=currentPlace().id;
        const next=fitManagers(room(),racks,selected,rowSettings());
        commit(next,next.places.findIndex(p=>p.id===id));
        dialog.close();
      } catch(err) { $('row-error').textContent=err.message; }
    };
    dialog.showModal();
  };

  // Use one dimensions form for room creation, resizing and reserved space.
  function settings(kind) {
    const reserve=kind==='reserve', create=kind==='new';
    const defaults=create?newRoom('Room '+(rooms.length+1)):reserve?{name:'Reserved',width:600,depth:600}:room();
    const f=$('room-settings').elements;
    $('room-heading').textContent=reserve?'Reserve floor space':create?'New data room':'Edit room';
    $('room-save').textContent=reserve?'Reserve space':'Save room';
    $('room-error').textContent='';
    $('ceiling').hidden=f.height.disabled=reserve;
    $('room-colours').hidden=reserve;
    const colours=defaults.finishes??roomColours;
    const finish=()=>({...defaults.finishes,tiles:f.tiles.value,walls:f.walls.value});
    // Preview only material changes. Cancel and Escape restore the saved room.
    const preview=kind==='edit' && !isPlan() && view;
    for (const key of ['tiles','walls']) {
      const picker=f[key];
      picker.disabled=reserve;
      picker.value=colours[key];
      const display=()=>picker.nextElementSibling.textContent=picker.value;
      display();
      picker.oninput=()=>{
        display();
        if (preview) preview.previewFinish(finish());
      };
    }
    $('room-dialog').onclose=()=>{
      if (preview && room()===defaults) preview.previewFinish(defaults.finishes);
    };
    for (const key of ['name','width','depth','height']) f[key].value=defaults[key]??'';
    // Apply the submitted dimensions to the selected kind of space.
    $('room-settings').onsubmit=e=>{
      e.preventDefault();
      const dims={width:f.width.valueAsNumber,depth:f.depth.valueAsNumber};
      const name=f.name.value.trim();
      try {
        if (reserve) add({...dims,space:name});
        else {
          const r={...defaults,...dims,name,height:f.height.valueAsNumber};
          if (f.tiles.value!==colours.tiles.toLowerCase() || f.walls.value!==colours.walls.toLowerCase())
            r.finishes=finish();
          if (create) addRoom(r);
          else {
            commit(r,selected);
            if (!isPlan() && ['width','height','depth'].some(k=>r[k]!==defaults[k])) view?.fit();
          }
        }
        $('room-dialog').close();
      } catch(err) { $('room-error').textContent=err.message; }
    };
    $('room-dialog').showModal();
  }

  // Register the incoming layout and open it for editing.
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

  const {draw:drawPlan,highlight,locate}=floorPlan({
    room,active:()=>active() && isPlan(),map:()=>racks,selection:()=>selected,
    runway,select,openProject,startDrag
  });

  // Keep the button in place through both clicks. Only commit a drag once
  // the pointer has travelled far enough to distinguish it from a click.
  function startDrag(e,el,p,i) {
    if (e.button!==0 || !e.isPrimary) return;
    el.setPointerCapture(e.pointerId);
    const wasSelected=selected===i;
    select(i);
    let next;
    const scale=room().width/plan.getBoundingClientRect().width;
    // Convert pixel movement into millimetres on a 10 mm grid.
    const snap=(v,d)=>Math.round((v+d*scale)/10)*10;
    // Preview the candidate placement and flag conflicts during the drag.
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
    // Release drag handlers and restore any uncommitted preview.
    el.onlostpointercapture=()=>{
      el.onpointermove=el.onpointerup=el.onlostpointercapture=null;
      if (next) { locate(el,p); el.classList.remove('invalid'); inspector(); }
    };
    // Commit only the pointer that initiated the drag.
    el.onpointerup=up=>{
      if (up.pointerId!==e.pointerId) return;
      // A press on the current rack might still become a drag.
      if (!next) {
        if (wasSelected && selected===i) select(-1);
        return;
      }
      try { commit(replace(next),i); } catch(err) { status(err.message); }
    };
  }

  return {
    gallery,active,close,open,invalidate,linker,currentRoom:room,refresh,removeSelected,status,canLeave,inTable,
    trace:trace.show,
    get links(){return links;},
    get index(){return current;},
    get selection(){return selected;},
    get cable(){return trace.selected;},
    // Store one-based room and placement numbers in the URL.
    hash:()=>fragment('room',current+1,mode,{
      place:selected<0?null:selected+1,grid:pressed(grid)?null:0,labels:pressed(labels)?null:0
    }),
    // Resolve the export against the latest list of projects.
    importRoom:data=>addRoom(readRoom(data,rackMap())),
    // Include portable references for the current room.
    exportRoom:()=>roomFile(room(),racks),
    // Check every linked room against a proposed rack edit without saving it.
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
