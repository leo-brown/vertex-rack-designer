import {$,svg} from '../ui.js';
import {newRunway,profile,radius,straights} from '../core/runway.js';

const fields=['left','right','back','end','base','width','centre'];
const lists=['crossDrops','sideDrops'];

// Keep temporary view visibility separate from the installed runway settings.
export function setupRunway(room,boxes,apply,refresh) {
  const dialog=$('runway-dialog'),form=$('runway-settings'),show=$('show-runway');
  // Locate a named field in the runway form.
  const input=key=>form.elements.namedItem(key);
  // Reflect installation state without changing a saved runway.
  function controls() {
    const r=room().runway;
    $('edit-runway').textContent=r?'Fibre runway · '+r.base+' mm':'+ Fibre runway';
    show.parentElement.hidden=!r;
  }
  // Start from the fitted route or propose a new one above the tallest rack.
  $('edit-runway').onclick=()=>{
    const r=room().runway || newRunway(room(),boxes());
    input('supports').checked=r.supports===true;
    for (const key of fields) input(key).value=r[key]??'';
    for (const key of lists) input(key).value=r[key].join(', ');
    $('runway-error').textContent='';
    $('remove-runway').hidden=!room().runway;
    dialog.showModal();
  };
  $('runway-cancel').onclick=()=>dialog.close();
  // Clear only the overhead route and keep all floor placements.
  $('remove-runway').onclick=()=>{
    const next={...room()};
    delete next.runway;
    apply(next);
    dialog.close();
  };
  // Parse numeric dimensions and drop lists, preserving visibility if validation fails.
  form.onsubmit=e=>{
    e.preventDefault();
    const runway={supports:input('supports').checked};
    if (room().runway?.guid) runway.guid=room().runway.guid;
    for (const key of fields) runway[key]=input(key).value===''?null:input(key).valueAsNumber;
    for (const key of lists) {
      const values=input(key).value.trim();
      runway[key]=values ? values.split(/[,\s]+/).map(Number) : [];
    }
    const wasVisible=show.checked;
    try {
      show.checked=true;
      apply({...room(),runway});
      if (!wasVisible) show.dispatchEvent(new Event('change'));
      dialog.close();
    } catch (error) {
      show.checked=wasVisible;
      $('runway-error').textContent=error.message;
    }
  };
  show.onchange=refresh;
  return {
    controls,
    // Hiding the overlay leaves the installation and clearances intact.
    get visible(){return show.checked;}
  };
}

// A translucent overlay preserves the clickable rack footprints underneath.
export function runwayPlan(room) {
  const r=room.runway,curve=radius(r);
  const {left,right,back,end}=r;
  const layer=svg('svg',{class:'runway','aria-hidden':true,viewBox:[0,0,room.width,room.depth].join(' ')});
  const arc=' A '+curve+' '+curve+' 0 0 1 ';
  const d='M '+left+' '+end+' V '+(back+curve)+arc+(left+curve)+' '+back+
    ' H '+(right-curve)+arc+right+' '+(back+curve)+' V '+end;
  layer.append(svg('path',{d,fill:'none',stroke:profile.channel,'stroke-width':r.width,opacity:.32}),
    svg('path',{d,fill:'none',stroke:profile.channel,'stroke-width':15,'stroke-dasharray':'50 30'}));
  // Mark an outlet on the plan in room coordinates.
  const dot=(cx,cy)=>layer.append(svg('circle',{cx,cy,r:42,fill:profile.channel,stroke:'#976208','stroke-width':8}));
  for (const run of straights(r)) for (const v of run.drops)
    dot(run.x===null?v:run.x+run.sign*r.width/2,run.z===null?v:back+r.width/2);
  if (r.centre!==null) for (const sign of [-1,1]) dot(r.centre+sign*55,back);
  return layer;
}
