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

// Hide the whole split button when there are no runs or fixed leads.
export function showCableControl(toggle,links,racks) {
  toggle.hidden=!links.length && !racks.some(r=>r?.items.some(item=>item.batteryLead || devices[item.type].geometry.lead));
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
  menu.setAttribute('aria-label','Cable types');
  const arrow=button('',()=>open(menu.hidden));
  arrow.className='cable-arrow';
  arrow.setAttribute('aria-label','Choose cable types');
  arrow.setAttribute('aria-controls',menu.id);
  const icon=svg('svg',{'aria-hidden':'true',viewBox:'0 0 24 24'});
  icon.append(svg('path',{d:'M6 9l6 6 6-6'}));
  arrow.append(icon);
  toggle.before(wrap);
  wrap.append(toggle,arrow,menu);

  // Press a type to add or remove it without closing the menu.
  const options=cableFamilies.map(name=>{
    const option=button(name,()=>{
      const next=new Set(visibleTypes(toggle));
      if (next.has(name)) next.delete(name);
      else next.add(name);
      select(next);
    });
    menu.append(option);
    return option;
  });
  const all=button('Show all',()=>select(new Set(cableFamilies)));
  menu.append(all);
  filters.set(toggle,{selection:()=>selected,select});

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
    all.disabled=active.size===cableFamilies.length;
    const names=[...selected].join(', ');
    arrow.title='Cable types · '+names;
    toggle.title='Cables · '+names;
    wrap.classList.toggle('filtered',selected.size<cableFamilies.length);
  }
  function open(value) {
    menu.hidden=!value;
    arrow.setAttribute('aria-expanded',String(value));
    update();
  }
  open(false);
  toggle.addEventListener('click',()=>open(false));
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
