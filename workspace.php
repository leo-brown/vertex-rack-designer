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

// Only one writer can insert the next primary key. Stale writes never replace a row.
function appendRevision(PDO $db, int $base, $workspace): int {
    if (!validWorkspace($workspace)) throw new InvalidArgumentException();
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
    fwrite(STDERR,"Use approve ID, export or restore CURRENT_REVISION.\n");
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
