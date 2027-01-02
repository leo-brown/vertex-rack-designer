// Find a control in the shared application document.
export const $=id=>document.getElementById(id);

// Format counts and lengths consistently across the rack and room panels.
export const number=value=>value.toLocaleString('en-GB');

// Keep stored measurements numeric until they reach the UI.
export const metres=n=>Number((n/1000).toFixed(2))+' m';
export const mm=value=>number(value)+' mm';

// Show a singular noun for exactly one matching object.
export const quantity=(n,noun)=>number(n)+' '+noun+(n===1?'':'s');

// Use the SVG namespace for both the plan overlay and gallery thumbnails.
export function svg(tag,attributes) {
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [key,value] of Object.entries(attributes)) node.setAttribute(key,value);
  return node;
}

// Dynamic action buttons must not submit their enclosing forms.
export function button(text,action) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = text;
  el.onclick = action;
  return el;
}

// Share the same rate between interactive traces and the demo clock.
// Keep storage and DOM access out of the animation loop.
export let traceSpeed=1.2;
export function setupTraceSpeed() {
  const control=$('trace-speed');
  if (!control) return;
  const key='vertex-view:'+control.id;
  try {
    const saved=localStorage.getItem(key);
    if ([...control.options].some(o=>o.value===saved)) control.value=saved;
  } catch {}
  traceSpeed=Number(control.value);
  control.addEventListener('change',()=>{
    traceSpeed=Number(control.value);
    try { localStorage.setItem(key,control.value); } catch {}
  });
}

// Read native checkboxes and toolbar buttons through the same preference API.
export const pressed=control=>control.type==='checkbox'?control.checked:control.getAttribute('aria-pressed')==='true';
export function setPressed(control,value) {
  if (control.type==='checkbox') control.checked=value;
  else control.setAttribute('aria-pressed',String(value));
}

// Apply it immediately for lazy views and fall back to daylight without controls.
export function watchToggle(icon,apply) {
  const buttons=document.querySelectorAll('[data-icon="'+icon+'"]');
  apply(!buttons.length || pressed(buttons[0]));
  for (const button of buttons) {
    const update=()=>apply(pressed(button));
    button.addEventListener('click',update);
    if (button.type!=='checkbox') button.addEventListener('change',update);
  }
}

// Native full screen can fail during page restore or in an embedded browser.
// Return a setter so navigation can also restore the CSS fallback.
export function setupFullscreen(workspace,button,changed) {
  // Synchronise the CSS fallback, accessible button state and URL.
  function fullscreen(active) {
    if (workspace.classList.contains('full-screen')===active) return;
    workspace.classList.toggle('full-screen',active);
    changed();
    button.querySelector('span').textContent=button.title=active?'Exit full screen':'Full screen';
    button.setAttribute('aria-pressed',active);
  }
  // Prefer native full screen and fall back to the expanded workspace.
  button.onclick = async ()=>{
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (workspace.classList.contains('full-screen')) fullscreen(false);
    else {
      try { await workspace.requestFullscreen(); }
      catch { fullscreen(true); }
    }
  };
  document.addEventListener('fullscreenchange',()=>fullscreen(document.fullscreenElement===workspace));
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !document.fullscreenElement) fullscreen(false);
  });
  return fullscreen;
}

// Download a serialised layout or workspace, then release its temporary URL.
export function download(snapshot,filename) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([snapshot],{type:'application/json'}));
  a.download=filename+'.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
