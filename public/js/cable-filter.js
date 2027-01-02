import {devices} from './core/catalog.js';
import {button,svg,pressed,setPressed} from './ui.js';
import {cableFamily,cableFamilies} from './core/cables.js';

const filters=new WeakMap();

// A master toggle hides the selected types without discarding the selection.
export function visibleTypes(toggle,trace) {
  const types=pressed(toggle)?filters.get(toggle).selection():new Set();
  if (trace?.selected && !types.has(cableFamily(trace.selected))) trace.close();
  return types;
}

// An explicit trace from a port or list reveals the requested type only.
export function revealCable(toggle,link) {
  const family=cableFamily(link);
  const visible=visibleTypes(toggle);
  if (!visible.has(family)) filters.get(toggle).select(new Set([...visible,family]));
}

// Only the cable section depends on installed runs or fixed leads.
export function showCableControl(toggle,links,racks) {
  toggle.hidden=!links.length && !racks.some(r=>r?.items.some(item=>item.batteryLead || devices[item.type].geometry.lead));
  filters.get(toggle)?.update();
}

// Associate the menu with its canvas so offscreen demo cameras and cable
// flights retain their own presentation without changing editor preferences.
const layersByCanvas=new WeakMap();
export function sceneLayers(canvas,refresh) {
  const state=layersByCanvas.get(canvas);
  if (state) state.refresh=refresh;
  return state?.visible??{racks:true,devices:true,managers:true,floor:true,runway:true};
}

// Store the subset alongside the existing rack or room visibility preference.
export function setupCableFilter(toggle) {
  const key='vertex-view:'+toggle.id+'-types';
  let selected=new Set(cableFamilies);
  try {
    const saved=JSON.parse(localStorage.getItem(key));
    const valid=cableFamilies.filter(name=>saved?.includes(name));
    if (valid.length) selected=new Set(valid);
  } catch {}

  const wrap=document.createElement('div'),menu=document.createElement('div');
  wrap.className='cable-controls';
  menu.className='cable-types';
  menu.id=toggle.id+'-types';
  menu.setAttribute('role','group');
  menu.setAttribute('aria-label','Visible layers');
  const arrow=button('Layers',()=>open(menu.hidden));
  arrow.className='layer-toggle';
  arrow.setAttribute('aria-controls',menu.id);
  const icon=svg('svg',{'aria-hidden':'true',viewBox:'0 0 24 24'});
  icon.append(svg('path',{d:'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5'}));
  arrow.prepend(icon);
  toggle.before(wrap);
  wrap.append(arrow,menu);

  const room=toggle.id==='room-routes';
  const canvas=document.getElementById(room?'room-scene':'scene');
  const state={visible:{}};
  layersByCanvas.set(canvas,state);
  const classes={racks:'Racks',devices:'Devices',tags:'Cable tags',managers:'Rear clips'};
  if (room) Object.assign(classes,{managers:'Cable managers',runway:'Fibre runway',floor:'Floor and walls'});
  const layerKey='vertex-view:'+toggle.id+'-layers';
  let hidden=[];
  try {
    const saved=JSON.parse(localStorage.getItem(layerKey));
    if (Array.isArray(saved)) hidden=saved;
  } catch {}
  const controls=Object.entries(classes).map(([id,label])=>{
    state.visible[id]=!hidden.includes(id);
    const control=button(label,()=>{
      state.visible[id]=!state.visible[id];
      apply();
    });
    control.dataset.layer=id;
    menu.append(control);
    return control;
  });
  // The runway editor and the pop-out control the same fitted channel.
  const runway=room && document.getElementById('show-runway');
  if (runway) {
    runway.checked=state.visible.runway;
    runway.addEventListener('change',()=>{
      state.visible.runway=runway.checked;
      apply();
    });
  }
  function apply() {
    if (runway?.isConnected && runway.checked!==state.visible.runway) {
      runway.checked=state.visible.runway;
      runway.onchange?.();
    }
    try { localStorage.setItem(layerKey,JSON.stringify(Object.keys(classes).filter(k=>!state.visible[k]))); } catch {}
    state.refresh?.();
    update();
  }
  // Keep the existing cable master and its independent family selection.
  const section=document.createElement('div');
  section.className='layer-cables';
  section.append(toggle);
  menu.append(section);

  // Press a type to add or remove it without closing the menu.
  const options=cableFamilies.map(name=>{
    const option=button(name,()=>{
      const next=new Set(visibleTypes(toggle));
      if (next.has(name)) next.delete(name);
      else next.add(name);
      select(next);
    });
    section.append(option);
    return option;
  });
  const all=button('Show all',()=>{
    for (const id of Object.keys(classes)) state.visible[id]=true;
    select(new Set(cableFamilies));
    apply();
  });
  menu.append(all);
  filters.set(toggle,{selection:()=>selected,select,update});

  // Let the normal toggle handler persist the master state and refresh
  // the scene once, even when only the chosen subset has changed.
  function select(next) {
    if (next.size) {
      selected=next;
      try { localStorage.setItem(key,JSON.stringify([...selected])); } catch {}
    }
    setPressed(toggle,next.size>0);
    toggle.onclick?.();
    update();
  }

  // Keep the check marks, compact indicator and accessible names in sync.
  function update() {
    const active=visibleTypes(toggle);
    options.forEach((option,i)=>setPressed(option,active.has(cableFamilies[i])));
    for (const control of controls) setPressed(control,state.visible[control.dataset.layer]);
    const filtered=Object.values(state.visible).includes(false) || (!toggle.hidden && active.size<cableFamilies.length);
    all.disabled=!filtered;
    toggle.title='Cables · '+[...selected].join(', ');
    wrap.classList.toggle('filtered',filtered);
  }
  function open(value) {
    menu.hidden=!value;
    arrow.setAttribute('aria-expanded',String(value));
    update();
    if (value) {
      // The mode bar wraps on narrow canvases. Stay inside its clipping edges.
      menu.style.right='0px';
      const rect=menu.getBoundingClientRect(),area=canvas.parentElement.getBoundingClientRect();
      menu.style.right=Math.min(0,rect.left-area.left-6)+'px';
      menu.style.maxHeight=Math.max(80,area.bottom-rect.top-8)+'px';
    }
  }
  open(false);
  toggle.addEventListener('click',update);
  document.addEventListener('pointerdown',e=>{
    if (!menu.hidden && !wrap.contains(e.target)) open(false);
  });
  wrap.addEventListener('focusout',e=>{
    if (!menu.hidden && e.relatedTarget && !wrap.contains(e.relatedTarget)) open(false);
  });
  wrap.addEventListener('keydown',e=>{
    if (e.key==='Escape' && !menu.hidden) {
      e.stopPropagation();
      open(false);
      arrow.focus();
    }
  });
}
