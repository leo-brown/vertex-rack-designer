import {Vector3} from '../../vendor/three.module.js';
import {centreY,mountZ,facing} from '../core/mounting.js';

// Store anchors in the same rack-local space as the equipment meshes.
export function labelAnchors(rack,parent,index) {
  return rack.items.filter(item=>item.label).map(item=>{
    const y=centreY(item),z=mountZ(rack,item)+facing(item)*6;
    return {item,parent,index,centre:new Vector3(0,y,z),edge:new Vector3(rack.width/2,y,z)};
  });
}

// Reserve the same screen rectangles for placement names, equipment and
// hit testing. Try the original line first, then alternate above and below.
const shifts=[0,-26,26,-52,52,-78,78,-104,104,-130,130,-156,156,-182,182,-208,208];
function occupied(boxes,left,cy,width) {
  return boxes.some(b=>b.left<left+width+4 && b.left+b.width+4>left && Math.abs(cy-b.cy)<26);
}

const deviceFont='600 12px system-ui';
const day={
  fill:'#fcfdff',stroke:'#223950',ink:'#102942',active:'#d7ebff',outline:'#1553a7',
  reserved:'#fff3cf',warning:'#785016',halo:'#fffffff0',line:'#29425f',dot:'white'
};
const night={
  fill:'#101e30',stroke:'#597b97',ink:'#e1f1ff',active:'#1d466c',outline:'#6cbaff',
  reserved:'#493421',warning:'#ffd684',halo:'#07121acc',line:'#9dbfdc',dot:'#8feadd'
};

// Draw on a separate, non-interactive layer so picking and camera gestures pass through.
export function callouts(canvas,camera) {
  const layer=document.createElement('canvas');
  layer.className='callouts';
  layer.setAttribute('aria-hidden','true');
  canvas.after(layer);
  const ctx=layer.getContext('2d');
  const toolbar=canvas.parentElement.querySelector('.toolbar');

  const badges=[];
  const p=new Vector3(),q=new Vector3();
  // Cache metrics on the anchor, not the device or saved workspace.
  function measure(anchor,text) {
    if (anchor.title!==text || anchor.font!==ctx.font) {
      anchor.title=text;
      anchor.font=ctx.font;
      anchor.width=Math.ceil(ctx.measureText(text).width)+18;
    }
    return anchor.width;
  }

  // Project after WebGL, when camera and equipment matrices are current.
  function draw(anchors,enabled,selected,tags=[],dark=false) {
    badges.length=0;
    layer.hidden=!enabled || canvas.hidden || !(anchors.length || tags.length);
    if (layer.hidden) return;
    const palette=dark?night:day;
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio,2);
    if (layer.width!==Math.round(w*dpr) || layer.height!==Math.round(h*dpr)) {
      layer.width=Math.round(w*dpr);
      layer.height=Math.round(h*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    ctx.textBaseline='middle';
    const top=toolbar ? toolbar.offsetTop+toolbar.offsetHeight+16 : 16;
    const boxes=[],visible=[];
    // Drawing badges here avoids one texture and WebGL draw per placement.
    const badgeFont=w<600?'700 12px system-ui':'700 14px system-ui';
    ctx.font=badgeFont;
    for (const tag of tags) {
      p.copy(tag.position).project(camera);
      if (Math.abs(p.z)>1 || Math.abs(p.x)>1 || Math.abs(p.y)>1) continue;
      const width=Math.min(130,measure(tag,tag.text));
      const left=Math.max(6,Math.min(w-width-6,w*(1+p.x)/2-width/2));
      const y=h*(1-p.y)/2;
      if (y<top-12 || y>h-40) continue;
      for (const dy of shifts) {
        const cy=y+dy;
        if (cy<top || cy>h-60 || occupied(boxes,left,cy,width)) continue;
        if (dy) {
          ctx.beginPath();
          ctx.moveTo(w*(1+p.x)/2,y);
          ctx.lineTo(left+width/2,cy);
          ctx.strokeStyle=palette.stroke;
          ctx.lineWidth=1.2;
          ctx.stroke();
        }
        const badge={left,cy,width,tag};
        boxes.push(badge);
        badges.push(badge);
        break;
      }
    }
    ctx.font=deviceFont;
    for (const anchor of anchors) {
      const {item,parent,index,centre,edge}=anchor;
      p.copy(centre);q.copy(edge);
      if (parent) { p.applyMatrix4(parent.matrixWorld);q.applyMatrix4(parent.matrixWorld); }
      p.project(camera);q.project(camera);
      if (Math.abs(p.z)>1 || Math.abs(p.x)>1 || Math.abs(p.y)>1) continue;
      const x=w*(1+p.x)/2,y=h*(1-p.y)/2;
      const half=Math.max(20,Math.abs(q.x-p.x)*w/2);
      const focus=item===selected || (parent && index===selected);
      visible.push({x,y,half,item,width:measure(anchor,item.label),priority:focus?2:item.deviceId?1:0});
    }
    // Reserve space for the selection and connected devices first when zoomed out.
    visible.sort((a,b)=>b.priority-a.priority || b.half-a.half || a.y-b.y);
    for (const {x,y,half,item,width,priority} of visible) {
      const side=x<w/2?1:-1;
      let box;
      for (const dy of shifts) {
        // Limit leader length in the overview. Zooming or selecting a rack reveals denser rows.
        if (tags.length && !priority && Math.abs(dy)>Math.max(26,half*.65)) break;
        for (const sign of [side,-side]) {
          const left=x+sign*(half+22)-(sign===1?0:width),cy=y+dy;
          if (left<6 || left+width>w-6 || cy<top || cy>h-60) continue;
          if (occupied(boxes,left,cy,width)) continue;
          box={left,cy,width,sign,item};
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
      ctx.strokeStyle=palette.halo;
      ctx.lineWidth=3;
      ctx.stroke();
      ctx.strokeStyle=palette.line;
      ctx.lineWidth=1.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(anchor,y,3,0,Math.PI*2);
      ctx.fillStyle='#16bba9';ctx.fill();
      ctx.strokeStyle=palette.dot;ctx.lineWidth=1;ctx.stroke();
    }
    // Draw boxes after all leaders so lines never obscure the text.
    for (const {left,cy,width,item,tag} of boxes) {
      const font=tag?badgeFont:deviceFont;
      if (ctx.font!==font) ctx.font=font;
      const active=tag?tag.index===selected:item===selected;
      ctx.beginPath();ctx.roundRect(left,cy-11,width,22,6);
      ctx.fillStyle=active?palette.active:tag?.reserved?palette.reserved:palette.fill;
      ctx.fill();
      ctx.strokeStyle=active?palette.outline:tag?.reserved?palette.warning:palette.stroke;
      ctx.lineWidth=tag?1.4:1;
      ctx.stroke();
      ctx.fillStyle=palette.ink;
      ctx.fillText(tag?tag.text:item.label,left+9,cy,width-18);
    }
  }

  function pick(x,y) {
    return badges.find(b=>x>=b.left && x<=b.left+b.width && Math.abs(y-b.cy)<=11)?.tag;
  }
  return {draw,pick};
}
