import {newRunway,profile,radius,straights} from './runway.js';

const $=id=>document.getElementById(id);
const fields=['left','right','back','end','base','width','centre'];
const lists=['crossDrops','sideDrops'];

export function setupRunway(room,boxes,apply,refresh) {
  const dialog=$('runway-dialog'),form=$('runway-settings'),show=$('show-runway');
  const input=key=>form.elements.namedItem(key);
  function controls() {
    const r=room().runway;
    $('edit-runway').textContent=r?'Fibre runway · '+r.base+' mm':'+ Fibre runway';
    show.parentElement.hidden=!r;
    if (!r) show.checked=true;
  }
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
  $('remove-runway').onclick=()=>{
    const next={...room()};
    delete next.runway;
    apply(next);
    dialog.close();
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const runway={supports:input('supports').checked};
    for (const key of fields) runway[key]=input(key).value===''?null:input(key).valueAsNumber;
    for (const key of lists) {
      const values=input(key).value.trim();
      runway[key]=values ? values.split(/[,\s]+/).map(Number) : [];
    }
    const wasVisible=show.checked;
    try {
      show.checked=true;
      apply({...room(),runway});
      dialog.close();
    } catch (error) {
      show.checked=wasVisible;
      $('runway-error').textContent=error.message;
    }
  };
  show.onchange=refresh;
  return {controls,get visible(){return show.checked;}};
}

// A translucent overlay preserves the clickable rack footprints underneath.
export function runwayPlan(room) {
  const r=room.runway,curve=radius(r);
  const {left,right,back,end}=r;
  function svg(tag,attrs) {
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    return node;
  }
  const layer=svg('svg',{class:'runway','aria-hidden':true,viewBox:[0,0,room.width,room.depth].join(' ')});
  const arc=' A '+curve+' '+curve+' 0 0 1 ';
  const d='M '+left+' '+end+' V '+(back+curve)+arc+(left+curve)+' '+back+
    ' H '+(right-curve)+arc+right+' '+(back+curve)+' V '+end;
  layer.append(svg('path',{d,fill:'none',stroke:profile.channel,'stroke-width':r.width,opacity:.32}),
    svg('path',{d,fill:'none',stroke:profile.channel,'stroke-width':15,'stroke-dasharray':'50 30'}));
  const dot=(cx,cy)=>layer.append(svg('circle',{cx,cy,r:42,fill:profile.channel,stroke:'#976208','stroke-width':8}));
  for (const run of straights(r)) for (const v of run.drops)
    dot(run.x===null?v:run.x+run.sign*r.width/2,run.z===null?v:back+r.width/2);
  if (r.centre!==null) for (const sign of [-1,1]) dot(r.centre+sign*55,back);
  return layer;
}
