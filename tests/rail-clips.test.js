import test from 'node:test';
import assert from 'node:assert/strict';
import {newRack,readLayout,validate,growRack} from '../public/js/core/rack.js';
import {position,mountingPlane,chassis} from '../public/js/core/mounting.js';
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

test('paired rear strips return through the brush above their bank and split dual inlets by rail',()=>{
  const rack={...newRack('Access'),style:'two-post',width:500,depth:560,units:45,
    rearClips:{left:[13,18,23],right:[13,18,23]},items:[],cables:[]};
  for (const u of [8,11]) rack.items.push({type:'brush',side:'rear',u});
  for (const u of [6,7,9,10]) rack.items.push({type:'pduC13',side:'rear',orientation:'front',u,deviceId:'strip'+u});
  for (let i=0;i<16;i++) {
    const deviceId='load'+i;
    rack.items.push({type:'olt',secondPsu:true,u:42-i,deviceId});
    for (const port of [1,2]) rack.cables.push({type:'power',diameter:8,length:3000,jacket:'#252525',
      ends:[{device:'strip'+((i<12?11:8)-port),bank:'C13',port:i%12+1},{device:deviceId,bank:'C14',port}]});
  }
  const racks=new Map([['r',validate(rack)]]);
  const paths=rackRoutes('r',racks,[]);
  const seen=new Set();
  for (const [i,link] of paths.entries()) {
    assert.ifError(link.error);
    const u=i<24?11:8,side=i%2?'right':'left';
    assert.equal(link.via,'U'+u+' passthrough · rear clips · '+side);
    assert.ok(link.spare>=0);
    const {points,ports}=link;
    assert.deepEqual(points[0],ports[0].boot);
    assert.deepEqual(points.at(-1),ports[1].boot);
    const cross=(axis,target)=>points.findIndex((p,j)=>j>0 && (p[axis]-target)*(points[j-1][axis]-target)<=0);
    const brush=cross(2,-mountingPlane(rack));
    assert.ok(brush>0 && Math.abs(points[brush][1]-position(u))<14);
    const clip=cross(1,position(18));
    assert.ok(clip>brush);
    const [x,,z]=points[clip];
    assert.ok(Math.abs(x)<215 && Math.sign(x)===(i%2?1:-1));
    seen.add([x,z].join('/'));
  }
  assert.equal(seen.size,32);
  rack.items=rack.items.filter(i=>i.u!==11);
  const [unmanaged]=rackRoutes('r',racks,[]);
  assert.ok(!unmanaged.passthrough);
});

test('power runs leave the clip lane around an intervening chassis and rejoin above it',()=>{
  const rack={...newRack('Distribution'),style:'two-post',width:500,depth:560,units:45,
    rearClips:{left:[10,16,21,26,30]},items:[
      {type:'pduC13',side:'rear',orientation:'front',u:7,deviceId:'strip'},
      {type:'brush',side:'rear',u:8},{type:'rs822rp',u:13},{type:'olt',u:36,deviceId:'load'}
    ],cables:[{type:'power',diameter:8,length:3000,jacket:'#db283e',
      ends:[{device:'strip',bank:'C13',port:1},{device:'load',bank:'C14',port:1}]}]};
  const [link]=rackRoutes('r',new Map([['r',validate(rack)]]),[]);
  assert.ifError(link.error);
  assert.ok(link.spare>=0);
  function depth(u) {
    const y=position(u);
    const i=link.points.findIndex(p=>p[1]>=y);
    const a=link.points[i-1],b=link.points[i];
    return a[2]+(b[2]-a[2])*(y-a[1])/(b[1]-a[1]);
  }
  assert.ok(depth(13)<chassis(rack,rack.items[2]).min-4);
  for (const u of rack.rearClips.left) assert.ok(Math.abs(depth(u)-depth(10))<.01);
});

test('mixed strip returns keep individual leads apart up to the first outboard clip',()=>{
  const rack={...newRack('Distribution'),units:45,depth:350,inset:0,openRear:true,
    rearClips:{right:[28,21,23]},items:[
      {type:'pduC13',deviceId:'lower',side:'rear',orientation:'front',u:15},
      {type:'pduC13',deviceId:'upper',side:'rear',orientation:'front',u:17},
      {type:'brush',side:'rear',u:18}
    ],cables:[]};
  // One feed goes through the brush. The other crosses above it, with
  // enough leads to require a second row in the same set of clips.
  for (const u of [25,30,32,44]) rack.items.push({type:'ccr2004',u,deviceId:'load'+u});
  for (const [device,port,first] of [['upper',2,12],['lower',1,8]]) {
    for (const [i,u] of [44,32,30,25].entries()) rack.cables.push({
      type:'power',diameter:8,length:3000,jacket:'#252525',
      ends:[{device,bank:'C13',port:first-i},{device:'load'+u,bank:'C14',port}]
    });
  }
  const links=rackRoutes('r',new Map([['r',validate(rack)]]),[]);
  assert.equal(links.length,8);
  // Sample across the upright between the outlet bank and the clip.
  // Distinct vertical lanes alone do not guarantee distinct approaches.
  const crossings=[];
  for (const [i,link] of links.entries()) {
    assert.ifError(link.error);
    assert.equal(link.via,i<4?'U18 passthrough · rear clips · right':'Rear clips · right');
    assert.ok(link.spare>0);
    const {points}=link;
    const j=points.findIndex(p=>p[0]>=232);
    assert.ok(j>0);
    const [x,y,z]=points[j-1],[u,v,w]=points[j],t=(232-x)/(u-x);
    const level=y+t*(v-y),depth=z+t*(w-z);
    for (const other of crossings) assert.ok(Math.hypot(other.level-level,other.depth-depth)>=8);
    crossings.push({level,depth});
  }
});
