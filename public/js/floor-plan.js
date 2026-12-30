import {visibleTypes} from './cable-filter.js';
import {$,pressed,mm,svg} from './ui.js';
import {footprint,managerSize,projectAt} from './core/room.js';
import {frameById} from './core/catalog.js';
import {cablePlan} from './editor/connection-editor.js';
import {runwayPlan} from './editor/runway-editor.js';

// Both views draw the same floor. Only the editor supplies drag handlers.
export function floorPlan({room,active,map,selection,links,runway,select,openProject,startDrag,trace}) {
  const plan=$('plan'),grid=$('room-grid'),labels=$('room-labels'),routes=$('room-routes');
  // Fit the entire floor into the available panel without stretching it.
  function resizePlan() {
    if (!active()) return;
    const area=$('floor'),r=room();
    const scale=Math.min(area.clientWidth/r.width,area.clientHeight/r.depth);
    const step=Math.max(r.width,r.depth)>20000?1000:250;
    Object.assign(plan.style,{width:r.width*scale+'px',height:r.depth*scale+'px',backgroundSize:step*scale+'px '+step*scale+'px'});
  }
  new ResizeObserver(resizePlan).observe($('floor'));
  // Update selection in place to preserve double-click targets.
  function highlight() {
    plan.querySelectorAll('button').forEach((el,i)=>el.setAttribute('aria-pressed',i===selection()));
  }

  // Map wall offsets to percentages so positions survive resizing.
  function locate(el,p) {
    el.style.left=p.x/room().width*100+'%';
    el.style.top=p.z/room().depth*100+'%';
  }

  // Mark the open leaf from the left post towards the aisle in plan view.
  function doorPlan(r) {
    const layer=svg('svg',{class:'runway','aria-hidden':true,viewBox:[0,0,r.width,r.depth].join(' ')});
    for (const p of r.places) {
      if (!p.manager || !p.doorOpen) continue;
      const b=footprint(p,map());
      const transform='translate('+(p.x+b.width/2)+' '+(p.z+b.depth/2)+') rotate('+(-90*p.turn)+')';
      const x=5-p.width/2,y=p.depth/2;
      layer.append(svg('line',{x1:x,x2:x,y1:y,y2:y+p.width-10,transform,
        stroke:'#16375d','stroke-width':3,'vector-effect':'non-scaling-stroke'}));
    }
    return layer;
  }

  // Use the footprint under a route as well as direct clicks on a bay.
  function openAt(el,event) {
    const rect=el.getBoundingClientRect();
    const id=projectAt(room().places[el.dataset.place],
      (event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height);
    if (id) openProject(id);
    else select(Number(el.dataset.place));
  }
  plan.addEventListener('dblclick',event=>{
    const el=document.elementsFromPoint(event.clientX,event.clientY)
      .find(node=>node.parentElement===plan && node.dataset.place!==undefined);
    if (el) openAt(el,event);
  });

  // Draw selectable footprints and the optional runway overlay.
  function drawPlan() {
    const r=room();
    plan.classList.toggle('lines',pressed(grid));
    plan.dataset.width=mm(r.width);
    plan.dataset.depth=mm(r.depth);
    resizePlan();
    plan.replaceChildren(...r.places.map((p,i)=>{
      const b=footprint(p,map()),el=document.createElement('button');
      el.textContent=pressed(labels)?(p.manager?managerSize(p.width):b.name):'';
      if (p.manager) el.className='manager';
      el.title=b.name+' · '+b.width+' × '+mm(b.depth);
      el.setAttribute('aria-label',b.name);
      el.dataset.turn=p.turn;
      if (p.space) el.className='space';
      if (p.odf) {
        const frame=frameById(p.odf);
        el.className='odf';
        el.style.setProperty('--bay',100*frame.bay.width/frame.width+'%');
      }
      el.style.width=b.width/r.width*100+'%';
      el.style.height=b.depth/r.depth*100+'%';
      locate(el,p);
      // Handle keyboard activation separately from pointer selection.
      el.onclick=e=>{if (e.detail===0) select(i);};
      el.dataset.place=i;
      if (p.id) el.dataset.rack=p.id;
      if (p.id || p.odf) el.title+=startDrag?' · Double-click to open':' · Open';
      // Capture the initial placement before starting a drag.
      if (startDrag) el.onpointerdown=e=>startDrag(e,el,p,i);
      else el.onclick=e=>p.odf && !e.detail?select(i):openAt(el,e);
      return el;
    }));
    if (r.places.some(p=>p.doorOpen)) plan.append(doorPlan(r));
    if (r.runway && runway.visible) plan.append(runwayPlan(r));
    if (pressed(routes) && links().length) plan.append(cablePlan(r,links(),trace.show,visibleTypes(routes)));
    highlight();
  }
  return {draw:drawPlan,highlight,locate};
}
