import test from 'node:test';
import assert from 'node:assert/strict';
import {saveQueue,validateWorkspace,identifyWorkspace} from '../public/js/workspace.js';
import {newRack} from '../public/js/core/rack.js';
import {newRoom} from '../public/js/core/room.js';

const initial={racks:[newRack('Edge')],rackIds:['a'],
  rooms:[{...newRoom('Hall'),places:[{id:'a',x:100,z:100,turn:0}]}]};

test('the workspace preserves project IDs and validates every room before opening',()=>{
  assert.deepEqual(validateWorkspace(initial),initial);
  assert.throws(()=>validateWorkspace({...initial,rackIds:['b']}),/missing/);
  assert.throws(()=>validateWorkspace({...initial,rackIds:['a','a'],racks:[...initial.racks,...initial.racks]}),/IDs/);
});

test('a save in flight coalesces later edits and advances revisions in order',async()=>{
  const sent=[],states=[];
  const queue=saveQueue(4,initial,async request=>{
    sent.push(request);
    return {revision:request.revision+1};
  },state=>states.push(state));
  const update=structuredClone(initial);
  update.racks[0].name='One';
  const done=queue.save(update);
  update.racks[0].name='Two';
  queue.save(update);
  update.racks[0].name='Three';
  queue.save(update);
  assert.ok(queue.dirty);
  await done;
  await queue.save(update);
  assert.deepEqual(sent.map(r=>[r.revision,r.workspace.racks[0].name]),[[4,'One'],[5,'Three']]);
  assert.deepEqual(states,['saving','saved']);
  assert.equal(queue.dirty,false);
  assert.equal(queue.revision,6);
});

test('a conflicting revision never auto-retries or replaces the in-memory edits',async()=>{
  let calls=0,status;
  const queue=saveQueue(5,initial,async()=>{
    calls++;
    throw Object.assign(Error(),{status:409});
  },s=>status=s);
  const updated={...initial,rooms:[]};
  await queue.save(updated);
  await queue.save(updated);
  assert.equal(status,'conflict');
  assert.equal(calls,1);
  assert.equal(queue.dirty,true);
  assert.deepEqual(JSON.parse(queue.snapshot),updated);
});

test('after a network failure the latest local change can be retried',async()=>{
  let online=false;
  const queue=saveQueue(1,initial,async request=>{
    if (!online) throw Error();
    return {revision:request.revision+1};
  },()=>{});
  await queue.save({...initial,rooms:[]});
  assert.ok(queue.dirty);
  online=true;
  await queue.retry();
  assert.equal(queue.revision,2);
  assert.equal(queue.dirty,false);
});

test('server GUIDs survive editing and reloading without conflating rack and placement',()=>{
  const w=structuredClone(initial);
  w.racks[0].items.push({type:'router',u:3});
  identifyWorkspace(w);
  const ids=[w.rooms[0],w.rooms[0].places[0],w.racks[0],w.racks[0].items[0]].map(o=>o.guid);
  assert.equal(new Set(ids).size,4);
  assert.ok(ids.every(id=>id.length===36));
  w.racks[0].name='Renamed';
  assert.deepEqual(identifyWorkspace(validateWorkspace(w)),w);
});

test('a room can be shared before its first rack has been placed',()=>{
  const roomOnly={racks:[],rackIds:[],rooms:[newRoom('New')]};
  assert.deepEqual(validateWorkspace(roomOnly,true),roomOnly);
  assert.throws(()=>validateWorkspace(roomOnly),/Missing/);
});
