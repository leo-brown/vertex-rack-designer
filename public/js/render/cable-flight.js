import {supplyId} from '../core/ports.js';
import {CatmullRomCurve3,Vector3,MathUtils} from '../../vendor/three.module.js';
import {roomView} from './room-view.js';
import {roomRoutes} from '../core/routes.js';
import {newRoom,linkedIds} from '../core/room.js';
import {button} from '../ui.js';

const {lerp,smoothstep}=MathUtils;
// Scale the whole timeline, including camera moves between patch faces.
const playbackRate=.8;
const transition=Math.round(1200/playbackRate);
const point=p=>new Vector3().fromArray(p);

// Work in room coordinates even when the user clicked a cropped rack lead.
// Standalone racks get a private placement, never written to the project.
export function flightPlan(selected) {
  let link=selected.fullRoute??selected;
  if (!link.context) {
    const room=newRoom('Preview'),rack=link.ports[0].frame.rack;
    room.places=[{id:'preview',x:1800,z:1500,turn:0}];
    link=roomRoutes(room,new Map([['preview',rack]])).find(r=>r.cable===selected.cable);
  }
  const {room,racks}=link.context;
  const legs=[];
  function add(route,reverse,from,to) {
    const [a,b]=reverse?[...route.ports].reverse():route.ports;
    // Do not reverse shared route points or join a tray's two sides with
    // an invented external cord. The camera crosses the splice separately.
    const points=reverse?[...route.points].reverse():route.points;
    const path=new CatmullRomCurve3(points.map(point));
    path.arcLengthDivisions=Math.max(200,points.length*4);
    const length=path.getLength();
    legs.push({route,a,b,from,to,path,length,duration:Math.round((2600+Math.min(7200,length*.95))/playbackRate)});
  }
  const label=p=>[p.rackName,p.deviceName,p.routeLabel,p.end.bank==='panel'
    ?'F'+p.number+(link.cable.mode==='duplex'?'–'+(p.number+1):'')
    :p.routeLabel?null:p.label].filter(Boolean).join(' · ');
  // Travel from equipment towards the panel regardless of stored A/B order.
  const reverse=link.splices?.length===1 && link.splices[0].index===0;
  const [a,b]=reverse?[...link.ports].reverse():link.ports;
  const entry=link.splices?.find(s=>link.ports[s.index]===a);
  const exit=link.splices?.find(s=>link.ports[s.index]===b);
  // An outgoing splice only continues when its exact socket has a known
  // cross-patch. Use that patch's spool curve, including reversed A/B ends.
  if (entry?.patch) {
    const {route,incoming,title}=entry.patch;
    add(route,route.ports[1]===incoming,title,entry.title);
  }
  if (entry) add(entry.trunk,entry.trunk.ports[1]===entry.other,entry.title,label(a));
  add(link,reverse,label(a),label(b));
  if (exit) add(exit.trunk,exit.trunk.ports[0]===exit.other,label(b),exit.title);
  if (exit?.patch) {
    const {route,incoming,title}=exit.patch;
    add(route,route.ports[0]===incoming,exit.title,title);
  }
  // Limit the second scene to the racks on the route. Keep paired bays
  // together, remove covers and leave unrelated patch cords out of shot.
  const ids=new Set(legs.flatMap(l=>[l.a.frame.rackId,l.b.frame.rackId]));
  const places=room.places.filter(p=>linkedIds(p).some(id=>ids.has(id)) || (p.powerId && ids.has(supplyId(p))))
    .map(p=>p.odf?{...p,doors:[false,false,false]}:p);
  const total=legs.reduce((ms,l)=>ms+l.duration,transition*(legs.length-1));
  return {room:{...room,places},racks,legs,total,arrival:exit?.patch?.incoming??exit?.socket,departure:entry?.patch?.incoming??entry?.socket};
}

// Look into the side of a cassette from the aisle, clear of the spool column.
const angle=p=>Math.atan2(...p.normal.map((n,i)=>n+(p.lateral?1.25*p.frame.normal[i]:0)));
const range=p=>p.lateral?44:240;
const turn=(a,b,t)=>a+t*Math.atan2(Math.sin(b-a),Math.cos(b-a));

// Follow arc length, not control point density. Ease away from each port,
// lift over the runway and settle on the actual socket at the far end.
export function flightFrame(plan,time) {
  let previous;
  for (const [i,leg] of plan.legs.entries()) {
    const {a,b,path,length,duration,from,to,route}=leg;
    const start=(i===0 && plan.departure) || a;
    const end=(i===plan.legs.length-1 && plan.arrival) || b;
    if (previous) {
      if (time<transition) {
        const t=smoothstep(time,0,transition);
        const target=point(previous.point).lerp(point(a.point),t);
        return shot(target,turn(angle(previous),angle(a),t),lerp(range(previous),range(a),t)+450*Math.sin(Math.PI*t),.15,from);
      }
      time-=transition;
    }
    if (time<=duration || i===plan.legs.length-1) {
      const u=smoothstep(time,0,duration);
      const enter=start===a ? .07 : .13,leave=end===b ? .93 : .87;
      const t=MathUtils.clamp((u-enter)/(leave-enter),0,1);
      const target=path.getPointAt(t);
      const head=smoothstep(u,0,enter),tail=smoothstep(u,leave,1);
      target.lerp(point(start.point),1-head).lerp(point(end.point),tail);
      const mid=Math.sin(Math.PI*u);
      const bearing=turn(angle(start),angle(end),smoothstep(u,.12,.88))+.32*mid;
      const distance=lerp(range(start),range(end),u)+Math.min(1200,length*.35)*mid;
      const lift=plan.room.runway?smoothstep(target.y,plan.room.runway.base-430,plan.room.runway.base):0;
      const via=lift>.5 && /runway/i.test(route.via)?'Overhead runway':route.via || 'Direct';
      const name=u<.14?from:u>.86?to:via;
      const frame=shot(target,bearing,distance,.15+.35*mid+.7*lift,name);
      if (head===1 && !tail) {
        frame.trail=Array.from({length:22},(_,j)=>path.getPointAt(Math.max(0,t-j*Math.min(.004,7/length))));
      }
      return frame;
    }
    previous=b;
    time-=duration;
  }
}

function shot(target,bearing,distance,pitch,name) {
  const eye=new Vector3().setFromSphericalCoords(distance,Math.PI/2-pitch,bearing).add(target);
  return {position:eye.toArray(),target:target.toArray(),name};
}

// A luminous guide stays visible through a closed duct or under the floor.
// Draw it after the scene, without changing any installed jacket material.
function beacon(ctx,camera,frame) {
  ctx.clearRect(0,0,1280,720);
  ctx.save();
  ctx.translate(640,360);
  ctx.shadowColor='#ffbb34';
  ctx.shadowBlur=16;
  for (const [i,v] of (frame.trail??[]).entries()) {
    v.project(camera);
    if (Math.abs(v.z)>1) break;
    ctx.fillStyle='rgba(255,212,78,'+(1-i/22)+')';
    ctx.beginPath();
    ctx.arc(v.x*640,-v.y*360,5-i*.18,0,2*Math.PI);
    ctx.fill();
  }
  ctx.strokeStyle='#ffdb65';
  ctx.lineWidth=2;
  ctx.beginPath();
  ctx.arc(0,0,17,0,Math.PI*2);
  ctx.stroke();
  ctx.fillStyle='white';
  ctx.beginPath();
  for (let i=0;i<8;i++) {
    ctx.lineTo(0,i%2?4:12);
    ctx.rotate(Math.PI/4);
  }
  ctx.fill();
  ctx.restore();
}

// Reuse a single film camera across flights. The editor's saved orbit,
// selection, cable filters and lighting remain independent of playback.
let player;
function createPlayer() {
  const dialog=document.createElement('dialog');
  dialog.className='cable-flight';
  dialog.setAttribute('aria-label','Cable fly-through');
  dialog.innerHTML=`<div class="flight-screen"><canvas></canvas><canvas width="1280" height="720"></canvas>
    <strong></strong></div><div class="flight-controls"><input type="range" min="0" step="1" aria-label="Route position"></div>`;
  const [canvas,overlay]=dialog.querySelectorAll('canvas');
  const ctx=overlay.getContext('2d'),caption=dialog.querySelector('strong');
  const seek=dialog.querySelector('input'),controls=seek.parentElement;
  const view=roomView(canvas);
  let plan,frame,request,last,time,total;
  const play=button('Play',()=>playing(!request));
  const close=button('Close',()=>dialog.close());
  controls.prepend(play);
  controls.append(close);
  function draw() {
    frame=flightFrame(plan,time);
    caption.textContent=frame.name;
    seek.value=time;
    seek.setAttribute('aria-valuetext',frame.name);
    view.showPose(frame);
  }
  function tick(now) {
    if (!dialog.open) return;
    if (!document.hidden && last) time=Math.min(total,time+Math.min(100,now-last));
    last=now;
    draw();
    if (time>=total) playing(false);
    else request=requestAnimationFrame(tick);
  }
  function playing(active) {
    cancelAnimationFrame(request);
    request=last=0;
    if (active) {
      if (time>=total) time=0;
      request=requestAnimationFrame(tick);
    }
    play.textContent=active?'Pause':time>=total?'Replay':'Play';
  }
  seek.oninput=()=>{ time=seek.valueAsNumber;playing(false);draw(); };
  dialog.onclose=()=>{
    playing(false);
    view.overlay(null);
    view.clear();
    plan=frame=null;
    dialog.remove();
  };
  return selected=>{
    plan=flightPlan(selected);
    time=0;
    total=plan.total;
    seek.max=total;
    (document.fullscreenElement??document.body).append(dialog);
    dialog.showModal();
    try {
      view.film(true);
      const routes=plan.legs.map(l=>l.route);
      view.draw(plan.room,plan.racks,-1,false,false,true,routes);
      if (routes.some(r=>r.via==='Underfloor')) view.hideFloor();
      view.overlay(camera=>beacon(ctx,camera,frame));
      draw();
      playing(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (error) {
      dialog.close();
      throw error;
    }
  };
}

export function flyThrough(link) {
  player??=createPlayer();
  player(link);
}
