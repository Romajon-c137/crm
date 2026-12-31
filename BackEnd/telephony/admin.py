import fcntl
import json
import os
import re
import subprocess
import sys
import urllib.error
import uuid
from pathlib import Path
from bridge import post


def authorized(config):
    # A random challenge can never confirm a real probe. Only a verified
    # signature reaches the expired challenge response.
    try:
        post(config, json.dumps(dict(challenge=str(uuid.uuid4()), ami=True)), '/probe')
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 409):
            return exc.code == 409
        raise
    raise ValueError()


def main():
    request = json.loads(sys.stdin.buffer.readline(1024))
    name = os.environ['INSTANCE']
    unit = 'nstore-pbx@' + name
    path = Path('/etc/nstore-pbx/' + name + '.json')
    lock = open('/etc/nstore-pbx/admin.lock', 'a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    old = json.loads(path.read_text())
    if request['action'] == 'test':
        if not authorized(old):
            return 'Линия отключена или ключ не принят.'
        running = subprocess.call(['systemctl','is-active','--quiet',unit]) == 0
        return 'CRM приняла подпись. ' + ('Коннектор работает. Проверьте обратную связь в CRM.' if running else 'Коннектор остановлен.')
    url, secret = request['url'], request['secret']
    if request['action'] != 'save' or not re.fullmatch(
            r'https://crm\.glasscenter\.kg/api/telephony/webhook/[a-f0-9-]{36}', url
    ) or not re.fullmatch('[a-f0-9]{64}', secret):
        return 'Проверьте адрес webhook и ключ.'
    new = dict(old, id=str(uuid.UUID(url.split('/')[-1])), url=url, secret=secret)
    if not authorized(new):
        return 'CRM отклонила подключение. Проверьте ключ.'
    if new['id'] != old['id']:
        if authorized(old):
            return 'Сначала отключите прежнюю линию в CRM.'
        new['queue_id'] = new['id']
    if new != old:
        def save(data):
            tmp = path.with_suffix('.pending')
            tmp.write_text(json.dumps(data))
            os.replace(tmp, path)
        save(new)
        try:
            subprocess.run(['systemctl','restart',unit], check=True)
        except subprocess.CalledProcessError:
            save(old)
            subprocess.run(['systemctl','restart',unit], check=True)
            raise
    return 'Ключ подтверждён. В CRM нажмите «Проверить связь».'


if __name__ == '__main__':
    try:
        print(main())
    except Exception:
        print('Не удалось проверить соединение. Повторите попытку.')
