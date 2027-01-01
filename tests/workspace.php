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
$room->cables[0]->printLabel=(object)['lineA'=>'Private label'];
$rack->cables=[(object)['printLabel'=>(object)['lineB'=>'Private cable instruction']]];
check(!isset(sharedRack($rack)->cables[0]->printLabel) && isset($rack->cables[0]->printLabel));
check(!isset(sharedLayout($room)->cables[0]->printLabel) && isset($room->cables[0]->printLabel));
$rack->name='Renamed';
$rack->items[0]->fibreNotes=(object)['41'=>'Private field note'];
check(!isset(sharedRack($rack)->items[0]->fibreNotes) && isset($rack->items[0]->fibreNotes));
$rack->assetId='Private cabinet reference';
$rack->location='Private building details';
$rack->items[0]->trayLabels=[(object)['service'=>'Spine','fibres'=>['Sensitive site']],null];
$source->rooms=array_reverse($source->rooms);
check(appendRevision($db,3,$source)===4);
check(resolveView($db,$rackLink)['racks'][0]->name==='Renamed');
check(resolveView($db,$roomLink)['rooms'][0]->name==='Hall');
check(!str_contains(json_encode(resolveView($db,$roomLink)),'Private'));
check(!str_contains(json_encode(resolveView($db,$rackLink)),'Private'));
check(latest($db)['workspace']->racks[1]->assetId===$rack->assetId);
check(latest($db)['workspace']->racks[1]->location===$rack->location);
query($db,'DELETE FROM view_links WHERE guid=?',[$roomLink]);
check(resolveView($db,$roomLink)===null && resolveView($db,$rackLink)!==null);
// A draft belongs to one room and its edit ID never grants playback.
$db->exec('CREATE TABLE demos (guid TEXT PRIMARY KEY,room TEXT,version INTEGER,title TEXT,draft TEXT,link TEXT UNIQUE,snapshot TEXT)');
$demo=json_decode('{"title":"Opening","shots":[{"at":0,"pan":0,"sound":false,"caption":"","position":[0,0,55],"target":[0,0,0]}],"hold":2}');
$edit=fn($action,$options=[])=>editDemo($db,(object)($options+['action'=>$action,'room'=>$room->guid]));
check($edit('demoSave',['version'=>0,'demo'=>(object)[]])===[400]);
[$status,$meta]=$edit('demoSave',['version'=>0,'demo'=>$demo]);
check($status===200 && publishedDemo($db,$meta['id'])===null);
check($edit('demoLoad',$meta)[1]['demo']==$demo);
check($edit('demoLoad',$meta+['room'=>$source->rooms[0]->guid])===[404]);
check($edit('demoPublish',$meta+['revision'=>3])===[409]);
[$status,$live]=$edit('demoPublish',$meta+['revision'=>4]);
check($status===200 && $live['link']!==$meta['id']);
$published=publishedDemo($db,$live['link']);
check($published['demo']==$demo && !str_contains(json_encode($published),'Private'));
check(str_contains(json_encode($published),'Sensitive site'));
$shot=$demo->shots[0];
foreach ([null,1,['racks','racks'],['bad'],[false]] as $invalid) {
    $shot->layers=$invalid;
    check(!validDemo($demo));
}
$shot->layers=[];
check(validDemo($demo));
$shot->layers=['racks','managers','runway','devices','Power','Copper','Fibre'];
check(validDemo($demo));
$shot->dark=1;
check(!validDemo($demo));
$shot->dark=true;
$shot->powerOff='false';
check(!validDemo($demo));
$shot->powerOff=true;
$shot->trace='invalid';
check(!validDemo($demo));
$shot->trace=newGuid();
check(validDemo($demo));
$demo->title='New cut';
$demo->hideFibreLabels=true;
check($edit('demoSave',$meta+['demo'=>$demo])===[409]);
[$status,$saved]=$edit('demoSave',$live+['demo'=>$demo]);
check($status===200 && publishedDemo($db,$live['link'])==$published);
[$status,$updated]=$edit('demoPublish',$saved+['revision'=>4]);
check($status===200 && $updated['link']===$live['link'] && publishedDemo($db,$live['link'])['demo']==$demo);
$snapshot=json_encode(publishedDemo($db,$live['link']));
check(str_contains($snapshot,'Spine') && !str_contains($snapshot,'Sensitive site'));
check(str_contains(json_encode(latest($db)['workspace']),'Sensitive site'));
[$status,$private]=$edit('demoRevoke',$updated);
check($status===200 && publishedDemo($db,$live['link'])===null);
check($edit('demoDelete',$private)[0]===200 && $edit('demoList')[1]['demos']===[]);
echo "Demo snapshots, stale versions, isolation and revocation passed.\n";

$demo->backing='YQ==';
$demo->backingDb=1;
check(!validDemo($demo));
$demo->backingDb=-27;
[$status,$music]=$edit('demoSave',['version'=>0,'demo'=>$demo]);
check($status===200);
$voice=clone $demo;
unset($voice->backing);
$voice->voice='Yg==';
$voice->seconds=9;
$voice->backingDb=-30;
$update=$music+['keepBacking'=>true,'demo'=>$voice];
[$status,$next]=$edit('demoSave',$update);
check($status===200 && $edit('demoSave',$update)===[409]);
$cut=$edit('demoLoad',$next)[1]['demo'];
check($cut->backing==='YQ==' && $cut->voice==='Yg==' && $cut->backingDb===-30);
check($edit('demoDelete',$next)[0]===200);
$room->guid=$rack->guid;
try {
    identifyWorkspace($source);
    check(false);
} catch (InvalidArgumentException $e) {}
echo "GUIDs, isolated rack and room views, ODF bays, live edits and revocation passed.\n";
