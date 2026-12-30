import test from 'node:test';
import assert from 'node:assert/strict';
import {frameById} from '../public/js/core/catalog.js';
import {newBay,readLayout} from '../public/js/core/rack.js';
import {trayRows,fibreLabel} from '../public/js/core/tray.js';
import {cableDraft} from '../public/js/core/cable-draft.js';
import {roomRoutes} from '../public/js/core/routes.js';
import {newRoom} from '../public/js/core/room.js';
import {labelDefaults} from '../public/js/core/label-settings.js';
import {trayAt} from '../public/js/render/tray-picking.js';
import {Group,Ray,Vector3} from '../public/vendor/three.module.js';

const odf=frameById('cdr1500');
const bay=(name,type)=>({...newBay(name,odf),items:[{type,u:1,deviceId:name,
  cassettes:['pairedApc',...Array(type==='lisaLeft'?11:14).fill(null)]}]});

test('tray numbers are local to each row, while duplex and simplex use physical addresses',()=>{
  const rack=bay('Left','lisaLeft'),other=bay('Right','lisaRight7');
  other.items[0].trayLabels=[{code:'Y3 - 2',service:'OLT',colour:'#ffcc00'},...Array(14).fill(null)];
  const racks=new Map([['a',rack],['b',other]]);
  const ends=(a,b)=>[{rack:'a',device:'Left',port:a},{rack:'b',device:'Right',port:b}]
    .map(end=>({...end,bank:'panel',termination:'LC/APC'}));
  const room={...newRoom('Lab'),places:[{odf:odf.id,x:10,z:10,turn:0,bays:['a','b']}],
    cables:[{type:'fibre',length:6000,diameter:2,jacket:'#ffcc00',mode:'duplex',ends:ends(1,3)},
      {type:'fibre',length:6000,diameter:2,jacket:'#ffcc00',mode:'simplex',ends:ends(290,6)}]};
  const rows=trayRows(rack,'a',rack.items[0],0,roomRoutes(room,racks));
  assert.deepEqual(rows.map(r=>r.fibres.length),[24,24]);
  assert.equal(rows[0].fibres[1].link,rows[0].fibres[0].link);
  assert.equal(rows[1].fibres[1].link.cable,room.cables[1]);
  assert.equal(rows[1].fibres[0].link,undefined);
  assert.equal(fibreLabel(rows[0].fibres[1],{},labelDefaults),'Y3-2 A/4');
  assert.equal(fibreLabel(rows[1].fibres[1],{format:'code',code:'Y1'},labelDefaults),'Y1 · 2');
  const draft=cableDraft({room,racks},null,[{...rows[0].fibres[3].port,singleFibre:true}]);
  assert.equal(draft.initial.mode,'simplex');
  assert.equal(draft.initial.ends[0].port,4);
});

test('tray labels round-trip without sharing the override array',()=>{
  const rack=bay('Left','lisaLeft');
  const tag={code:'Y1',service:'Transit',colour:'#ffcc00',format:'service',fibres:Array(48).fill('')};
  tag.fibres[25]='Spare';
  rack.items[0].trayLabels=[tag,...Array(11).fill(null)];
  const restored=readLayout({version:1,rack});
  assert.deepEqual(restored.items[0].trayLabels[0],tag);
  assert.notEqual(restored.items[0].trayLabels[0].fibres,tag.fibres);
  tag.fibres.pop();
  assert.throws(()=>readLayout({version:1,rack}),/tray labels/);
});

test('a rotated bay picks the fitted slot from the front and ignores vacant slots',()=>{
  const rack=bay('Left','lisaLeft'),item=rack.items[0];
  const frame=new Group();
  frame.rotation.y=Math.PI/2;
  frame.position.set(700,74,1200);
  frame.updateMatrixWorld();
  const hit=y=>trayAt(new Ray(frame.localToWorld(new Vector3(0,y,500)),new Vector3(-1,0,0)),frame,rack,'a');
  assert.equal(hit(10).slot,0);
  assert.equal(hit(10).item,item);
  assert.equal(hit(40),undefined);
});
