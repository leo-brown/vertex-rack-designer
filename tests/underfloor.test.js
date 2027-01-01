import test from 'node:test';
import assert from 'node:assert/strict';
import {Raycaster,Vector3} from '../public/vendor/three.module.js';
import {newRack,baseHeight} from '../public/js/core/rack.js';
import {newRoom,readRoom,roomFile,floorOpenings} from '../public/js/core/room.js';
import {rackRoutes,roomRoutes} from '../public/js/core/routes.js';
import {roomSurfaces} from '../public/js/render/room-surfaces.js';

test('both ends of paired 16 A feeds must have floor openings',()=>{
  const racks=new Map([
    ['main',{...newRack('Source'),items:[{type:'pdu6C19',side:'rear',u:13,deviceId:'strip'}]}],
    ['row',{...newRack('Row'),style:'two-post',width:500,depth:560,rearFoot:300,items:[15,17].map((u,i)=>
      ({type:'pduC13',side:'rear',orientation:'front',u,deviceId:'load'+i}))}]
  ]);
  const room={...newRoom('Test'),places:[
    {id:'main',x:800,z:800,turn:0,floorPort:true},
    {id:'row',x:2700,z:2000,turn:3}
  ],cables:[0,1].map(i=>({type:'power',length:7000,diameter:10,jacket:'#23262c',ends:[
    {rack:'main',device:'strip',bank:'C19',port:i+1},
    {rack:'row',device:'load'+i,bank:'C20',port:1}
  ]}))};
  assert.ok(roomRoutes(room,racks).every(l=>l.via==='direct overhead'));
  room.places[1].floorPort=true;
  const restored=readRoom(roomFile(room,racks),racks);
  assert.deepEqual(restored.places,room.places);
  for (const turn of [0,1,2,3]) {
    restored.places[1].turn=turn;
    const holes=floorOpenings(restored,racks);
    const feeds=roomRoutes(restored,racks);
    const crossings=feeds.map(link=>{
      assert.equal(link.via,'Underfloor');
      assert.ok(link.spare>0 && link.points.some(p=>p[1]<-100));
      assert.deepEqual(link.points[0],link.ports[0].boot);
      assert.deepEqual(link.points.at(-1),link.ports[1].boot);
      const cuts=link.points.filter(p=>p[1]===0);
      assert.equal(cuts.length,2);
      cuts.forEach(([x,,z],j)=>{
        assert.equal(holes[j].radius,75);
        assert.equal(Math.hypot(x-holes[j].x,z-holes[j].z),7);
      });
      return cuts.map((pt,j)=>link.ports[j].frame.local(pt));
    });
    for (const [i,id] of ['main','row'].entries()) {
      const local=rackRoutes(id,racks,[restored]);
      assert.equal(Math.abs(crossings[0][i][0]-crossings[1][i][0]),14);
      for (const [j,l] of local.entries()) {
        assert.equal(l.used,feeds[j].used);
        assert.ok(l.points.at(-1).every((v,k)=>Math.abs(v-crossings[j][i][k])<1e-6));
        assert.equal(l.points.at(-1)[1],-baseHeight(racks.get(id)));
      }
    }
  }
  room.places[1].floorPort='yes';
  assert.throws(()=>readRoom(roomFile(room,racks),racks),/openings/);
});

test('openings cut the floor and grid, and close when a placement moves',()=>{
  const {layout,group,floor,grid}=roomSurfaces(),room=newRoom('Test');
  function hit(x) {
    group.updateMatrixWorld();
    const ray=new Raycaster(new Vector3(x,200,500),new Vector3(0,-1,0));
    return ray.intersectObjects([floor,grid]).length>0;
  }
  layout(room,[{x:500,z:500,radius:75}]);
  assert.equal(hit(500),false);
  assert.equal(hit(560),false);
  assert.equal(hit(585),true);
  layout(room,[{x:1000,z:500,radius:75}]);
  assert.equal(hit(500),true);
  assert.equal(hit(1000),false);
  layout(room);
  assert.equal(hit(1000),true);
});
