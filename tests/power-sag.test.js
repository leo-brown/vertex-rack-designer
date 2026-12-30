import test from 'node:test';
import assert from 'node:assert/strict';
import {newRack,pitch,frameHeight} from '../public/js/core/rack.js';
import {newRoom} from '../public/js/core/room.js';
import {chassis} from '../public/js/core/mounting.js';
import {pathLength,rackRoutes,roomRoutes} from '../public/js/core/routes.js';

// Place a deep return to the router behind an optional rear-mounted strip.
function fixture(side='rear',u=9,v=6,extra=[]) {
  const supply={type:'pduC13',side,u,deviceId:'supply'};
  const router={type:'router',u:v,deviceId:'router'};
  const ends=[{device:'supply',bank:'C13',port:12},{device:'router',bank:'C14',port:2}];
  const lead={type:'power',ends,length:3000,jacket:'#3275cd',diameter:8};
  const rack={...newRack(),items:[supply,router,...extra],cables:[lead]};
  const racks=new Map([['rack',rack]]);
  const draw=length=>{
    lead.length=length;
    return rackRoutes('rack',racks,[])[0];
  };
  return {rack,racks,lead,draw};
}

const lowest=link=>Math.min(...link.points.map(p=>p[1]));

test('mains leads hang with available slack while both boots stay fixed',()=>{
  for (const side of ['rear','front']) {
    const {draw}=fixture(side);
    const tight=draw(100),loose=draw(3000);
    assert.ok(lowest(loose)<lowest(tight)-25);
    assert.ok(loose.used>tight.used);
    const length=tight.used+5;
    const fitted=draw(length);
    assert.ok(fitted.used<=length && fitted.used>=length-1);
    assert.ok(lowest(fitted)>lowest(loose));
    for (const link of [tight,fitted,loose]) {
      assert.deepEqual(link.points[0],link.ports[0].boot);
      assert.deepEqual(link.points.at(-1),link.ports[1].boot);
      assert.equal(link.used,Math.round(pathLength(link.points)+110));
    }
    assert.deepEqual(draw(10000).points,loose.points);
  }
});

test('gravity respects the rack base, intermediate PDU and equipment below the inlet',()=>{
  const low=fixture('rear',2,1).draw(3000);
  assert.ok(lowest(low)>=low.cable.diameter/2 && lowest(low)<pitch/2);
  const strip={type:'pduC19',u:7,side:'rear'},ups={type:'ups',u:4};
  const {rack,draw}=fixture('rear',29,6,[strip,ups]);
  for (const length of [100,3000]) {
    const {points}=draw(length);
    for (const item of [strip,ups]) {
      const box=chassis(rack,item);
      for (const [,y,z] of points) {
        if (z<box.min-4 || z>box.max+4) continue;
        assert.ok(y<(box.u-1)*pitch-4 || y>(box.top-1)*pitch+4);
      }
    }
  }
});

test('all rack turns preserve the same sag in a room',()=>{
  const {racks,draw}=fixture();
  const local=draw(3000);
  for (const turn of [0,1,2,3]) {
    const room={...newRoom('Lab'),places:[{id:'rack',x:100,z:600,turn}]};
    const [link]=roomRoutes(room,racks);
    assert.equal(link.used,local.used);
    assert.equal(link.points.length,local.points.length);
    link.points.forEach((p,i)=>assert.ok(Math.abs(link.ports[0].frame.local(p)[1]-local.points[i][1])<1e-6));
  }
});

test('overhead power drops between the rack tops and stays above the frames',()=>{
  const {rack,lead}=fixture();
  const racks=new Map(['a','b'].map((id,i)=>[id,{...rack,items:[rack.items[i]],cables:[]}]));
  lead.ends.forEach((e,i)=>e.rack=i?'b':'a');
  lead.length=8000;
  const places=['a','b'].map((id,i)=>({id,x:300+1500*i,z:600,turn:0}));
  const room={...newRoom('Test'),places,cables:[lead]};
  const [link]=roomRoutes(room,racks);
  const middle=link.points.filter(([x])=>x>1100 && x<1600);
  assert.ok(middle.length>3);
  const low=Math.min(...middle.map(p=>p[1]));
  assert.ok(low>frameHeight(rack)+4);
  assert.ok(low<Math.max(...link.points.map(p=>p[1]))-35);
  for (const id of racks.keys()) assert.equal(rackRoutes(id,racks,[room])[0].used,link.used);
});
