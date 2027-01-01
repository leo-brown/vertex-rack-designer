import {cableFamily} from '../core/cables.js';
import {connectionPorts} from '../core/ports.js';
import {Vector3} from '../../vendor/three.module.js';

// Standalone layouts may predate a server identity. Use both physical ends
// in that case so reordering the cable list cannot move a label to a neighbour.
export const cableId=link=>link.cable.guid ?? JSON.stringify(link.cable.ends);
export const endName=p=>p.title || [p.rackName,p.device,p.label].filter(Boolean).join(' · ');
const colours=['#31ebff','#ff81c6','#9aff77','#ffb546'];
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));

// Dashes bridge the known faces of a splice. They show continuity
// without implying that the hidden fibre runs straight through a tray.
function traceSplices(link) {
  const spans=[];
  for (const {index,trunk,other,socket,patch} of link?.splices??[]) {
    const near=trunk.ports.find(p=>p!==other);
    spans.push([near.point,link.ports[index].point]);
    if (!patch) continue;
    if (socket) spans.push([other.point,socket.point]);
    const {frame,item,end,point,boot}=patch.incoming;
    const inlet=connectionPorts({...frame.rack,items:[item]}).find(p=>
      p.end.bank==='trunk' && p.end.port===Math.ceil(end.port/24));
    if (inlet) spans.push([frame.world(inlet.point),point,boot]);
  }
  return spans;
}

// Draw over the rendered scene, including the path hidden inside a runway.
// Draw in 720p design coordinates at the actual WebGL resolution.
export function annotations(canvas,view) {
  const ctx=canvas.getContext('2d'),point=new Vector3();
  let routes,frame,traceColour,traced,spans=[];
  function visibleLink(id) {
    const link=routes?.get(id);
    if (link && (!frame.layers || frame.layers.includes(cableFamily(link)))) return link;
  }
  function draw(camera,width=1280,height=720) {
    if (canvas.width!==width || canvas.height!==height) {
      canvas.width=width;
      canvas.height=height;
    }
    ctx.setTransform(width/1280,0,0,height/720,0,0);
    ctx.clearRect(0,0,1280,720);
    if (!frame) return;
    const labels=[];
    function project(position) {
      point.fromArray(position).project(camera);
      if (point.z<-1 || point.z>1) return;
      return [640*(1+point.x),360*(1-point.y)];
    }
    ctx.lineCap=ctx.lineJoin='round';
    if (spans.length) {
      ctx.setLineDash([6,8]);
      ctx.lineWidth=3;
      ctx.strokeStyle=traceColour;
      ctx.beginPath();
      for (const [a,b,boot] of spans) {
        const from=project(a),to=project(b);
        if (!from || !to) continue;
        ctx.moveTo(...from);
        ctx.lineTo(...to);
        const tip=boot && project(boot);
        if (tip) ctx.lineTo(...tip);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.font='600 21px system-ui';
    for (const [i,mark] of (frame.highlights??[]).entries()) {
      const link=visibleLink(mark.id);
      if (!link?.points) continue;
      const colour=traceColour??colours[i];
      // Separate coincident runs by a few screen pixels but meet the
      // actual connectors at both ends.
      const lane=(i-(frame.highlights.length-1)/2)*6;
      ctx.beginPath();
      let start=true;
      for (const p of [link.ports[0].point,...link.points,link.ports[1].point]) {
        const xy=project(p);
        if (!xy) {start=true;continue;}
        if (p!==link.ports[0].point && p!==link.ports[1].point) xy[0]+=lane;
        if (start) ctx.moveTo(...xy);
        else ctx.lineTo(...xy);
        start=false;
      }
      ctx.lineWidth=8;
      ctx.strokeStyle='#0c2038b0';
      ctx.stroke();
      ctx.lineWidth=4;
      ctx.strokeStyle=colour;
      ctx.stroke();
      if (!mark.label) continue;
      const anchor=project(link.ports[mark.end].point);
      if (!anchor || anchor[0]<0 || anchor[0]>1280 || anchor[1]<0 || anchor[1]>720) continue;
      labels.push({anchor,colour,text:mark.label});
    }
    // Keep callouts beside the connector and reserve a clear subtitle band.
    let last=10;
    labels.sort((a,b)=>a.anchor[1]-b.anchor[1]).forEach(({anchor:[x,y],colour,text},i)=>{
      const w=Math.min(510,ctx.measureText(text).width+34);
      const left=x<640?x+80:x-80-w;
      const top=clamp(y-22,last,552-52*(labels.length-1-i));
      last=top+52;
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.lineTo(x<640?left:left+w,top+22);
      ctx.lineWidth=5;ctx.strokeStyle='#122741';ctx.stroke();
      ctx.lineWidth=2;ctx.strokeStyle=colour;ctx.stroke();
      ctx.beginPath();ctx.arc(x,y,7,0,2*Math.PI);
      ctx.fillStyle=colour;ctx.fill();
      ctx.strokeStyle='#122741';ctx.stroke();
      ctx.beginPath();ctx.roundRect(left,top,w,44,10);
      ctx.fillStyle='#f9fcff';ctx.fill();ctx.stroke();
      ctx.textAlign='left';ctx.fillStyle='#102740';
      ctx.fillText(text,left+17,top+29,w-34);
    });
    if (!frame.caption) return;
    ctx.font='600 25px system-ui';
    ctx.textAlign='center';
    const captionWidth=Math.min(1180,ctx.measureText(frame.caption).width+56);
    ctx.fillStyle='rgba(13,32,54,.9)';
    ctx.beginPath();
    ctx.roundRect(640-captionWidth/2,624,captionWidth,60,12);
    ctx.fill();
    ctx.fillStyle='white';
    ctx.fillText(frame.caption,640,663,captionWidth-44);
  }
  return {
    bind(links) {
      routes=new Map(links.map(link=>[cableId(link),link]));
      traced=frame=undefined;
      spans=[];
    },
    write(next,time=next.at) {
      frame=next;
      const link=visibleLink(next.trace);
      if (link!==traced) {
        traced=link;
        spans=traceSplices(link);
      }
      traceColour=view.shotEffects(next.dark,link,time,next.layers,next.powerOff);
      view.overlay(draw);
    }
  };
}
