import {cableFamilies} from './cables.js';

// The room shell stays in view. Each shot records an absolute selection so
// scrubbing, cuts and replay don't depend on which shots were seen before.
export const demoLayers={racks:'Racks',managers:'Cable managers',runway:'Overhead runway',devices:'Devices',
  ...Object.fromEntries(cableFamilies.map(name=>[name,name+' cables']))};
export const allLayers=Object.keys(demoLayers);
export const layerFadeSeconds=.5;

// Compare memberships, not array identity. Waypoints with the same layers
// carry an existing fade through the pan without restarting it.
function layerTransition(shots,index,time) {
  const layers=shots[index].layers??allLayers;
  for (let i=index;i>0 && time-shots[i].at<layerFadeSeconds;i--) {
    const from=shots[i-1].layers??allLayers;
    if (from.length!==layers.length || from.some(key=>!layers.includes(key)))
      return {from,progress:(time-shots[i].at)/layerFadeSeconds};
  }
}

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
  // Work back from explicit blanks to find each uninterrupted interval.
  const until=[];
  let boundary=end;
  for (let i=demo.shots.length-1;i>=0;i--) {
    if (!demo.shots[i].caption) boundary=demo.shots[i].at;
    until[i]=boundary;
  }
  let release=0,text='';
  return demo.shots.map((shot,i,shots)=>{
    const next=shots[i+1];
    if (shot.at>=release && shot.caption!==text) {
      text=until[i]-shot.at>=minimum?shot.caption:'';
      if (text) release=shot.at+minimum;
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
function panCurve(shots,i) {
  const a=shots[i-1],b=shots[i],before=shots[i-2],after=shots[i+1];
  const incoming=before && a.pan>0 && Math.abs(b.at-a.at-b.pan)<1e-7;
  const outgoing=after && after.pan>0 && Math.abs(after.at-b.at-after.pan)<1e-7;
  const point=s=>[...s.target,...polar(s)];
  const start=point(a),finish=point(b),prev=incoming&&point(before),next=outgoing&&point(after);
  const delta=(a,b,j)=>j===3?turn(b[j]-a[j]):b[j]-a[j];
  const span=start.map((_,j)=>delta(start,finish,j));
  if (!prev && !next) return t=>{
    const ease=t*t*t*(10+t*(6*t-15));
    return start.map((x,j)=>x+span[j]*ease);
  };
  const m=span.map((d,j)=>prev?b.pan*slope(delta(prev,start,j)/a.pan,d/b.pan):0);
  const n=span.map((d,j)=>next?b.pan*slope(d/b.pan,delta(finish,next,j)/after.pan):0);
  return t=>start.map((x,j)=>x+span[j]*t*t*(3-2*t)+t*(1-t)*((1-t)*m[j]-t*n[j]));
}

// A playback session owns its curves. A fresh play sees any camera edits.
export function preparePlayback(demo) {
  const shots=playbackShots(demo);
  const curves=shots.map((s,i)=>s.pan?panCurve(shots,i):null);
  return time=>sample(shots,time,curves);
}

export function sample(shots,time,curves) {
  const i=shots.findIndex(s=>s.at>time);
  if (!i) return shots[0];
  const index=i<0?shots.length-1:i-1;
  const a=shots[index],b=shots[i];
  const fade=layerTransition(shots,index,time);
  // A new frame keeps the still-shot optimisation from freezing a fade.
  if (!b?.pan || time<=b.at-b.pan) return fade?{...a,fade}:a;
  const t=1-(b.at-time)/b.pan;
  const [x,y,z,angle,pitch,radius]= (curves?.[i]??panCurve(shots,i))(t);
  const target=[x,y,z],flat=radius*Math.cos(pitch);
  return {fade,target,position:[target[0]+flat*Math.sin(angle),target[1]+radius*Math.sin(pitch),
    target[2]+flat*Math.cos(angle)],caption:a.caption,
    // Lighting and the physical trace change on arrival, including cuts.
    dark:a.dark,powerOff:a.powerOff,trace:a.trace,layers:a.layers,
    highlights:a.highlights?.filter(m=>b.highlights?.some(n=>m.id===n.id)).map(m=>({...m,label:''}))};
}
