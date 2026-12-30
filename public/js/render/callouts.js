import {Vector3} from '../../vendor/three.module.js';
import {centreY,mountZ,facing} from '../core/mounting.js';

// Store anchors in the same rack-local space as the equipment meshes.
export function labelAnchors(rack,parent,index) {
  return rack.items.filter(item=>item.label).map(item=>{
    const y=centreY(item),z=mountZ(rack,item)+facing(item)*6;
    return {item,parent,index,centre:new Vector3(0,y,z),edge:new Vector3(rack.width/2,y,z)};
  });
}

// Draw on a separate, non-interactive layer so picking and camera gestures pass through.
export function callouts(canvas,camera) {
  const layer=document.createElement('canvas');
  layer.className='callouts';
  layer.setAttribute('aria-hidden','true');
  canvas.after(layer);
  const ctx=layer.getContext('2d');
  const toolbar=canvas.parentElement.querySelector('.toolbar');

  // Project after the WebGL render, when all world and camera matrices are current.
  return function draw(anchors,enabled,selected,tags=[]) {
    layer.hidden=!enabled || canvas.hidden || !anchors.length;
    if (layer.hidden) return;
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio,2);
    if (layer.width!==Math.round(w*dpr) || layer.height!==Math.round(h*dpr)) {
      layer.width=Math.round(w*dpr);
      layer.height=Math.round(h*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    ctx.font='600 12px system-ui';
    ctx.textBaseline='middle';
    const top=toolbar.offsetTop+toolbar.offsetHeight+16;
    const boxes=[],visible=[];
    for (const tag of tags) {
      const p=tag.position.clone().project(camera);
      if (Math.abs(p.z)>1) continue;
      boxes.push({left:w*(1+p.x)/2-43,cy:h*(1-p.y)/2,width:86});
    }
    for (const {item,parent,index,centre,edge} of anchors) {
      const p=centre.clone(),q=edge.clone();
      if (parent) { p.applyMatrix4(parent.matrixWorld);q.applyMatrix4(parent.matrixWorld); }
      p.project(camera);q.project(camera);
      if (Math.abs(p.z)>1 || Math.abs(p.x)>1 || Math.abs(p.y)>1) continue;
      const x=w*(1+p.x)/2,y=h*(1-p.y)/2;
      const half=Math.max(20,Math.abs(q.x-p.x)*w/2);
      const focus=item===selected || (parent && index===selected);
      visible.push({x,y,half,item,priority:focus?2:item.deviceId?1:0});
    }
    // Reserve space for the selection and connected devices first when zoomed out.
    visible.sort((a,b)=>b.priority-a.priority || b.half-a.half || a.y-b.y);
    const placed=[];
    for (const {x,y,half,item,priority} of visible) {
      const width=Math.ceil(ctx.measureText(item.label).width)+18;
      const side=x<w/2?1:-1;
      let box;
      for (const dy of [0,-26,26,-52,52,-78,78,-104,104,-130,130,-156,156,-182,182,-208,208]) {
        // Limit leader length in the overview. Zooming or selecting a rack reveals denser rows.
        if (tags.length && !priority && Math.abs(dy)>Math.max(26,half*.65)) break;
        for (const sign of [side,-side]) {
          const left=x+sign*(half+22)-(sign===1?0:width),cy=y+dy;
          if (left<6 || left+width>w-6 || cy<top || cy>h-60) continue;
          if (boxes.some(b=>b.left<left+width+4 && b.left+b.width+4>left && Math.abs(cy-b.cy)<25)) continue;
          box={left,cy,width,sign};
          break;
        }
        if (box) break;
      }
      if (!box) continue;
      boxes.push(box);
      const {left,cy,sign}=box;
      const anchor=x+sign*half*.74,end=sign===1?left:left+width;
      ctx.beginPath();
      ctx.moveTo(anchor,y);
      ctx.lineTo(end-sign*12,cy);
      ctx.lineTo(end,cy);
      ctx.strokeStyle='#fffffff0';
      ctx.lineWidth=3;
      ctx.stroke();
      ctx.strokeStyle='#29425f';
      ctx.lineWidth=1.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(anchor,y,3,0,Math.PI*2);
      ctx.fillStyle='#16bba9';ctx.fill();
      ctx.strokeStyle='white';ctx.lineWidth=1;ctx.stroke();
      placed.push({...box,item});
    }
    for (const {left,cy,width,item} of placed) {
      ctx.beginPath();ctx.roundRect(left,cy-11,width,22,6);
      ctx.fillStyle=item===selected?'#d7ebff':'#fcfdff';ctx.fill();
      ctx.strokeStyle=item===selected?'#1553a7':'#223950';ctx.lineWidth=1;ctx.stroke();
      ctx.fillStyle='#102942';ctx.fillText(item.label,left+9,cy);
    }
  };
}
