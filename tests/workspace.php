<?php
if (PHP_SAPI !== 'cli') exit;
require __DIR__.'/../public/workspace.php';

$db = new PDO('sqlite::memory:');
$db->exec('CREATE TABLE revisions (revision INTEGER PRIMARY KEY, document TEXT NOT NULL)');
$db->exec('CREATE TABLE browsers (id TEXT PRIMARY KEY, approved INTEGER DEFAULT 0, expires INTEGER)');
// Fail the test even when PHP assertions are disabled.
function check(bool $condition): void {
    if (!$condition) throw new RuntimeException('Failed storage check');
}
query($db,'INSERT INTO browsers (id,expires) VALUES (?,?), (?,?)',
    ['123456ABCDEF',time()+60,'999999999999',time()-60]);
check(!approve($db,'999999999999'));
check(approve($db,'1234-56ab-cdef'));
check(!approve($db,'1234-56ab-cdef'));
check(latest($db)['revision']===0);
$data = json_decode('{"racks":[{"name":"Test","items":[],"units":12}],"rackIds":["first"],"rooms":[]}');
check(appendRevision($db,0,$data)===1);
$data->racks[0]->name='Updated';
check(appendRevision($db,0,$data)===0);
check(appendRevision($db,1,$data)===2);
check(latest($db)['workspace']==$data);
check(json_decode(query($db,'SELECT document FROM revisions WHERE revision=1')->fetchColumn())->racks[0]->name==='Test');
$data->rooms[]=(object)['places'=>[(object)['id'=>'absent']],'name'=>'Test'];
check(!validWorkspace($data));
echo "Approval, revision history, stale writes and reference checks passed.\n";

// The public projection follows a project, never its index or its display name.
$db->exec('CREATE TABLE view_links (project TEXT PRIMARY KEY, guid TEXT UNIQUE)');
$source = json_decode('{"racks":[{"name":"Private","units":12,"items":[]},{"name":"Placed","units":12,"items":[{}]},{"name":"Incoming","units":12,"items":[]},{"name":"Outgoing","units":12,"items":[]}],"rackIds":["p","r","i","o"],"rooms":[{"name":"Hall","places":[{"id":"r"},{"odf":"frame","bays":["i","o"]}],"runway":{},"cables":[{}]},{"name":"Private room","places":[]}]}');
check(appendRevision($db,2,$source)===3);
$room = $source->rooms[0];
$rack = $source->racks[1];
check(isGuid($rack->items[0]->guid) && isGuid($room->places[0]->guid));
check(isGuid($room->runway->guid) && isGuid($room->cables[0]->guid));
$roomLink = newGuid();
$rackLink = newGuid();
query($db,'INSERT INTO view_links VALUES (?,?),(?,?)',[$room->guid,$roomLink,$rack->guid,$rackLink]);
check(resolveView($db,$room->guid)===null && resolveView($db,'bad')===null);
$visible = resolveView($db,$roomLink);
check($visible['rackIds']===['r','i','o'] && $visible['rooms']==[$room]);
check(!str_contains(json_encode($visible),'Private'));
check(resolveView($db,$rackLink)==['rooms'=>[],'rackIds'=>['r'],'racks'=>[$rack]]);
$rack->name='Renamed';
$source->rooms=array_reverse($source->rooms);
check(appendRevision($db,3,$source)===4);
check(resolveView($db,$rackLink)['racks'][0]->name==='Renamed');
check(resolveView($db,$roomLink)['rooms'][0]->name==='Hall');
query($db,'DELETE FROM view_links WHERE guid=?',[$roomLink]);
check(resolveView($db,$roomLink)===null && resolveView($db,$rackLink)!==null);
$room->guid=$rack->guid;
try {
    identifyWorkspace($source);
    check(false);
} catch (InvalidArgumentException $e) {}
echo "GUIDs, isolated rack and room views, ODF bays, live edits and revocation passed.\n";
