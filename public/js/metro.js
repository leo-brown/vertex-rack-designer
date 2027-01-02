import {$,button,quantity,svg} from './ui.js';
import {servedStreets} from './core/fibre-map.js';
import {metroRoutes,moduleName} from './core/metro.js';

const colours=['#087eab','#ba5921','#8650c8','#d34166','#08836c','#2c60d3','#c0690e','#566581'];
const node=(parent,tag,attrs={})=>parent.appendChild(svg(tag,attrs));
function text(parent,x,y,value,cls='',anchor='middle',limit=0) {
  const t=node(parent,'text',{x,y,class:cls,'text-anchor':anchor});
  t.textContent=limit && value.length>limit?value.slice(0,limit-1)+'…':value;
  if (t.textContent!==value) node(t,'title').textContent=value;
}
function action(parent,label,click) {
  const el=node(parent,'g',{role:'button',tabindex:0,'aria-label':label});
  node(el,'title').textContent=label;
  el.onclick=click;
  el.onkeydown=e=>{
    if (e.key==='Enter'||e.key===' ') {e.preventDefault();click();}
  };
  return el;
}

const fibreName=row=>['F'+row.number,row.node,row.serviceId && '#'+row.serviceId].filter(Boolean).join(' · ');
const fibre=({group,row})=>group.title+' · '+fibreName(row);
const port=p=>[p.rackName,p.deviceName,p.label].join(' · ');
const steps=row=>[row.incoming.tray+' / '+row.incoming.number,...row.via.map(port),
  row.destination?port(row.destination):row.status];

// Round the corners of each 45-degree branch, with a white casing where
// independent lines cross. Only outlined stations represent equipment.
function bend(x,y,end) {
  const sign=Math.sign(end-y),r=Math.min(22,Math.abs(end-y)/2);
  if (!r) return 'H'+(x+28);
  return 'H'+x+' q5 0 10 '+(sign*r/2)+' l'+r+' '+(end-y-sign*r)+' q5 '+(sign*r/2)+' 10 '+(sign*r/2);
}
function station(parent,x,y,height) {
  node(parent,'rect',{x:x-7,y:y-height/2-7,width:14,height:height+14,rx:7,class:'interchange'});
}

function diagram(root,paths,colour,select,inspect,pin) {
  const lines=[...new Set(paths.flatMap(p=>[...p.lines]))];
  const rail=i=>218+i*27;
  const first=Math.max(427,rail(lines.length)+50);
  const direct=paths.every(p=>!p.via.length);
  const columns=direct?1:Math.max(2,...paths.map(p=>p.via.length));
  const end=first+(columns-1)*202+139;
  const width=end+Math.max(407,...paths.flatMap(p=>p.stops.map(s=>157+s.entries.length*31)));
  let bottom=46;
  // A row reserves one lane per source at the transfer and one platform
  // per destination. Filtering rebuilds the geometry without vacant rows.
  const layout=paths.map(path=>{
    const span=Math.max(78,path.stops.length*38+12,path.lines.size*9+50);
    bottom+=span;
    return {...path,y:bottom-span/2};
  });
  const height=Math.max(bottom+12,lines.length*66+64);
  const map=node(root,'svg',{viewBox:[0,0,width,height].join(' '),role:'group','aria-label':'Routes by incoming cable and port'});
  const tracks=node(map,'g'),trace=node(map,'g',{'pointer-events':'none'}),labels=node(map,'g');
  text(labels,25,28,'INCOMING CABLE','column','start');
  if (!direct) {
    text(labels,first,28,'OUTGOING ODF','column');
    text(labels,first+202,28,'RACK PANEL','column');
  }
  text(labels,end,28,'DESTINATION','column','start');
  text(labels,end+137,28,'PORT','column','start');
  const segments=[];

  // Each source has its own vertical rail and branches only to the modules
  // it actually serves. Preserve its colour when the view is filtered.
  lines.forEach((group,i)=>{
    const line=node(tracks,'g',{stroke:colour(group),fill:'none','stroke-linejoin':'round','stroke-linecap':'round'});
    const casing=node(line,'g',{stroke:'white','stroke-width':8});
    const ink=node(line,'g',{'stroke-width':5});
    line.onclick=()=>select(group);
    // Paint all white casings before the coloured strokes within a line,
    // keeping forks continuous and leaving gaps only between different lines.
    function segment(d,path,stop) {
      node(casing,'path',{d});
      node(ink,'path',{d});
      segments.push({d,group,path,stop});
    }
    const x=rail(i),y=46+(height-58)*(i+.5)/lines.length;
    const origins=layout.filter(p=>p.lines.has(group)).map(p=>{
      const lane=lines.filter(g=>p.lines.has(g));
      return {p,level:p.y+(lane.indexOf(group)-(lane.length-1)/2)*9};
    });
    const count=origins.flatMap(({p})=>p.stops).flatMap(s=>s.entries).filter(e=>e.group===group).length;
    const source=action(labels,group.title,()=>select(group));
    node(source,'rect',{x:10,y:y-28,width:192,height:56,fill:'transparent'});
    text(source,167,y-3,group.title.replace(/ · \d+F$/,''),'source','end',19);
    text(source,167,y+15,quantity(count,'fibre'),'sub','end');
    node(source,'circle',{cx:186,cy:y,r:9,stroke:colour(group),'stroke-width':5,fill:'white'});
    // Store each complete approach so a single selected strand can be
    // traced back through a shared rail without lighting unrelated branches.
    for (const {p,level} of origins) {
      const sign=Math.sign(level-y),r=Math.min(Math.abs(level-y)/2,22);
      const d='M186 '+y+' H'+(x-r)+' Q'+x+' '+y+' '+x+' '+(y+sign*r)+
        ' V'+(level-sign*r)+' Q'+x+' '+level+' '+(x+r)+' '+level+' H'+(end-95);
      segment(d,p);
      p.stops.forEach((stop,j)=>{
        const served=lines.filter(g=>stop.entries.some(e=>e.group===g));
        if (!served.includes(group)) return;
        const target=p.y+(j-(p.stops.length-1)/2)*38+(served.indexOf(group)-(served.length-1)/2)*7;
        segment('M'+(end-99)+' '+level+bend(end-82,level,target)+' H'+end,p,stop);
      });
    }
  });

  const dots=[];
  for (const path of layout) {
    const {y,via,stops}=path,h=(path.lines.size-1)*9;
    via.forEach((p,i)=>{
      const x=first+i*202;
      station(labels,x,y,h);
      const name=p.tray?(p.tag?.code?.replace(/\s*-\s*/g,'-')||p.tray):p.deviceName;
      text(labels,x,y-h/2-14,name,'station','middle',24);
      text(labels,x,y+h/2+23,p.tray?p.tray:'U'+p.item.u+' · '+moduleName(p),'sub','middle',26);
    });
    stops.forEach((stop,j)=>{
      const sy=y+(j-(stops.length-1)/2)*38;
      const {destination:dest,entries}=stop;
      station(labels,end,sy,(new Set(entries.map(e=>e.group)).size-1)*7);
      text(labels,end+17,sy+4,dest?.deviceName||stop.status,'station','start',15);
      // Both strands of a duplex lead can end at the same optic. Name the
      // optic once and show the two incoming fibre numbers on its buttons.
      const pair=dest && entries.length===2 && entries.every(e=>e.row.destination.end.port===dest.end.port);
      const bank=pair?dest.label:dest?.label.replace(/\s*\d+$/,'')||'Fibre';
      text(labels,end+137,sy+4,bank,'sub','end',7);
      entries.forEach((entry,k)=>{
        const x=end+157+k*31;
        const dot=action(labels,[fibre(entry),...steps(entry.row)].join(' → '),()=>pin(entry));
        const n=pair?'F'+entry.row.number:entry.row.destination?.end.port??entry.row.number;
        node(dot,'circle',{cx:x,cy:sy,r:13,fill:dest?colour(entry.group):'#946126'});
        text(dot,x,sy+4,String(n),'number');
        dot.onmouseenter=dot.onfocus=()=>inspect(entry);
        dot.onmouseleave=dot.onblur=()=>inspect(null);
        dots.push({dot,entry,stop,path});
      });
    });
  }
  return current=>{
    const focus=dots.find(d=>d.entry===current);
    trace.replaceChildren();
    tracks.style.opacity=focus?'.12':'1';
    if (focus) {
      const parts=segments.filter(s=>s.group===current.group && s.path===focus.path && (!s.stop||s.stop===focus.stop));
      node(trace,'path',{d:parts.map(s=>s.d).join(' '),fill:'none',stroke:colour(current.group),
        'stroke-width':6,'stroke-linecap':'round'});
    }
    for (const {dot,entry} of dots) {
      dot.classList.toggle('chosen',entry===current);
      dot.style.opacity=focus && entry!==current?'.32':'1';
    }
  };
}

export function metroView(select,openPlan) {
  const root=$('metro-drawing'),other=$('metro-other'),scroll=$('metro-scroll');
  const clear=$('metro-clear'),plan=$('metro-plan'),detail=$('metro-detail');
  let pinned,highlight,zoom=1;
  function show(entry) {
    highlight?.(entry);
    detail.replaceChildren();
    if (entry) {
      const name=document.createElement('strong');
      name.textContent=fibre(entry);
      detail.append(name,document.createTextNode(steps(entry.row).join(' → ')));
      const streets=servedStreets(entry.row.destination);
      if (streets.length) detail.append(document.createElement('br'),'Streets served · '+streets.join(', '));
    } else detail.textContent='Select a line to isolate a cable or a numbered port to trace a fibre.';
    plan.hidden=clear.hidden=!pinned;
  }
  function pin(entry) {
    pinned=pinned===entry?null:entry;
    show(pinned);
  }
  plan.onclick=()=>openPlan(pinned);
  clear.onclick=()=>pin(null);
  $('metro').addEventListener('keydown',e=>{if (e.key==='Escape') pin(null);});
  function scale(next) {
    zoom=Math.max(.25,Math.min(next,2));
    $('metro-minus').disabled=zoom<=.25;
    $('metro-plus').disabled=zoom>=2;
    $('metro-reset').textContent=Math.round(zoom*100)+'%';
    root.style.width=zoom*100+'%';
    root.style.minWidth=zoom*1100+'px';
  }
  $('metro-minus').onclick=()=>scale(zoom-.25);
  $('metro-plus').onclick=()=>scale(zoom+.25);
  $('metro-reset').onclick=()=>scale(1);
  $('metro-fit').onclick=()=>{
    const box=root.firstChild?.viewBox.baseVal;
    if (!box) return;
    scale(Math.min(scroll.clientWidth,(scroll.clientHeight-4)*box.width/box.height)/Math.max(1100,scroll.clientWidth));
    scroll.scrollTo(0,0);
  };
  scale(1);
  function draw(entries,groups,message,filtered) {
    const {paths,spares}=metroRoutes(entries);
    root.replaceChildren();
    other.replaceChildren();
    pinned=highlight=null;
    scroll.scrollTo(0,0);
    const colour=g=>{
      const i=groups.indexOf(g);
      return colours[i]??'hsl('+((i*137)%360)+' 65% 36%)';
    };
    const routed=entries.filter(e=>e.row.status==='Routed').length;
    $('metro-count').textContent=routed+' routed · '+quantity(entries.length,'fibre')+' · '+quantity(new Set(entries.map(e=>e.group)).size,'cable');
    $('metro-fit').parentElement.hidden=!paths.length;
    root.hidden=!paths.length;
    if (paths.length) highlight=diagram(root,paths,colour,select,entry=>show(pinned||entry),pin);
    if (!entries.length) other.textContent=message;
    for (const [group,items] of spares) {
      const block=document.createElement('details'),summary=document.createElement('summary');
      summary.textContent=group.title+' · '+items.length+' unpatched';
      block.append(summary);
      block.open=filtered || !paths.length;
      function populate() {
        for (const entry of items) {
          const b=button(fibreName(entry.row),()=>pin(entry));
          block.append(b);
        }
      }
      if (block.open) populate();
      else block.ontoggle=()=>{if (block.open && block.childElementCount===1) populate();};
      other.append(block);
    }
    pin(entries.length===1?entries[0]:null);
    if (!entries.length) detail.textContent='';
    else if (!paths.length && !pinned) detail.textContent='Select a fibre to see its position in the incoming tray.';
  }
  return {draw};
}
