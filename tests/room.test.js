import test from 'node:test';
import assert from 'node:assert/strict';
import {newRack,frameHeight,baseHeight,pitch,validate,growRack,readLayout} from '../public/js/core/rack.js';
import {unplace,managerMounts,rackRow,fitManagers,newRoom,footprint,checkRoom,firstFree,projectionWarnings,roomFile,readRoom} from '../public/js/core/room.js';

const racks=new Map([['a',newRack('First')],['b',{...newRack('Second'),style:'two-post'}]]);
const first={id:'a',turn:1,x:0,z:0};
const space={space:'Clearance',x:800,z:0,width:400,depth:500,turn:0};
const layout={...newRoom('Lab'),places:[first,space]};

test('rotation swaps the rack footprint and allows touching edges',()=>{
  const b=footprint(first,racks);
  assert.deepEqual([b.width,b.depth],[800,600]);
  assert.equal(checkRoom(layout,racks),layout);
  const next=firstFree(layout,racks,{id:'b',turn:3});
  assert.deepEqual([next.x,next.z],[1200,0]);
  assert.throws(()=>checkRoom({...layout,places:[first,{...space,x:799}]},racks),/overlaps/);
  assert.throws(()=>checkRoom({...layout,places:[first,{...first,x:900}]},racks),/once/);
  assert.throws(()=>checkRoom({...layout,width:1100},racks),/outside/);
  assert.throws(()=>checkRoom({...layout,height:1500},racks),/taller/);
});

test('export uses project names and a local link follows a renamed project',()=>{
  const file=roomFile(layout,racks);
  assert.equal(file.room.places[0].rack,'First');
  assert.equal(file.room.places[0].id,undefined);
  assert.deepEqual(readRoom(file,racks),layout);
  const renamed=new Map([['a',newRack('Changed')]]);
  assert.throws(()=>readRoom(file,renamed),/Expected/);
  assert.deepEqual(readRoom({version:1,room:layout},renamed,true),layout);
  assert.throws(()=>readRoom(file,new Map([...racks,['c',newRack('First')]])),/Expected/);
});

test('overhanging chassis warn at walls in each orientation',()=>{
  const map=new Map([['a',{...newRack(),depth:350,inset:0,openRear:true,items:[{type:'ups',u:1}]}]]);
  for(const [turn,x,z] of [[0,0,0],[1,0,0],[2,0,3650],[3,4650,0]]) {
    const room={...layout,places:[{...first,x,z,turn}]};
    checkRoom(room,map);
    assert.match(projectionWarnings(room,map)[0],/wall/);
  }
});

test('fixed plates are outside usable space in either rack style',()=>{
  for(const config of [{style:'two-post'},{endPlates:true}]) {
    const rack=readLayout({version:1,rack:{...newRack(),...config}});
    assert.equal(baseHeight(rack),2*pitch);
    assert.ok(Math.abs(frameHeight(rack)-(rack.units+3)*pitch)<0.001);
  }
});

test('growing a populated rack keeps both ends anchored and preserves metadata',()=>{
  const r={...newRack(),items:[{type:'ups',u:1},{type:'olt',u:42,label:'Edge',secondPsu:true}]};
  const next=validate(growRack(r,45,3,true));
  assert.deepEqual(next.items.map(item=>item.u),[1,45,3,4,5]);
  assert.deepEqual(next.items[1],{...r.items[1],u:45});
  assert.equal(r.items[1].u,42);
  assert.throws(()=>growRack(r,45,2,false),/split/);
  assert.equal(growRack(r,45,1,false).items[0].u,4);
});


test('cable managers follow a row in all four orientations and round-trip',()=>{
  const map=new Map(['a','b','c'].map(id=>[id,{...newRack(id),style:'two-post'}]));
  const options={start:120,between:200,end:120,depth:300};
  for (const turn of [0,1,2,3]) {
    const [along,across]=turn%2?['z','x']:['x','z'];
    const places=[...map.keys()].map((id,i)=>({id,turn,[along]:600*i,[across]:100}));
    const room={...newRoom('Lab'),places};
    const next=fitManagers(room,map,1,options);
    assert.deepEqual(next.places.map(p=>p[along]),[120,920,1720,0,720,1520,2320]);
    assert.deepEqual(next.places.slice(3).map(p=>p[across]),[350,350,350,350]);
    assert.equal(rackRow(next,map,0).row.length,7);
    assert.deepEqual(readRoom(roomFile(next,map),map),next);
    assert.deepEqual(readRoom({version:1,room:next},map,true),next);
    assert.deepEqual(fitManagers(next,map,2,options),next);
    assert.deepEqual(fitManagers(next,map,1,{...options,start:0,between:0,end:0}),room);
  }
});

test('a reserved gap ends a row and invalid expansions leave the layout unchanged',()=>{
  const map=new Map(['a','b','c'].map(id=>[id,newRack(id)]));
  const room={...newRoom('Lab'),places:[
    {id:'a',x:0,z:0,turn:0},{...space,x:600,depth:800},{id:'b',x:1000,z:0,turn:0},{id:'c',x:1600,z:0,turn:0}
  ]};
  const settings={start:0,between:200,end:120,depth:300};
  const next=fitManagers(room,map,2,settings);
  assert.deepEqual(next.places.slice(0,3),room.places.slice(0,3));
  assert.deepEqual(next.places.slice(3).map(p=>p.x),[1800,1600,2400]);
  assert.equal(next.places[4].z,500);
  assert.throws(()=>fitManagers(room,map,0,settings),/overlaps/);
  assert.throws(()=>fitManagers({...room,width:2300},map,2,settings),/outside/);
  assert.throws(()=>fitManagers(room,map,2,{...settings,end:300}),/manager/);
  assert.equal(room.places[3].x,1600);
});


test('flush cable managers meet the posts on either side in all orientations',()=>{
  const map=new Map(['a','b'].map(id=>[id,{...newRack(id),width:500,style:'two-post'}]));
  for (const turn of [0,1,2,3]) {
    const axis=turn%2?'z':'x';
    const places=['a','b'].map((id,i)=>({id,x:0,z:0,turn,[axis]:500*i}));
    const room=fitManagers({...newRoom('Room'),places},map,0,{start:120,between:200,end:120,depth:300});
    const [first,middle,last]=room.places.filter(p=>p.manager);
    // Return just the sides attached to adjacent posts.
    const sides=p=>managerMounts(room,map,p).map(m=>m.side);
    const direction=[1,2].includes(turn)?-1:1;
    assert.deepEqual(sides(first),[direction]);
    assert.deepEqual(sides(middle),[-direction,direction]);
    assert.deepEqual(sides(last),[-direction]);
    assert.ok(managerMounts(room,map,middle).every(m=>m.z===0));
    assert.deepEqual(sides({...first,[axis]:first[axis]-1}),[]);
  }
});

test('door state belongs to one manager and clears on conversion to an open channel',()=>{
  const racks=new Map([['a',newRack('Lab')]]);
  const room={...newRoom('Room'),places:[{id:'a',x:0,z:0,turn:0}]};
  const options={start:120,between:200,end:120,depth:300};
  const fitted=fitManagers(room,racks,0,options);
  fitted.places[1].doorOpen=true;
  assert.deepEqual(readRoom(roomFile(fitted,racks),racks),fitted);
  assert.deepEqual(fitManagers(fitted,racks,0,options),fitted);
  const changed=fitManagers(fitted,racks,0,{...options,start:200});
  assert.equal(changed.places[1].doorOpen,undefined);
  fitted.places[1].doorOpen='false';
  assert.throws(()=>checkRoom(fitted,racks));
});

test('projecting managers stay attached when refitting a four-post row in any orientation',()=>{
  const map=new Map(['a','b'].map(id=>[id,{...newRack(id),depth:350,inset:0}]));
  const options={start:120,between:200,end:120,depth:300};
  for (const turn of [0,1,2,3]) {
    const [along,cross]=turn%2?['z','x']:['x','z'];
    const places=['a','b'].map((id,i)=>({id,turn,[along]:600*i,[cross]:400}));
    const row=fitManagers({...newRoom('Lab'),places},map,0,{...options,projection:75});
    const restored=readRoom(roomFile(row,map),map);
    assert.equal(rackRow(restored,map,1).projection,75);
    assert.deepEqual(fitManagers(restored,map,1,options),row);
    const managers=row.places.filter(p=>p.manager);
    assert.deepEqual(managers.map(m=>m[cross]),Array(3).fill(turn<2?525:325));
    assert.deepEqual(managers.map(m=>managerMounts(row,map,m).length),[1,2,1]);
    assert.throws(()=>fitManagers(row,map,0,{...options,projection:300}),/projection/);
  }
});

test('unequal feet keep cable managers centred on the uprights in every orientation',()=>{
  const map=new Map([['a',{...newRack(),style:'two-post',width:500,depth:735,rearFoot:435}]]);
  for (const turn of [0,1,2,3]) {
    const room={...newRoom('Lab'),places:[{id:'a',turn,x:0,z:0}]};
    const next=fitManagers(room,map,0,{start:120,between:0,end:120,depth:300});
    assert.equal(rackRow(next,map,0).row.length,3);
    for (const m of next.places.slice(1)) {
      assert.equal(m[turn%2?'x':'z'],turn<2?285:150);
      assert.equal(managerMounts(next,map,m)[0].z,0);
    }
  }
});

test('unplacing a rack or either side of an ODF removes only incident room links',()=>{
  const cable=(a,b)=>({ends:[{rack:a},{rack:b}]});
  const frame={odf:'frame',bays:['left','right']};
  const room={...layout,places:[first,frame,space],cables:[cable('a','left'),cable('right','b'),cable('b','c')]};
  assert.deepEqual(unplace(room,0).cables,room.cables.slice(1));
  assert.deepEqual(unplace(room,1).cables,room.cables.slice(2));
  assert.deepEqual(unplace(room,2).cables,room.cables);
  assert.equal(unplace(room,-1),room);
  assert.equal(room.places.length,3);
  assert.equal(room.cables.length,3);
});

test('tile dimensions and wall colours belong to a room and survive a portable export',()=>{
  const finishes={tileSize:500,tiles:'#252629',walls:'#38393b'};
  const file=roomFile({...layout,finishes},racks);
  assert.deepEqual(readRoom(file,racks).finishes,finishes);
  assert.equal(readRoom(roomFile(layout,racks),racks).finishes,undefined);
  const smooth={tiles:'#768190',walls:'#8d9196'};
  assert.deepEqual(readRoom(roomFile({...layout,finishes:smooth},racks),racks).finishes,smooth);
  for (const change of [{tileSize:0},{tileSize:1.5},{tiles:'black'},{walls:null}])
    assert.throws(()=>readRoom({version:1,room:{...layout,finishes:{...finishes,...change}}},racks),/finishes/);
});
