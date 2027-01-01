import test from 'node:test';
import assert from 'node:assert/strict';
import {metroRoutes} from '../public/js/core/metro.js';

const panel=(rack,port)=>({rackName:rack,item:{u:8},end:{rack,device:'module',port},label:'Top left · '+port});
const olt=n=>({deviceName:'OLT',label:'PON '+n,item:{u:10},end:{rack:'R',device:'olt',port:n,bank:'PON'}});
const route=(group,n,rack='R')=>({group,row:{number:n,via:[panel(rack,n)],destination:olt(n),status:'Routed'}});

test('metro shares a common module across lines, keeps equal names in other racks separate and sorts ports numerically',()=>{
  const x={},y={},ten=route(x,10),two=route(y,2),other=route(x,3,'S');
  const {paths}=metroRoutes([ten,two,other]);
  assert.equal(paths.length,2);
  assert.deepEqual([...paths[0].lines],[x,y]);
  assert.deepEqual(paths[0].stops[0].entries,[two,ten]);
  assert.deepEqual(paths[1].stops[0].entries,[other]);
});

test('metro retains both strands at one optic and never routes spares, broken or partial fibres to it',()=>{
  const group={},a=route(group,1),b=route(group,2);
  b.row.destination=a.row.destination;
  const incomplete=['Broken','Partial','Unpatched'].map(status=>({group,row:{status,via:[],number:3}}));
  const {paths,spares}=metroRoutes([a,b,...incomplete]);
  assert.deepEqual(spares.get(group),[incomplete[2]]);
  assert.deepEqual(paths.flatMap(p=>p.stops).filter(s=>s.destination).map(s=>s.entries),[[a,b]]);
  assert.deepEqual(paths.flatMap(p=>p.stops).filter(s=>!s.destination).map(s=>s.status),['Broken','Partial']);
  assert.equal(metroRoutes([]).paths.length,0);
});
