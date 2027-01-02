import {pitch} from './mounting.js';
import {managerFor} from './catalog.js';

// Heights are stretched to fit complete rows between the floor and cap.
// Use the same profile for the extrusions, cable centres and strap slots.
export const panelHeight=130;
export const slotHalfHeight=41;
export const sidePanel={width:28,centres:[0],radius:8};
export const returnDepth=sidePanel.width-4;
export const tieWidth=18;
export const managerRows=height=>Math.max(1,Math.round(height/(3*pitch)));

const panels=new Map();
export function managerLayout({width,height}) {
  const {covered=false,clipCover=false}=managerFor(width)??{};
  const rows=managerRows(height),step=height/rows;
  let panel=panels.get(width);
  if (!panel || panel.covered!==covered) {
    const columns=covered?2:Math.max(1,Math.floor(width/80));
    const spacing=(covered?width:width-8)/columns;
    const centres=Array.from({length:columns},(_,i)=>(i-(columns-1)/2)*spacing);
    panel={width,covered,centres,radius:covered?Math.min(width/6,18):24};
    panels.set(width,panel);
  }
  return {panel,covered,clipCover,rows,step,outer:panel.centres.at(-1),scale:step/panelHeight};
}

// Snap to a real opening, including for a plug just above the top row.
export function rowCentre({rows,step},height) {
  return (Math.max(0,Math.min(rows-1,Math.floor(height/step)))+.5)*step;
}

// Share one band per occupied row and size it to the outermost jacket.
// The strap must fit inside both the side and rear slots.
export function loopTies(routes) {
  const groups=new Map();
  for (const link of routes) {
    if (!link.strap || link.remote) continue;
    const {manager,from,to,depth}=link.strap;
    if (!groups.has(manager)) groups.set(manager,{layout:managerLayout(manager),bands:new Map(),link});
    const {layout,bands}=groups.get(manager);
    const {rows,step,scale}=layout;
    const limit=slotHalfHeight*scale-tieWidth/2-sidePanel.radius;
    for (let i=Math.max(0,Math.floor(from/step));i<rows && i*step<=to;i++) {
      const centre=(i+.5)*step;
      const y=Math.min(to,Math.max(from,centre));
      if (Math.abs(y-centre)>limit) continue;
      if (!bands.has(i) || bands.get(i).depth<depth) bands.set(i,{y,depth});
    }
  }
  return groups;
}
