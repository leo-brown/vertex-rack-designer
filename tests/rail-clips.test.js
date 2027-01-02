import test from 'node:test';
import assert from 'node:assert/strict';
import {newRack,readLayout,validate,growRack} from '../public/js/core/rack.js';
import {position} from '../public/js/core/mounting.js';
import {rackRoutes} from '../public/js/core/routes.js';
import {clipPositions} from '../public/js/core/rail-clips.js';
import {rearClips,disposeClips} from '../public/js/render/rail-clips.js';
import {runwayTracks} from '../public/js/core/runway.js';

function serverRack() {
  return {...newRack('Server'),units:45,depth:350,inset:0,openRear:true,
    rearClips:{left:[21,28,34,40],right:[21,28,34,40]},
    items:[{type:'pduC13',deviceId:'pdu',side:'rear',orientation:'front',u:15},
      {type:'r760',u:44,deviceId:'host'}],
    cables:[1,2].map(port=>({type:'power',length:3000,diameter:8,jacket:'#db283e',
      ends:[{device:'pdu',bank:'C13',port},{device:'host',bank:'C14',port}]}))};
}

test('rear clip settings survive import and move with inserted units',()=>{
  const rack=serverRack();
  assert.deepEqual(clipPositions(' U28, 21  u34,40 ','21,28,34,40'),rack.rearClips);
  assert.equal(clipPositions('',' '),undefined);
  assert.throws(()=>clipPositions('','1e1'),/U numbers/);
  for (const left of [[21,21],[46],[0],[15]]) assert.throws(()=>validate({...rack,rearClips:{left}}),/clip/);
  const copy=readLayout({version:1,rack});
  assert.deepEqual(copy.rearClips,rack.rearClips);
  assert.notEqual(copy.rearClips.left,rack.rearClips.left);
  assert.deepEqual(growRack(copy,47,28,false).rearClips.left,[21,30,36,42]);
  const group=rearClips(copy);
  assert.ok(group.children.some(mesh=>mesh.isInstancedMesh && mesh.count===8));
  disposeClips(group);
});

test('server feeds clear the overhang and pass vertically through opposite rear clips',()=>{
  const rack=serverRack(),racks=new Map([['a',rack]]);
  const links=rackRoutes('a',racks,[]);
  assert.equal(links.length,2);
  for (const {points,ports,via,spare,error} of links) {
    assert.ifError(error);
    assert.match(via,/Rear clips/);
    assert.ok(spare>0);
    assert.deepEqual(points[0],ports[0].boot);
    assert.deepEqual(points.at(-1),ports[1].boot);
  }
  const lanes=links[0].ports[0].frame.clipLanes;
  assert.deepEqual(lanes.map(l=>l.rail).sort(),['left','right']);
  for (const {x,z,through} of lanes) {
    assert.deepEqual(through,rack.rearClips.left);
    assert.ok(links.some(({points})=>{
      const ys=points.filter(p=>Math.hypot(p[0]-x,p[2]-z)<.001).map(p=>p[1]);
      return through.every(u=>Math.min(...ys)<position(u) && Math.max(...ys)>position(u));
    }));
  }
  delete rack.rearClips;
  for (const link of rackRoutes('a',racks,[])) {
    assert.ifError(link.error);
    assert.doesNotMatch(link.via??'',/clips/);
  }
});

test('disjoint intervals reuse runway space, full drops never reuse a busy track',()=>{
  const reserve=runwayTracks({width:240},8);
  assert.deepEqual(reserve(10,20,500),reserve(31,21,500));
  const tracks=new Set();
  for (let i=0;i<200;i++) {
    const next=reserve(20,10,500);
    if (!next) break;
    const key=JSON.stringify(next);
    assert.ok(!tracks.has(key));
    tracks.add(key);
  }
  assert.ok(tracks.size>1);
  assert.equal(reserve(10,20,500),null);
});
