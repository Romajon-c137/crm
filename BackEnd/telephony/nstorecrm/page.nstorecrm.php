<?php
if (!defined('FREEPBX_IS_AUTH') || !isset($_SESSION['AMP_user']) || !$_SESSION['AMP_user']->checkSection('*')) {
    http_response_code(403);
    exit;
}
$_SESSION['nstoretoken'] ??= bin2hex(random_bytes(32));
$message = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['nstore'])) {
    if (!hash_equals($_SESSION['nstoretoken'], (string)($_POST['token'] ?? ''))) {
        http_response_code(403);
        exit;
    }
    $sock = @stream_socket_client('unix:///run/nstore-admin.sock', $errno, $error, 3);
    $message = 'Нет ответа от коннектора';
    if ($sock) {
        stream_set_timeout($sock, 18);
        fwrite($sock, json_encode(['action'=>$_POST['nstore'],'url'=>trim($_POST['webhook']??''),'secret'=>trim($_POST['crmkey']??'')])."\n");
        $message = fgets($sock, 512) ?: $message;
        fclose($sock);
    }
}
?>
<div class="container-fluid"><h1>NSTORE CRM</h1>
<div class="panel panel-default" style="max-width:660px"><div class="panel-body">
<?php if ($message): ?><p class="alert alert-info"><?=htmlspecialchars($message, ENT_QUOTES, 'UTF-8')?></p><?php endif ?>
<form method="post" action="config.php?display=nstorecrm" autocomplete="off">
<input type="hidden" name="token" value="<?=$_SESSION['nstoretoken']?>">
<button class="btn btn-default" formnovalidate name="nstore" value="test">Проверить текущее подключение</button>
<hr><h3>Подключить пространство</h3>
<p>В CRM откройте настройки телефонии и нажмите «Подключить АТС». Вставьте сюда оба значения. Для смены пространства сначала отключите прежнюю линию в CRM.</p>
<label for="crmurl">Webhook</label><input class="form-control" type="url" id="crmurl" name="webhook" required maxlength="200">
<br><label for="crmkey">Секретный ключ</label><input class="form-control" type="password" id="crmkey" name="crmkey" autocomplete="new-password" required maxlength="64">
<br><button class="btn btn-primary" name="nstore" value="save">Проверить и подключить</button>
</form></div></div></div>
