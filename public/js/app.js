import {visibleTypes} from './cable-filter.js';
import {setupToolbars} from './toolbar.js';
import {portLinker} from './editor/port-link.js';
import {rackRoutes} from './core/routes.js';
import {showConnections,preference,cableInspector,editTrace} from './editor/connection-editor.js';
import {$,pressed,setPressed,button,download,mm,quantity,setupFullscreen,watchToggle,setupTraceSpeed} from './ui.js';
import {rackHistory,rackShortcut} from './editor/edit-history.js';
import {fragment,navigation,initialPage} from './navigation.js';
import {baySide,checkRoom,linkedIds} from './core/room.js';
import {setupRooms} from './editor/room-editor.js';
import {openWorkspace} from './workspace.js';
import {setupTrayView} from './editor/tray-view.js';
import {setupLabels} from './editor/labels.js';
import {devices,deviceFor,defaultDevice,variantsFor,bayModel} from './core/catalog.js';
import {displayName,rackDetails,removeDevice,setBatteryLead,growRack,setSecondPsu,newRack,limits,setModule,validate,insert,move,readLayout} from './core/rack.js';
import {clipPositions,shiftClips} from './core/rail-clips.js';
import {batteryPair,address,mount,itemAt,sideOf,orientationOf,railOrientation,facing,span,clearance,isComms,isBay,commsWidth,postDepth,freeUnit,fittedDepth,innerOffset} from './core/mounting.js';
import {groupCatalogue,showContents,showCassettes,showDevice,showPower} from './editor/rack-panel.js';
import {graphics} from './render/graphics.js';

setupToolbars();
setupTraceSpeed();
// Lighting is local to this browser, independent of workspace history.
preference('rack-lights',()=>{},'room-lights');
preference('rack-shadows',()=>{});
watchToggle('lights',on=>document.documentElement.classList.toggle('lights-out',!on));
// Start the private fetch in parallel with the requested 3D modules.
if (new URLSearchParams(location.search).has('demo')) {
  const {openDemo}=await import('./demo/studio.js');
  await openDemo();
} else if (new URLSearchParams(location.search).has('view')) {
  // A shared view never opens the private workspace, even for an editor.
  const {openViewer}=await import('./viewer.js');
  await openViewer();
} else {
  const opening=openWorkspace(),initial=initialPage();
  if (initial.mode && !['plan','fibres','metro','connections'].includes(initial.mode)) graphics(initial.kind).catch(()=>{});
  const storage=await opening;
  if (storage) start(storage,initial);
}

// Bind the editors to one workspace after storage access succeeds.
function start(storage,initial) {
  // Describe a frame independently of its editable project name.
  const styleName = rack => isBay(rack) ? bayModel(rack).name+' bay' : isComms(rack) ? '2-post comms' : '4-post standard';
  let racks = [newRack()], index = 0, selected = null, socket = null, type = defaultDevice;
  let creating = false, view, loadingView, stopCards, pendingMode='iso';
  let rackIds=[], rooms=[], designer, returnRoom;
  let labelSettings=storage.workspace?.labelSettings;
  let appearance='colour',links=[],routedRack;
  const workspace=$('scene').parentElement;
  const trace=cableInspector(workspace,link=>{
    if (link) closeSlot();
    view?.highlight(link);
  },editTracedCable,links=>openLabels(links));
  const linker=portLinker(workspace,trace,closeSlot);
  // Honour older links on the first visit, then use the browser's choice.
  if (initial.labels===false || initial.roomLabels===false) setPressed($('rack-labels'),false);
  const labels=preference('rack-labels',overlays,'room-labels');
  const routes=preference('rack-routes',overlays);

  // Apply the two display choices without rebuilding the rack.
  function overlays() {
    const types=visibleTypes(routes,trace);
    view?.overlays(pressed(labels),types);
  }

  // Show complete rack links and only the local end of each room connection.
  function refreshConnections(force=false) {
    if (!force && routedRack===rack()) return;
    trace.close();
    routedRack=rack();
    const racks=rackMap(),id=rackIds[index];
    const placementRoom=rooms[returnRoom?.id-1];
    links=rackRoutes(id,racks,rooms,placementRoom);
    showConnections({id,racks,rooms,placementRoom,links,linker,openLabels,inspect:trace.show,
      // Rack patching participates in the ordinary undo and room checks.
      commit(next) {
        designer.checkRack(id,validate(next));
        apply(next,selected);
      }
    });
    view?.connections(links,labelSettings);
  }
  const pages=navigation(currentPage,restorePage);
  // Give new racks stable IDs before linking them to a room or saving.
  function rackMap() {
    return new Map(racks.map((r,i)=>{
      rackIds[i] ??= crypto.randomUUID?.() ?? 'rack-'+i;
      return [rackIds[i],r];
    }));
  }
  // Read the active project even after an edit has replaced its layout.
  const rack = () => racks[index];
  // Resolve the selection against the latest layout on every edit.
  const current = () => itemAt(rack(),selected);

  const edits=rackHistory();
  // Room indices are numeric and append-only. Rack IDs are always strings.
  const scope=()=>designer.active()?designer.index:rackIds[index];

  // Save UI state only for the visible project. A room cable can be picked
  // from its rack and a local patch lead can be picked from the room.
  function snapshot(id) {
    const visible=id===scope();
    if (typeof id==='number') return {room:rooms[id],place:visible?designer.selection:undefined};
    const state={rack:racks[rackIds.indexOf(id)]};
    if (visible) Object.assign(state,{selected,socket,rail:$('mount-side').value,orientation:$('mount-orientation').value,mode:view?.mode || pendingMode});
    return state;
  }

  // Reflect the active project's stacks in the normal and full-screen views.
  function historyButtons() {
    const prefix=designer.active()?'room-':'';
    for (const action of ['undo','redo']) $(prefix+action).disabled=!edits.can(scope(),action);
  }

  // Save the pre-edit layout, grouping keystrokes from the same field.
  function remember(group,id=scope()) {
    edits.record(id,snapshot(id),group,scope());
    historyButtons();
  }

  // Redraw the visible project after an edit to either end of a link.
  function refreshEdit(state={}) {
    save();
    if (designer.active()) {
      designer.refresh(state.place);
      trayView.refresh();
      return;
    }
    trace.close();
    routedRack=null;
    if (state.mode) {
      selected=state.selected;
      socket=state.socket;
      $('mount-side').value=state.rail;
      $('mount-orientation').value=state.orientation;
    }
    if (!current()) selected=socket=null;
    render();
    trayView.refresh();
    if (state.mode && state.mode!==(view?.mode || pendingMode)) orient(state.mode);
  }

  // Check against the latest linked projects before moving either stack.
  function restoreEdit(action) {
    const id=edits.owner(scope(),action);
    if (id===undefined) return;
    const state=edits.step(scope(),action,snapshot(id),(rack,next)=>{
      if (next.room) checkRoom(next.room,rackMap());
      else designer.checkRack(id,validate(rack));
    });
    if (state.room) rooms[id]=state.room;
    else racks[rackIds.indexOf(id)]=state.rack;
    refreshEdit(id===scope()?state:undefined);
  }

  // Keep feedback visible when moving between the gallery and editor.
  function notify(message='') {
    $('notice').textContent = $('gallery-status').textContent = message;
  }

  // Persist rooms together with their rack references.
  function save() {
    try {
      rackMap();
      designer?.invalidate();
      storage.save({racks,rackIds,rooms,labelSettings});
      notify();
    } catch {
      notify('Local storage unavailable. Export your layout to keep it.');
      $('room-status').textContent=$('notice').textContent;
    }
  }

  // Retain the requested view while the renderer loads.
  function orient(mode) {
    pendingMode=mode;
    for (const el of document.querySelectorAll('[data-view]'))
      el.setAttribute('aria-pressed',el.dataset.view===mode);
    if (mode !== 'detail' && mode !== 'face') $('camera').value = mode;
    view?.orient(mode,current(),socket);
    pages.changed();
  }

  // Select by mounting address and clear any previous socket focus.
  function select(location) {
    linker.cancel();
    trace.close();
    if (!location || !selected || location.u!==selected.u || sideOf(location)!==sideOf(selected)) {
      for (const panel of document.querySelectorAll('main .right details')) panel.open=false;
    }
    selected=location ? address(location.u,location.side) : null;
    if (selected) setMount(current());
    socket=null;
    render();
  }

  // List picks and explicit placements can be on the far side of the rack.
  // Leave manual 3D picks and isolated device inspections at their own angle.
  function reveal(location) {
    select(location);
    const mode=view?.mode || pendingMode;
    if ((mode==='front' || mode==='iso') && facing(current())<0) orient('rear');
    if (mode==='rear' && facing(current())>0) orient('front');
  }

  // Keep the picker inside the visible workspace when the sidebar is off screen.
  const sidebar=document.querySelector('main .right'),slot=$('slot');
  const compact=matchMedia('(min-width:781px) and (max-width:1050px)');
  function dockSlot() {
    const floating=compact.matches || workspace.classList.contains('full-screen');
    if (floating) workspace.append(slot);
    else sidebar.prepend(slot);
  }
  compact.addEventListener('change',dockSlot);
  groupCatalogue($('slot-item'));
  workspace.querySelector('.hint span').textContent='Click a fibre, RJ45 or power port to link · Click an empty U to add';
  $('scene').setAttribute('aria-label',$('scene').getAttribute('aria-label')+' Click a fibre, RJ45 or power port to link or an empty rail number to add equipment.');

  // Keep the rail address separate from the device's choice of fixing face.
  function setMount(location) {
    $('mount-side').value=sideOf(location);
    $('mount-orientation').value=orientationOf(location);
    delete $('mount-orientation').dataset.manual;
  }

  // Both pickers use the original placement form. Pin its bottom U until
  // the user explicitly changes the position or leaves the selection.
  function selectUnit(location) {
    linker.cancel();
    if (selected) select(null);
    else trace.close();
    for (const panel of sidebar.querySelectorAll('details')) panel.open=false;
    dockSlot();
    sidebar.scrollTop=0;
    setMount(location);
    $('unit').value=location.u;
    delete $('unit').dataset.suggested;
    $('slot-title').textContent='Add at U'+location.u;
    $('slot-item').value='';
    slot.hidden=false;
    fit();
    slot.scrollIntoView({block:'nearest'});
  }

  // A vacant slot is transient and never enters the saved device selection.
  function closeSlot() {
    if (slot.hidden) return;
    slot.hidden=true;
    view?.markUnit(null);
  }
  $('slot-close').onclick=()=>{
    closeSlot();
    chooseUnit();
    $('scene').focus({preventScroll:true});
  };
  // Use the natural direction on a new rail unless the user has already
  // chosen a face. The empty-U picker shares the library's placement form.
  for (const prefix of ['slot','mount','move']) {
    const side=$(prefix+'-side'),orientation=$(prefix+'-orientation');
    const control=prefix==='move'?orientation:$('mount-orientation');
    // Preserve a hand-entered U when either mounting choice changes.
    function updatePlacement() {
      if (prefix==='move') return;
      $('mount-side').value=side.value;
      control.value=orientation.value;
      const unit=$('unit');
      chooseUnit(slot.hidden && (!unit.value || unit.dataset.suggested===unit.value));
    }
    side.onchange=()=>{
      if (!control.dataset.manual) orientation.value=railOrientation(side.value);
      updatePlacement();
    };
    orientation.onchange=()=>{
      control.dataset.manual='true';
      updatePlacement();
    };
  }
  $('slot-item').onchange=()=>chooseType($('slot-item').value);

  // Find a free span with enough depth on the chosen rail.
  function suggestedUnit() {
    const device=devices[type];
    return freeUnit(rack(),span(type),$('mount-side').value,device.depth,fittedDepth(device),$('mount-orientation').value);
  }

  // Restrict the bottom U so the entire device fits within the rack.
  function chooseUnit(autoPlace=true) {
    const size = span(type);
    $('unit').max = rack().units-size+1;
    if (autoPlace) {
      $('unit').value=suggestedUnit() ?? '';
      $('unit').dataset.suggested=$('unit').value;
    }
    $('mount-label').textContent = size===1 ? 'Mount at' : 'Bottom U';
    fit();
  }

  // Run the actual insertion checks without committing a change.
  function fit() {
    const u = $('unit').valueAsNumber;
    const side=$('mount-side').value,orientation=$('mount-orientation').value;
    let message = '';
    try {
      if (!Number.isInteger(u) && suggestedUnit()===null) {
        // A too-deep device needs a different rail or frame, even in an empty rack.
        insert({...rack(),items:[]},type,1,side,orientation);
        throw Error('No free '+span(type)+'U position on these rails for this device.');
      }
      insert(rack(),type,u,side,orientation);
    } catch (error) {
      message = error.message;
    }
    $('fit').textContent = message;
    $('place').disabled = !!message;
    if (slot.hidden) return;
    $('slot-orientation').value=orientation;
    const chosen=!!$('slot-item').value;
    const size=chosen ? span(type) : 1;
    const range='U'+u+(size>1?'–U'+(u+size-1):'');
    $('slot-side').value=side;
    $('slot-add').disabled=!chosen || !!message;
    $('slot-add').textContent='Add at '+range;
    $('slot-fit').classList.toggle('invalid',chosen && !!message);
    $('slot-fit').textContent=!chosen ? 'Multi-unit items extend upwards from U'+u+'.' :
      message || devices[type].brand+' · '+devices[type].depth+' mm deep';
    view?.markUnit(mount(u,side,orientation),message ? 1 : size);
  }

  // Count fitted modules including those with empty labels.
  function moduleTotal() {
    const count = current().modules.filter(label=>label!==null).length;
    const {bays,fibres}=devices[current().type].module;
    $('module-total').textContent = count+' / '+bays.length+' · '+(count*fibres)+'F';
  }

  // Keep the input nodes in place so typing and tabbing do not interrupt the camera or focus.
  function showBays(device) {
    const bays=$('bays');
    if (bays.dataset.model===current().type) return;
    bays.dataset.model=current().type;
    bays.replaceChildren();
    $('module-title').textContent=device.module.name;
    const spec=$('module-spec');
    spec.textContent=device.module.type+(device.moduleSource?' ↗':'');
    if (device.moduleSource) spec.href=device.moduleSource;
    else spec.removeAttribute('href');
    for (const [i,{name:position}] of device.module.bays.entries()) {
      const bay = document.createElement('div');
      const label = document.createElement('label');
      const fitted = document.createElement('input');
      fitted.type = 'checkbox';
      const text = document.createElement('input');
      text.type = 'text';
      text.maxLength = device.module.labelLimit;
      text.setAttribute('aria-label',position+' module label');
      label.append(fitted,position);
      bay.append(label,text);
      $('bays').append(bay);
      let typing;
      // Start a fresh undo group on each visit to a label.
      text.onfocus=()=>{typing=Symbol();};
      // Redraw only the labels when the physical arrangement is unchanged.
      function updateModule(event) {
        const next=setModule(rack(),selected,i,fitted.checked ? text.value : null);
        remember(event?.target===text?typing:null);
        racks[index]=next;
        save();
        moduleTotal();
        refreshConnections();
        if (event?.target===text) view?.updateLabels(current());
        else view?.update(rack(),current(),socket);
      }
      // An empty bay has no label to persist.
      fitted.onchange = ()=>{
        text.disabled = !fitted.checked;
        text.placeholder = fitted.checked ? 'Label' : 'Empty';
        if (!fitted.checked) text.value = '';
        updateModule();
      };
      text.oninput = updateModule;
    }
  }

  // Restore the bay controls for the selected chassis.
  function showModules(item,device) {
    $('module-editor').hidden = !item.modules;
    if (item.modules) {
      showBays(device);
      moduleTotal();
      item.modules.forEach((label,i)=>{
        const [toggle,text] = $('bays').children[i].querySelectorAll('input');
        toggle.checked = label!==null;
        text.value = label ?? '';
        text.disabled = !toggle.checked;
        text.placeholder = toggle.checked ? 'Label' : 'Empty';
      });
    }
  }

  // A view change clears any previous socket focus unless a specific inlet is requested.
  function chooseView(mode,inlet=null) {
    socket=inlet;
    render();
    orient(mode);
  }

  // Focus the detail camera on a specific power connector.
  function inspectSocket(i) {
    chooseView('detail',i);
  }

  // Synchronise the editor panels, scene and URL from one selection.
  function render() {
    closeSlot();
    historyButtons();
    const r = rack();
    const item = current();
    $('rack-title').textContent = displayName(r);
    const details=rackDetails(r);
    $('rack-details').textContent=details;
    $('rack-details').hidden=!details;
    $('dimensions').textContent = `${r.units}U  ·  ${r.width} × ${r.depth} mm`;
    $('rack-style').textContent = styleName(r);
    $('spacing-label').textContent = isComms(r) ? 'Post depth' : 'Rail spacing';
    $('spacing').textContent = mm(isComms(r) ? postDepth : clearance(r));
    showContents(r,item,reveal);
    refreshConnections();
    chooseUnit();
    $('inspection').hidden = !item;
    if (item) {
      const device=deviceFor(item);
      showDevice(r,item,device);
      showCassettes(item,device,updated=>{
        const items=r.items.map(part=>part===item?updated:part);
        apply(validate({...r,items}),selected);
      },slot=>openTray({item,slot}));
      showModules(item,device);
      showPower(r,item,device,socket,inspectSocket);
    }
    view?.update(r,item,socket);
    pages.changed();
  }

  // Record a validated change and move focus to its result.
  function apply(next,location=null,focus=select) {
    remember();
    racks[index] = next;
    save();
    focus(location);
  }

  // Return to project browsing and refresh the preview cards.
  function showGallery() {
    linker.cancel();
    trace.close();
    designer.gallery();
    returnRoom=null;
    pages.changed();
    view?.stopFlashing();
    $('paste-layout').hidden = $('gallery').hidden = false;
    document.querySelector('main').hidden = true;
    $('share').hidden = $('browse').hidden = $('export').hidden = true;
    $('search').value = '';
    const list = $('projects');
    list.replaceChildren();
    const images = racks.map((layout,i)=>{
      const card = button('',()=>openRack(i));
      const image = document.createElement('canvas');
      image.width=480;
      image.height=320;
      image.setAttribute('aria-hidden','true');
      const name = document.createElement('strong');
      name.textContent = displayName(layout);
      const meta = document.createElement('span');
      meta.textContent = `${styleName(layout)} · ${layout.units}U · ${layout.width} × ${layout.depth} mm · ${quantity(layout.items.length,'device')}`;
      const details=rackDetails(layout);
      if (details) meta.append(document.createElement('br'),details);
      card.append(image,name,meta);
      list.append(card);
      return image;
    });
    stopCards?.();
    graphics('rack').then(({previews})=>{
      if (!$('gallery').hidden && images[0]?.isConnected) stopCards=previews(racks,images);
    }).catch(()=>notify('3D previews unavailable. You can still open a rack.'));
    $('gallery-status').textContent = $('notice').textContent;
    window.scrollTo(0,0);
  }

  // Filter gallery cards in place to keep existing WebGL previews.
  $('search').oninput = event=>{
    const query = event.target.value.trim().toLowerCase();
    const cards = [...$('projects').children,...$('rooms').children];
    cards.forEach(card=>{card.hidden = !card.textContent.toLowerCase().includes(query);});
    $('gallery-status').textContent = cards.every(card=>card.hidden) ? 'No matching projects.' : '';
  };
  $('browse').onclick = ()=>{if (designer.canLeave()) showGallery();};
  document.querySelector('.brand').onclick = event=>{
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (designer.canLeave()) showGallery();
  };

  // Initialise WebGL once and ignore late results after leaving the rack.
  function loadRackView() {
    if (view || loadingView) return;
    loadingView=graphics('rack').then(({createView,previews})=>{
      const canvas=$('scene');
      if (document.querySelector('main').hidden) return;
      view=createView(canvas,select,trace.show,selectUnit,linker,openTray);
      view.connections(links,labelSettings);
      overlays();
      view.setProject(rackIds[index],baySide(rooms,rackIds[index]));
      view.update(rack(),current(),socket);
      view.style(appearance);
      view.setGrid(pressed($('grid')));
      orient(pendingMode);
      previews();
    }).catch(()=>notify('3D view requires WebGL. Rack editing and export are available.'))
      .finally(()=>{loadingView=null;});
  }

  // Restore valid view options and remember the route back to a linked room.
  function openRack(i,options={}) {
    for (const panel of document.querySelectorAll('main .right details')) panel.open=false;
    stopCards?.();
    if (document.fullscreenElement===$('room-stage')) document.exitFullscreen().catch(()=>{});
    roomFull(false);
    designer.close(options.room);
    const room=rooms[options.room-1];
    const place=room?.places.findIndex(p=>linkedIds(p).includes(rackIds[i]));
    returnRoom=place>=0?{id:options.room,place,mode:options.from,grid:options.roomGrid}:null;
    $('back-room').hidden=!returnRoom;
    $('new-room').hidden=true;
    $('paste-layout').hidden = $('gallery').hidden = true;
    document.querySelector('main').hidden = false;
    $('share').hidden = !storage.share;
    $('browse').hidden = $('export').hidden = false;
    window.scrollTo(0,0);
    index = i;
    routedRack=null;
    if (!rackIds[i]) save();
    view?.setProject(rackIds[i],baySide(rooms,rackIds[i]));
    selected=itemAt(rack(),options) ? address(options.u,options.side) : null;
    setMount(current());
    const mode=!current() && ['face','detail'].includes(options.mode) ? 'iso' : options.mode || 'iso';
    socket=mode==='detail' && Number.isInteger(options.socket) &&
      deviceFor(current()).sockets[options.socket]!=null ? options.socket : null;
    if (options.library && Object.hasOwn(devices,options.library)) type=options.library;
    for (const card of $('catalog').children) card.setAttribute('aria-pressed',card.dataset.device===type);
    render();
    setStyle(options.style || appearance);
    setPressed($('grid'),options.grid??pressed($('grid')));
    view?.setGrid(pressed($('grid')));
    orient(mode);
    loadRackView();
  }
  // Return to the source placement with its previous display options.
  $('back-room').onclick=()=>{
    if (!returnRoom) return;
    view?.stopFlashing();
    linker.cancel();
    designer.open(returnRoom.id-1,returnRoom.place,returnRoom.mode,returnRoom);
  };

  // Describe the active editor for browser navigation.
  function currentPage() {
    if (designer.active()) return designer.hash();
    if (!$('gallery').hidden) return '#projects';
    return fragment('rack',rackIds[index],view?.mode || pendingMode,{
      u:selected?.u, side:selected?.side, socket, style:appearance==='colour'?null:appearance, grid:pressed($('grid'))?null:0,
      library:type===defaultDevice?null:type, room:returnRoom?.id,from:returnRoom?.mode,
      roomGrid:returnRoom?.grid===false?0:null,roomLabels:returnRoom && !pressed(labels)?0:null
    });
  }

  // Resolve a saved route against the current projects.
  function restorePage(page) {
    if (!designer.canLeave()) return;
    view?.stopFlashing();
    // Native fullscreen needs a user gesture. On reload, use our CSS equivalent.
    const roomPage=page.kind==='room' && rooms[page.id-1];
    const rackPage=page.kind==='rack' && rackIds.includes(page.id);
    if (document.fullscreenElement && (!page.full ||
        document.fullscreenElement!==(roomPage ? $('room-stage') : workspace)))
      document.exitFullscreen().catch(()=>{});
    roomFull(!!(roomPage && page.full));
    rackFull(!!(rackPage && page.full));
    if (roomPage) {
      linker.cancel();
      designer.open(page.id-1,page.place-1,page.mode,page);
    } else if (rackPage) {
      openRack(rackIds.indexOf(page.id),{...page,library:page.library || defaultDevice});
    } else showGallery();
  }

  // Expose dimensions appropriate to the selected frame type.
  function showStyle(event) {
    const form = $('configure').elements;
    const comms = form.rackStyle.value === 'two-post';
    if (event) {
      // Remember the two styles separately if the user toggles back.
      form.width.dataset[comms?'four':'two']=form.width.value;
      form.width.value=form.width.dataset[comms?'two':'four'] ?? (comms?commsWidth:newRack().width);
    }
    $('width-label').textContent = comms ? 'Base width (mm)' : 'Width (mm)';
    $('depth-label').textContent = comms ? 'Total foot depth (mm)' : 'Depth (mm)';
    $('plates-field').hidden = $('open-field').hidden = comms;
    $('inner-field').hidden=form.innerOffset.disabled=comms || (!creating && isBay(rack()));
    $('foot-field').hidden = form.rearFoot.disabled = !comms;
    $('inset-field').hidden = form.inset.disabled = comms;
    $('style-hint').textContent = comms
      ? 'Measure the rear foot from the centre of the posts to the back edge. Leave blank for equal feet. The 2U base and 1U header are outside the usable height.'
      : 'Outer inset is measured from each frame edge. Inner offset is measured from each outer rail. Enter 0 to omit inner rails.';
    $('error').textContent = '';
  }
  for (const radio of document.querySelectorAll('[name=rackStyle]')) radio.onchange = showStyle;

  // Populate the rack form and protect fixed distribution frame dimensions.
  function configure(isNew) {
    creating = isNew;
    const values = isNew ? newRack('Rack '+(racks.length+1)) : rack();
    $('title').textContent = isNew ? 'New rack' : 'Edit rack';
    const inputs = $('configure').elements;
    inputs.name.value = values.name;
    for (const key of ['assetId','location']) inputs[key].value=values[key]??'';
    inputs.rearFoot.value=values.rearFoot??'';
    inputs.rearFoot.min=postDepth/2;
    inputs.innerOffset.value=innerOffset(values);
    inputs.innerOffset.placeholder='Auto';
    delete inputs.width.dataset.two;
    delete inputs.width.dataset.four;
    for (const [field,[min,max]] of Object.entries(limits)) {
      Object.assign(inputs[field],{min,max,value:values[field]});
    }
    $('grow').hidden = true;
    $('insert-at').value = $('insert-at').max = values.units+1;
    $('insert-fill').selectedIndex=0;
    // Only offer insertion options when extending an existing rack.
    inputs.units.oninput=()=>{
      $('grow').hidden = creating || inputs.units.valueAsNumber<=values.units;
    };
    const fixed=isBay(values);
    $('clip-fields').hidden=fixed;
    inputs.clipsLeft.value=values.rearClips?.left?.join(', ')??'';
    inputs.clipsRight.value=values.rearClips?.right?.join(', ')??'';
    $('configure').querySelector('.styles').hidden=fixed;
    for (const field of Object.keys(limits)) inputs[field].readOnly=fixed;
    inputs.rackStyle.value = values.style;
    inputs.endPlates.checked = !!values.endPlates;
    inputs.openRear.checked = !!values.openRear;
    showStyle();
    if (fixed) {
      $('plates-field').hidden=$('open-field').hidden=true;
      $('style-hint').textContent=bayModel(values).name+' bay dimensions are fixed by the distribution frame.';
    }
    $('dialog').showModal();
  }

  // Check a resized rack against all of its room placements before accepting it.
  $('configure').onsubmit = event => {
    event.preventDefault();
    const form = event.target.elements;
    const next = {...(creating ? newRack() : rack()),name:form.name.value.trim(),style:!creating && isBay(rack())?'odf':form.rackStyle.value};
    for (const key of ['assetId','location']) {
      const value=form[key].value.trim();
      if (value) next[key]=value;
      else delete next[key];
    }
    if (isComms(next) && form.rearFoot.value!=='') next.rearFoot=form.rearFoot.valueAsNumber;
    else delete next.rearFoot;
    if (!form.innerOffset.disabled && form.innerOffset.value!=='') next.innerOffset=form.innerOffset.valueAsNumber;
    else delete next.innerOffset;
    if (!isComms(next) && form.endPlates.checked) next.endPlates=true;
    else delete next.endPlates;
    if (!isComms(next) && form.openRear.checked) next.openRear = true;
    else delete next.openRear;
    for (const field of Object.keys(limits)) {
      if (!form[field].disabled) next[field] = form[field].valueAsNumber;
    }
    try {
      let location=selected;
      const clips=clipPositions(form.clipsLeft.value,form.clipsRight.value);
      if (clips) next.rearClips=clips;
      else delete next.rearClips;
      if (!creating && next.units>rack().units) {
        const at=$('insert-at').valueAsNumber;
        if (clips) next.rearClips=shiftClips(clips,at,next.units-rack().units);
        next.items=growRack(rack(),next.units,at,$('insert-fill').selectedIndex===1).items;
        if (selected?.u>=at) location=address(selected.u+next.units-rack().units,selected.side);
      }
      validate(next);
      if (!creating) designer.checkRack(rackIds[index],next);
      if (creating) racks.push(next);
      $('dialog').close();
      if (creating) openRack(racks.length-1);
      else {
        apply(next,location);
        orient('iso');
      }
    } catch (error) {
      $('error').textContent = error.message;
    }
  };

  $('new').onclick = ()=>configure(true);
  $('settings').onclick = ()=>configure(false);
  $('cancel').onclick = ()=>$('dialog').close();
  // Export only the open project, with portable references for room links.
  $('export').onclick = ()=>{
    const file=designer.active()?designer.exportRoom():{version:1,rack:rack()};
    download(JSON.stringify(file,null,2),(file.room || file.rack).name);
  };

  // Validate the complete import before adding projects to the workspace.
  function importLayout(text) {
    const data = JSON.parse(text);
    if (data?.room) return designer.importRoom(data);
    const layouts = (Array.isArray(data) ? data : [data]).map(readLayout);
    if (!layouts.length) throw Error('No layouts found.');
    for (const layout of layouts) racks.push(layout);
    if (layouts.length===1) openRack(racks.length-1);
    else {
      save();
      showGallery();
    }
  }
  // Discard previous import errors when starting a new paste.
  $('paste-layout').onclick = ()=>{
    $('layout-error').textContent = '';
    $('layout-text').value = '';
    $('layout-dialog').showModal();
  };
  $('paste-cancel').onclick = ()=>$('layout-dialog').close();
  // Keep invalid input available for correction.
  $('paste-form').onsubmit = event=>{
    event.preventDefault();
    try {
      importLayout($('layout-text').value);
      $('layout-text').value = '';
      $('layout-dialog').close();
    } catch (error) {
      $('layout-error').textContent = 'Import failed. '+error.message;
    }
  };
  $('import').onclick = ()=>$('file').click();
  // Read the selected JSON locally and allow a corrected file to be selected again.
  $('file').onchange = async event=>{
    const file = event.target.files[0];
    if (!file) return;
    try {
      importLayout(await file.text());
    } catch (error) {
      notify('Import failed. '+error.message);
    }
    event.target.value = '';
  };

  // Selecting a card or a grouped option updates the same device and fit checks.
  function chooseType(id) {
    const unit=$('unit');
    type=id;
    if (!slot.hidden) $('slot-item').value=id;
    for (const card of $('catalog').children) card.setAttribute('aria-pressed',card.dataset.device===id);
    chooseUnit(!unit.value || unit.dataset.suggested===unit.value);
    pages.changed();
  }

  for (const [id,device] of Object.entries(devices)) {
    const el = button('',()=>chooseType(id));
    el.dataset.device = id;
    el.setAttribute('aria-pressed',id===type);
    el.innerHTML = '<canvas width="310" height="130" aria-hidden="true"></canvas><span><small></small><strong></strong><small></small></span>';
    const [brand,name,description]=el.lastChild.children;
    brand.textContent=device.brand;
    name.textContent=device.name;
    description.textContent=device.type;
    $('catalog').append(el);
  }
  $('unit').oninput=()=>{
    closeSlot();
    fit();
  };
  // Share validation and selection behaviour between adding and moving equipment.
  function place(event) {
    event.preventDefault();
    const adding=event.target.id==='add';
    const u=$(adding?'unit':'destination').valueAsNumber;
    const prefix=adding?'mount':'move';
    const side=$(prefix+'-side').value,orientation=$(prefix+'-orientation').value;
    try {
      const next=adding ? insert(rack(),type,u,side,orientation) : move(rack(),selected,u,side,orientation);
      apply(next,address(u,side),reveal);
    } catch (error) { notify(error.message); }
  }
  $('add').onsubmit=$('move').onsubmit=place;
  // Validate the replacement and retain the previous model on failure.
  $('variant').onchange = event=>{
    const item=current(), type=event.target.value;
    if (!item || !variantsFor(devices[item.type]).includes(type)) return;
    try {
      const items=rack().items.map(part=>part===item ? {...part,type} : part);
      apply(validate({...rack(),items}),selected);
    } catch (error) {
      event.target.value=item.type;
      notify(error.message);
    }
  };
  // Update the selected row without resetting the camera or rebuilding the list.
  $('device-label').onchange = event=>{
    const item = current();
    if (!item) return;
    const label = event.target.value.trim();
    if (label===(item.label || '')) {
      event.target.value=label;
      return;
    }
    remember();
    if (label) item.label = label;
    else delete item.label;
    const row = $('contents').querySelector('[aria-pressed=true]');
    row.lastChild.textContent = label || devices[item.type].name;
    event.target.value = label;
    save();
    refreshConnections(true);
    view?.update(rack(),item,socket);
  };
  // Save the indicator state on this device independently of the model cache.
  $('status-led').onchange = event=>{
    remember();
    current().statusLed = event.target.value;
    save();
    view?.update(rack(),current(),socket,true);
  };
  // Restore the toggle if the pair cannot accommodate a lead.
  $('battery-lead').onchange=event=>{
    try { apply(setBatteryLead(rack(),selected,event.target.checked),selected); }
    catch (error) {
      event.target.checked=!event.target.checked;
      notify(error.message);
    }
  };
  // The cable geometry belongs to the lower unit even when selected from the UPS.
  $('inspect-lead').onclick=()=>{
    const {battery}=batteryPair(rack(),current());
    selected=address(battery.u,battery.side);
    inspectSocket(0);
  };
  $('second-psu').onchange = event=>apply(setSecondPsu(rack(),selected,event.target.checked),selected);
  $('fit-all-psus').onclick = ()=>apply(setSecondPsu(rack(),null,true,current().type),selected);
  // Preserve the original selection for undo when deleting a device.
  function removeSelected() {
    const item=current();
    if (!item) return;
    apply(removeDevice(rack(),item));
  }
  $('remove').onclick=removeSelected;
  // Keep the linked rack as the history owner when editing from a room.
  function commitRack(id,next) {
    designer.checkRack(id,validate(next));
    remember(null,id);
    racks[rackIds.indexOf(id)]=next;
    refreshEdit();
  }

  // A room trace can show a rack-local patch and a rack trace can show
  // part of a room run. Edit the original layout, preserving the open view.
  function editTracedCable({cable,room,id,picks}) {
    const map=rackMap();
    const context={racks:map,rooms};
    if (!room) {
      id??=rackIds[racks.findIndex(r=>r.cables?.includes(cable))];
      if (!id) return;
      const placementRoom=designer.active()?designer.currentRoom():rooms[returnRoom?.id-1];
      editTrace({...context,id,placementRoom,commit:next=>commitRack(id,next)},cable,picks);
      return;
    }
    const owner=rooms.indexOf(room);
    if (owner<0) return;
    editTrace({...context,room,commitRack,commit(next,pending) {
      checkRoom(next,map);
      remember(null,owner);
      for (const [item,deviceId] of pending) item.deviceId=deviceId;
      rooms[owner]=next;
      refreshEdit();
    }},cable,picks);
  }

  // Resolve the actual saved lead by identity. A traced splice may highlight
  // several other leads, but only the one the user picked is removed.
  function removeCable(link) {
    if (link.input) throw Error('This incoming cable follows the fitted ODF trays.');
    const {cable,batteryItem}=link;
    const roomIndex=rooms.findIndex(r=>r.cables?.includes(cable));
    if (roomIndex!==-1) {
      const room=rooms[roomIndex];
      const next={...room,cables:room.cables.filter(c=>c!==cable)};
      checkRoom(next,rackMap());
      remember(null,roomIndex);
      rooms[roomIndex]=next;
    } else {
      const i=racks.findIndex(r=>batteryItem?r.items.includes(batteryItem):r.cables?.includes(cable));
      if (i===-1) throw Error('Select the cable again.');
      const r=racks[i];
      const next=batteryItem?setBatteryLead(r,batteryItem,false):{...r,cables:r.cables.filter(c=>c!==cable)};
      designer.checkRack(rackIds[i],validate(next));
      remember(null,rackIds[i]);
      racks[i]=next;
    }
    // Clear any selection behind the cable before another delete is possible.
    selected=socket=null;
    refreshEdit({place:-1});
  }

  // Buttons and keyboard shortcuts use the same active editor and validation.
  function command(action) {
    try {
      if (action!=='remove') return restoreEdit(action);
      const cable=designer.active()?designer.cable:trace.selected;
      if (cable) removeCable(cable);
      else if (designer.active()) designer.removeSelected();
      else removeSelected();
    } catch (error) {
      if (designer.active()) designer.status(error.message);
      else notify(error.message);
    }
  }
  for (const action of ['undo','redo']) {
    $(action).onclick=$('room-'+action).onclick=()=>command(action);
  }
  document.addEventListener('keydown',event=>{
    if ((!designer.active() && document.querySelector('main').hidden) || document.querySelector('dialog[open]')) return;
    if (designer.active() && designer.inTable()) return;
    const action=rackShortcut(event);
    const draft=designer.active()?designer.linker:linker;
    if ((event.key==='Escape' || action==='remove') && draft.cancel()) {
      event.preventDefault();
      return;
    }
    if (event.key==='Escape' && !slot.hidden && !designer.active()) $('slot-close').click();
    if (!action) return;
    event.preventDefault();
    if (!event.repeat) command(action);
  });
  for (const [id,mode] of [['inspect','detail'],['face','face']]) $(id).onclick=()=>chooseView(mode);
  for (const el of document.querySelectorAll('[data-view]')) el.onclick=()=>chooseView(el.dataset.view);

  // Keep the shading controls and scene in sync across view changes.
  function setStyle(mode) {
    appearance=mode;
    for (const el of document.querySelectorAll('[data-style]')) el.setAttribute('aria-pressed',el.dataset.style===mode);
    view?.style(mode);
    pages.changed();
  }
  for (const el of document.querySelectorAll('[data-style]')) el.onclick=()=>setStyle(el.dataset.style);
  $('grid').onclick = event=>{view?.setGrid(pressed(event.currentTarget));pages.changed();};
  $('fit-view').onclick = ()=>view?.fit();
  $('camera').onchange = event=>orient(event.target.value);
  const rackFull=setupFullscreen(workspace,$('fullscreen'),()=>{
    dockSlot();
    pages.changed();
  });
  const roomFull=setupFullscreen($('room-stage'),$('room-fullscreen'),pages.changed);

  if (storage.workspace) ({racks,rackIds,rooms}=storage.workspace);
  document.body.classList.remove('loading');
  if (storage.share) {
    $('share').onclick=async()=>{
      const room=designer.active();
      const project=room?designer.currentRoom():rack();
      const {shareDialog}=await import('./editor/sharing.js');
      shareDialog(project,room,storage.share);
    };
  }
  // A tray can be opened inside a room or from its bay project. Prefer the
  // room used to enter the rack, and preserve the owner of existing leads.
  function trayRoom(id) {
    if (designer.active()) return designer.currentRoom();
    const placed=rooms.filter(r=>r.places.some(p=>linkedIds(p).includes(id)));
    return placed.find(r=>r===rooms[returnRoom?.id-1])??(placed.length===1?placed[0]:undefined);
  }
  const trayView=setupTrayView({
    context:id=>({rack:racks[rackIds.indexOf(id)],links:designer.active()?designer.links:links,
      settings:labelSettings}),
    save(id,item,updated) {
      const rack=racks[rackIds.indexOf(id)];
      commitRack(id,{...rack,items:rack.items.map(part=>part===item?updated:part)});
    },
    connect(id,port) {
      editTracedCable({id,room:trayRoom(id),picks:[port]});
    },
    edit:editTracedCable,
    trace:link=>designer.active()?designer.trace(link):trace.show(link)
  });
  function openTray(target) {
    linker.cancel();
    trace.close();
    trayView.open({...target,id:target.id??rackIds[index]});
  }
  const openLabels=setupLabels(labelSettings,(settings,changes)=>{
    labelSettings=settings;
    if (!changes.size) return refreshEdit();
    // A filtered batch may span room leads and several racks. Snapshot each
    // owner once, retaining object identity for further edits in this dialog.
    function applyLabels(owner,id) {
      const affected=owner.cables?.filter(cable=>changes.has(cable));
      if (!affected?.length) return;
      remember(null,id);
      for (const cable of affected) {
        const profile=changes.get(cable);
        if (Object.keys(profile).length) cable.printLabel=profile;
        else delete cable.printLabel;
      }
    }
    racks.forEach((rack,i)=>applyLabels(rack,rackIds[i]));
    rooms.forEach(applyLabels);
    refreshEdit();
  },()=>designer.active()?designer.links:$('gallery').hidden?links:[]);
  designer=setupRooms({rooms,rackMap,labelProfile:()=>labelSettings,save,openRack,remember,historyButtons,changed:pages.changed,canShare:!!storage.share,demo:storage.demo,
    commitRack,editTracedCable,openLabels,openTray,
    // Register both bay projects with the same IDs used by the room.
    addBays(entries) {
      for (const [id,bay] of entries) {
        rackIds.push(id);
        racks.push(bay);
      }
    }
  });
  pages.restore();
}
