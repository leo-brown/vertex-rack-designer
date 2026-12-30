<?php
declare(strict_types=1);

// A browser ID identifies a pending request. Only the separate, high-entropy
// HttpOnly cookie can redeem that request after approval.
const COOKIE_NAME = '__Host-vertex-rack';
const LIFETIME = 180 * 86400;
const MAX_BYTES = 4194304;

// Open a connection using the deployment's database settings.
function database(): PDO {
    return new PDO(getenv('RACK_DSN') ?: 'mysql:unix_socket=/run/mysqld/mysqld.sock;dbname=vertexrack;charset=utf8mb4',
        getenv('RACK_USER') ?: 'vertexrack', getenv('RACK_PASSWORD') ?: '', [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
}

// Execute a parameterised statement and return it for fetching or counting rows.
function query(PDO $db, string $sql, array $args = []): PDOStatement {
    $stmt = $db->prepare($sql);
    $stmt->execute($args);
    return $stmt;
}

// Extend access only for a pending browser whose request is still valid.
function approve(PDO $db, string $id): bool {
    $id = strtoupper(str_replace(['-', ' '], '', trim($id)));
    if (!preg_match('/^[A-F0-9]{12}$/D', $id)) return false;
    return query($db, 'UPDATE browsers SET approved=1,expires=? WHERE id=? AND approved=0 AND expires>?',
        [time()+LIFETIME, $id, time()])->rowCount() === 1;
}

// Return the newest complete document or the empty revision before the first save.
function latest(PDO $db): array {
    $row = query($db, 'SELECT revision, document FROM revisions ORDER BY revision DESC LIMIT 1')->fetch();
    return $row ? ['revision'=>(int)$row['revision'], 'workspace'=>json_decode($row['document'], false, 64, JSON_THROW_ON_ERROR)]
        : ['revision'=>0, 'workspace'=>null];
}

// Check project IDs, basic layout fields and direct rack references before saving.
function validWorkspace($data): bool {
    if (!is_object($data) || !is_array($data->racks ?? null) || !$data->racks ||
        !is_array($data->rackIds ?? null) || !is_array($data->rooms ?? null) ||
        count($data->rackIds) !== count($data->racks)) return false;
    $ids = [];
    foreach ($data->rackIds as $i=>$id) {
        $rack = $data->racks[$i];
        if (!is_string($id) || !preg_match('/^[a-zA-Z0-9_-]{1,100}$/D', $id) || isset($ids[$id]) ||
            !is_string($rack->name ?? null) || !is_array($rack->items ?? null) ||
            !is_int($rack->units ?? null) || $rack->units<1 || $rack->units>60) return false;
        $ids[$id] = true;
    }
    foreach ($data->rooms as $room) {
        if (!is_string($room->name ?? null) || !is_array($room->places ?? null)) return false;
        foreach ($room->places as $p) {
            if (!is_object($p) || (isset($p->id) && (!is_string($p->id) || !isset($ids[$p->id])))) return false;
        }
    }
    return true;
}

// Random v4 identifiers are also used for links. A project ID never grants access.
function newGuid(): string {
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 15) | 64);
    $bytes[8] = chr((ord($bytes[8]) & 63) | 128);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s',str_split(bin2hex($bytes),4));
}

// Reject malformed and ambiguous identities before a lookup or save.
function isGuid(mixed $value): bool {
    return is_string($value) && preg_match('/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/D',$value)===1;
}

// The database stores a document per revision. Preserve legacy routing keys
// and give each independently editable object its own persistent identity.
function identifyWorkspace(object $workspace): void {
    $seen = [];
    foreach ([...$workspace->racks,...$workspace->rooms] as $project) {
        $objects = [$project,...($project->items ?? []),...($project->places ?? []),...($project->cables ?? [])];
        if (isset($project->runway)) $objects[] = $project->runway;
        foreach ($objects as $object) {
            if (!is_object($object)) throw new InvalidArgumentException();
            $object->guid ??= newGuid();
            if (!isGuid($object->guid) || isset($seen[$object->guid])) throw new InvalidArgumentException();
            $seen[$object->guid] = true;
        }
    }
}

// Resolve against the latest saved revision. Never send the workspace to
// a guest and rely on client-side filtering to hide unrelated designs.
function sharedProject(?object $workspace, string $project): ?array {
    if (!$workspace || !isGuid($project)) return null;
    foreach ($workspace->racks as $i=>$rack) {
        if (($rack->guid ?? null)===$project)
            return ['racks'=>[$rack], 'rackIds'=>[$workspace->rackIds[$i]], 'rooms'=>[]];
    }
    foreach ($workspace->rooms as $room) {
        if (($room->guid ?? null)!==$project) continue;
        $result = ['rooms'=>[$room], 'racks'=>[], 'rackIds'=>[]];
        $placed = [];
        foreach ($room->places as $p) {
            if (isset($p->odf)) {
                foreach ($p->bays as $id) $placed[$id] = true;
            } elseif (isset($p->id)) $placed[$p->id] = true;
        }
        foreach ($workspace->rackIds as $i=>$id) {
            if (!isset($placed[$id])) continue;
            $result['racks'][] = $workspace->racks[$i];
            $result['rackIds'][] = $id;
        }
        return $result;
    }
    return null;
}

// Only the random link GUID is accepted for anonymous viewing.
function resolveView(PDO $db, mixed $link): ?array {
    if (!isGuid($link)) return null;
    $project = query($db,'SELECT project FROM view_links WHERE guid=?',[$link])->fetchColumn();
    return $project ? sharedProject(latest($db)['workspace'],$project) : null;
}

// Approved editors only. Repeated creation returns the existing link.
// Compare the link on deletion so a stale dialog cannot revoke its replacement.
function manageLink(PDO $db, object $data): never {
    $project = $data->project ?? null;
    if (!isGuid($project)) reply(400);
    $current = latest($db);
    if (($data->revision ?? null)!==$current['revision']) reply(409);
    if (!sharedProject($current['workspace'],$project)) reply(404);
    if ($data->action==='createLink') {
        try {
            query($db,'INSERT INTO view_links (project,guid) VALUES (?,?)',[$project,newGuid()]);
        } catch (PDOException $error) {
            if ($error->getCode()!=='23000') throw $error;
        }
    } elseif ($data->action==='revokeLink') {
        if (!isGuid($data->link ?? null)) reply(400);
        if (!query($db,'DELETE FROM view_links WHERE project=? AND guid=?',[$project,$data->link])->rowCount()) reply(409);
    }
    $link = query($db,'SELECT guid FROM view_links WHERE project=?',[$project])->fetchColumn();
    reply(200,['link'=>$link ?: null]);
}

// Only one writer can insert the next primary key. Stale writes never replace a row.
function appendRevision(PDO $db, int $base, $workspace): int {
    if (!validWorkspace($workspace)) throw new InvalidArgumentException();
    identifyWorkspace($workspace);
    $json = json_encode($workspace, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if (strlen($json)>MAX_BYTES) throw new InvalidArgumentException();
    $current = (int)query($db,'SELECT MAX(revision) FROM revisions')->fetchColumn();
    if ($base !== $current) return 0;
    try {
        query($db,'INSERT INTO revisions (revision, document) VALUES (?,?)',[$base+1, $json]);
    } catch (PDOException $e) {
        if ($e->getCode()==='23000') return 0;
        throw $e;
    }
    return $base+1;
}

// Finish the request with the supplied HTTP status and JSON payload.
function reply(int $status, array $payload=[]): never {
    http_response_code($status);
    echo json_encode($payload, JSON_THROW_ON_ERROR);
    exit;
}

// Dispatch browser access and revision operations for the current session.
function handleRequest(): never {
    header('Cache-Control: no-store, private');
    header('Content-Type: application/json');
    header('Cross-Origin-Resource-Policy: same-origin');
    $method = $_SERVER['REQUEST_METHOD'];
    if (!in_array($method,['GET','POST'],true)) reply(405);
    if (($_SERVER['HTTP_X_VERTEX_WORKSPACE'] ?? '') !== '1' ||
        ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? 'same-origin') !== 'same-origin') reply(403);
    $data = null;
    if ($method==='POST') {
        if (($_SERVER['CONTENT_TYPE'] ?? '') !== 'application/json') reply(415);
        $body = file_get_contents('php://input',false,null,0,MAX_BYTES+1025);
        if (strlen($body)>MAX_BYTES+1024) reply(413);
        $data = json_decode($body,false,64,JSON_THROW_ON_ERROR);
        if (!is_object($data)) reply(400);
    }
    $db = database();
    // Handle a viewer before reading cookies, including on an editor's browser.
    if (($data->action ?? null)==='view') {
        $project = resolveView($db,$data->link ?? null);
        if (!$project) reply(404);
        reply(200,['workspace'=>$project]);
    }
    $token = $_COOKIE[COOKIE_NAME] ?? '';
    $browser = $token ? query($db,'SELECT id, approved FROM browsers WHERE token_hash=? AND expires>?',
        [hash('sha256',$token),time()])->fetch() : false;
    $action = $data->action ?? '';
    if (!$browser && $action==='request') {
        query($db,'DELETE FROM browsers WHERE expires<=?',[time()]);
        if ((int)query($db,'SELECT COUNT(*) FROM browsers WHERE approved=0')->fetchColumn()>=100) reply(429);
        $token = bin2hex(random_bytes(32));
        $id = strtoupper(bin2hex(random_bytes(6)));
        query($db,'INSERT INTO browsers (id,token_hash,expires) VALUES (?,?,?)',
            [$id,hash('sha256',$token),time()+600]);
        setcookie(COOKIE_NAME,$token,['expires'=>time()+LIFETIME,'path'=>'/','secure'=>true,
            'httponly'=>true,'samesite'=>'Strict']);
        reply(200,['pending'=>$id]);
    }
    if (!$browser) reply(401);
    if (!$browser['approved']) reply(200,['pending'=>$browser['id']]);
    if ($method==='GET') {
        if (isset($_GET['revision'])) {
            reply(200,['revision'=>(int)query($db,'SELECT MAX(revision) FROM revisions')->fetchColumn()]);
        }
        reply(200,latest($db)+['browser'=>$browser['id']]);
    }
    if (in_array($action,['linkStatus','createLink','revokeLink'],true)) manageLink($db,$data);
    if ($action==='approve' && is_string($data->id ?? null)) reply(approve($db,$data->id)?200:404);
    if ($action==='logout') {
        query($db,'DELETE FROM browsers WHERE id=?',[$browser['id']]);
        reply(200);
    }
    if ($action!=='save' || !is_int($data->revision ?? null)) reply(400);
    $revision=appendRevision($db,$data->revision,$data->workspace ?? null);
    if (!$revision) reply(409);
    reply(200,['revision'=>$revision]);
}

if (PHP_SAPI==='cli') {
    if (realpath($_SERVER['SCRIPT_FILENAME']) !== __FILE__) return;
    if (($argv[1] ?? '')==='approve' && approve(database(),$argv[2] ?? '')) exit("Browser approved.\n");
    if (($argv[1] ?? '')==='identify') {
        $db = database();
        $current = latest($db);
        $workspace = $current['workspace'];
        if (!$workspace) exit("No designs.\n");
        $before = json_encode($workspace,JSON_THROW_ON_ERROR);
        identifyWorkspace($workspace);
        if ($before===json_encode($workspace,JSON_THROW_ON_ERROR)) exit("All designs already identified.\n");
        $revision = appendRevision($db,$current['revision'],$workspace);
        if (!$revision) { fwrite(STDERR,"Workspace changed. Retry.\n"); exit(1); }
        exit("Identified designs in revision $revision.\n");
    }
    if (($argv[1] ?? '')==='export') {
        echo json_encode(latest(database()), JSON_THROW_ON_ERROR), "\n";
        exit;
    }
    if (($argv[1] ?? '')==='restore' && ctype_digit($argv[2] ?? '')) {
        $document = json_decode(stream_get_contents(STDIN),false,64,JSON_THROW_ON_ERROR);
        $result = appendRevision(database(),(int)$argv[2],$document);
        if ($result) exit("Saved revision $result.\n");
        fwrite(STDERR,"Workspace has changed. Nothing saved.\n");
        exit(1);
    }
    fwrite(STDERR,"Use approve ID, identify, export or restore CURRENT_REVISION.\n");
    exit(1);
}

try {
    handleRequest();
} catch (JsonException | InvalidArgumentException $e) {
    reply(400);
} catch (Throwable $e) {
    error_log('Workspace storage error: '.get_class($e).' '.$e->getCode());
    reply(503);
}
