<?php
if (PHP_SAPI !== 'cli') exit;
require __DIR__.'/../workspace.php';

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
