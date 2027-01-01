import test from 'node:test';
import assert from 'node:assert/strict';
import {insert,newRack,setModule} from '../public/js/core/rack.js';
import {connectionPorts,forMode} from '../public/js/core/ports.js';
import {newRoom} from '../public/js/core/room.js';
import {roomRoutes} from '../public/js/core/routes.js';
import {fibreMap} from '../public/js/core/fibre-map.js';
import {socketTarget} from '../public/js/render/port-picking.js';

test('the four SRS3000 carriers retain absolute strand addresses across an empty bay',()=>{
  const full=insert(newRack(),'srs3000',11);
  const ports=connectionPorts(full);
  assert.equal(ports.length,48);
  assert.ok(ports.every((p,i)=>p.end.bank==='panel' && p.fixed==='LC/UPC' && p.number===i+1));
  assert.match(forMode(ports[46],'duplex').title,/47–48$/);
  const remaining=connectionPorts(setModule(full,11,1,null));
  assert.equal(remaining.length,36);
  assert.equal(remaining[12].end.port,25);
  assert.deepEqual(remaining[12].point,ports[24].point);
});

test('SC/APC Cablelinks have 12 individually selectable sockets on duplex plug centres',()=>{
  const ports=connectionPorts(insert(newRack(),'cablelinkSc',10));
  assert.equal(ports.length,12);
  assert.ok(ports.every(p=>p.fixed==='SC/APC' && socketTarget(p).scale.x===11));
  for (let i=0;i<12;i+=2) {
    const [left,right]=ports.slice(i,i+2);
    assert.ok(Math.abs(right.point[0]-left.point[0]-12.4)<1e-6);
    assert.equal(forMode(left,'duplex').point[0],(left.point[0]+right.point[0])/2);
  }
});

test('Cable Plan sees direct rack patches, separate circuits and gaps without an ODF',()=>{
  const room={...newRoom('Lab'),places:[{id:'rack',x:0,z:0,turn:0}]};
  const rack={...newRack('R'),items:[
    {type:'srs3000',u:11,deviceId:'street',modules:['','',null,'']},
    {type:'cablelinkSc',u:10,deviceId:'a',label:'TBC'},
    {type:'cablelinkSc',u:9,deviceId:'b',label:'TBC'},
    {type:'olt',u:15,deviceId:'olt'}],
    cables:[{type:'fibre',mode:'simplex',diameter:2,length:3000,jacket:'#ffd324',ends:[
      {device:'street',bank:'panel',port:48,termination:'LC/UPC'},
      {device:'olt',bank:'PON',port:4,termination:'SC/UPC'}]}]};
  const racks=new Map([['rack',rack]]);
  const groups=fibreMap(room,racks,roomRoutes(room,racks));
  assert.deepEqual(groups.map(g=>[g.rows.length,g.routed]),[[36,1],[12,0],[12,0]]);
  const last=groups[0].rows.at(-1);
  assert.equal(last.number,48);
  assert.equal(last.destination.label,'PON 4');
  assert.deepEqual(last.via,[]);
});
