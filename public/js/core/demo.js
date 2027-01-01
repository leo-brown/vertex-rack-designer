import {cableFamilies} from './cables.js';

// The room shell stays in view. Each shot records an absolute selection so
// scrubbing, cuts and replay don't depend on which shots were seen before.
export const demoLayers={racks:'Racks',managers:'Cable managers',runway:'Overhead runway',devices:'Devices',
  ...Object.fromEntries(cableFamilies.map(name=>[name,name+' cables']))};
export const allLayers=Object.keys(demoLayers);

// A shot is an arrival, in seconds from playback start. The movement into it
// occupies the last part of the preceding interval, leaving time to narrate.
export const duration=demo=>Math.max(demo.shots.at(-1).at+demo.hold,demo.voice?demo.seconds:0);
export const shot=(camera,at)=>({...camera,at,pan:at?1.2:0,caption:'',sound:at>0});

// Private drafts resolve tracks on demand. Local and published demos
// still embed their original base64 recordings.
const validTrack=track=>typeof track==='function' ||
  (typeof track==='string' && track.length>0 && track.length<=5592408);

export function checkDemo(demo) {
  const vector=v=>Array.isArray(v) && v.length===3 && v.every(n=>Number.isFinite(n) && Math.abs(n)<1e7);
  if (typeof demo?.title!=='string' || !demo.title.trim() || demo.title.length>100) throw Error('Enter a demo title.');
  if (!Array.isArray(demo.shots) || !demo.shots.length || demo.shots.length>120)
    throw Error('Use between 1 and 120 camera shots.');
  demo.shots.forEach(({position,target,caption,sound,at,pan,dark,powerOff,trace,layers,highlights=[]},i)=>{
    if (!vector(position) || !vector(target) || Math.hypot(...position.map((p,j)=>p-target[j]))<1 ||
        typeof caption!=='string' || caption.length>100 || typeof sound!=='boolean')
      throw Error('Invalid camera shot.');
    if (dark!==undefined && typeof dark!=='boolean') throw Error('Invalid shot lighting.');
    if (powerOff!==undefined && typeof powerOff!=='boolean') throw Error('Invalid shot power state.');
    if (layers!==undefined && (!Array.isArray(layers) || layers.length>allLayers.length ||
        layers.some(key=>!allLayers.includes(key)) || new Set(layers).size!==layers.length))
      throw Error('Invalid shot layers.');
    if (trace!==undefined && (typeof trace!=='string' || !trace || trace.length>1024))
      throw Error('Invalid fibre trace.');
    if (!Array.isArray(highlights) || highlights.length>4 || highlights.some(mark=>
      typeof mark?.id!=='string' || !mark.id || mark.id.length>1024 || ![0,1].includes(mark.end) ||
      typeof mark.label!=='string' || mark.label.length>80)) throw Error('Invalid cable highlight.');
    if (!Number.isFinite(at) || !Number.isFinite(pan) || pan<0 ||
        (i===0 ? at!==0 || pan!==0 : at<=demo.shots[i-1].at || at-pan<demo.shots[i-1].at-1e-8))
      throw Error('Times must increase. Keep each pan within the gap between shots.');
  });
  if (!Number.isFinite(demo.hold) || demo.hold<.1 || duration(demo)>600)
    throw Error('Hold the last shot for at least 0.1 s. Maximum demo length is 10 minutes.');
  if (demo.voice!=null && (!validTrack(demo.voice) || !Number.isFinite(demo.seconds) ||
      demo.seconds<=0 || demo.seconds>600))
    throw Error('Invalid voiceover.');
  if (demo.backing!=null && (!validTrack(demo.backing) ||
      !Number.isFinite(demo.backingDb) || demo.backingDb>0 || demo.backingDb< -60))
    throw Error('Invalid backing track.');
  return demo;
}

// Interpolate around the moving point of interest, taking the shorter turn
// across north. Opposite camera angles cannot collapse through the target.
function polar({position,target}) {
  const [x,y,z]=position.map((v,i)=>v-target[i]);
  return [Math.atan2(x,z),Math.atan2(y,Math.hypot(x,z)),Math.hypot(x,y,z)];
}

// Keep camera timing independent of reading time. Carry an accepted
// caption through intermediate waypoints, respecting explicit blank shots.
// Work on a copy so every original cue remains editable.
export function playbackShots(demo) {
  const minimum=3,end=duration(demo);
  let since=-Infinity,text='';
  return demo.shots.map((shot,i,shots)=>{
    const next=shots[i+1];
    if (!shot.caption) text='';
    else if (!text || shot.at-since>=minimum) {
      let fits=shot.at+minimum<=end;
      for (let j=i+1;fits && j<shots.length && shots[j].at<shot.at+minimum;j++)
        if (!shots[j].caption) fits=false;
      if (!fits) text='';
      else if (text!==shot.caption) {text=shot.caption;since=shot.at;}
    }
    // A connector callout loses its anchor as soon as the next pan starts.
    const stationary=(next?next.at-next.pan:end)-shot.at;
    const highlights=stationary<minimum?shot.highlights?.map(m=>({...m,label:''})):shot.highlights;
    return {...shot,caption:text,highlights};
  });
}

// Joined pans share a velocity at their common waypoint. Monotone
// tangents keep the view within the two targets and the two zoom limits.
const turn=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));
function slope(a,b) {
  return a*b>0?2*a*b/(a+b):0;
}
function travel(shots,i,t) {
  const a=shots[i-1],b=shots[i],before=shots[i-2],after=shots[i+1];
  const incoming=before && a.pan>0 && Math.abs(b.at-a.at-b.pan)<1e-7;
  const outgoing=after && after.pan>0 && Math.abs(after.at-b.at-after.pan)<1e-7;
  const point=s=>[...s.target,...polar(s)];
  const start=point(a),finish=point(b),prev=incoming&&point(before),next=outgoing&&point(after);
  return start.map((x,j)=>{
    const delta=d=>j===3?turn(d):d;
    const d=delta(finish[j]-x);
    if (!prev && !next) return x+d*t*t*t*(10+t*(6*t-15));
    const v=d/b.pan;
    const m=prev?slope(delta(x-prev[j])/a.pan,v):0;
    const n=next?slope(v,delta(next[j]-finish[j])/after.pan):0;
    return x+d*t*t*(3-2*t)+b.pan*t*(1-t)*((1-t)*m-t*n);
  });
}

export function sample(shots,time) {
  const i=shots.findIndex(s=>s.at>time);
  if (i<1) return i<0?shots.at(-1):shots[0];
  const a=shots[i-1],b=shots[i];
  if (time<=b.at-b.pan || !b.pan) return a;
  const t=1-(b.at-time)/b.pan;
  const [x,y,z,angle,pitch,radius]=travel(shots,i,t);
  const target=[x,y,z],flat=radius*Math.cos(pitch);
  return {target,position:[target[0]+flat*Math.sin(angle),target[1]+radius*Math.sin(pitch),
    target[2]+flat*Math.cos(angle)],caption:a.caption,
    // Lighting and the physical trace change on arrival, including cuts.
    dark:a.dark,powerOff:a.powerOff,trace:a.trace,layers:a.layers,
    highlights:a.highlights?.filter(m=>b.highlights?.some(n=>m.id===n.id)).map(m=>({...m,label:''}))};
}
