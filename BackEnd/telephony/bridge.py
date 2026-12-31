"""One instance per PBX connection. Only the loopback AMI socket is used."""
import base64
import glob
import subprocess
import datetime
import hashlib
import hmac
import json
import os
import re
import socket
import sqlite3
import threading
import time
import urllib.request
import uuid

AMI_READY = threading.Event()
DB = os.getenv('STATE_DIRECTORY', '.') + '/bridge.sqlite'
EXT = re.compile(r'[0-9]{2,6}')
PHONE = re.compile(r'\+?[0-9]{7,15}')


def classify(frame):
    src = frame.get('CallerIDNum', '')
    dst = frame.get('DestCallerIDNum', '')
    dial = frame.get('DialString', '').split('@')[0].split('/')[-1]
    if PHONE.fullmatch(src):
        for ext in (dial, dst):
            if EXT.fullmatch(ext):
                return 'inbound', src, ext
    if EXT.fullmatch(src):
        for number in (dial, dst, frame.get('Exten', '')):
            if PHONE.fullmatch(number):
                return 'outbound', number, src


def record(db, frame):
    call = frame.get('Linkedid')
    uid = frame.get('Uniqueid')
    kind = frame.get('Event')
    if not call or not uid or kind not in ('DialBegin', 'DialEnd', 'Hangup'):
        return
    existing = db.execute('SELECT direction,phone,extension,phase FROM calls WHERE id=?', (call,)).fetchone()
    if kind == 'DialBegin':
        target = classify(frame)
        if existing or not target:
            return
        direction, phone, extension = target
        phase = 'ringing'
    else:
        if not existing or existing[3] == 'ended':
            return
        direction, phone, extension, previous = existing
        if kind == 'Hangup' and uid == call:
            phase = 'ended'
        elif kind == 'DialEnd' and frame.get('DialStatus') == 'ANSWER' and previous == 'ringing':
            phase = 'answered'
            target = classify(frame)
            if target and target[:2] == (direction, phone):
                extension = target[2]
        else:
            return
    event = dict(callId=call, eventId=call + ':' + phase, direction=direction, phase=phase,
                 phone=phone, extension=extension,
                 at=datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00', 'Z'))
    with db:
        db.execute('''INSERT INTO calls(id,direction,phone,extension,phase) VALUES(?,?,?,?,?)
                      ON CONFLICT(id) DO UPDATE SET phase=excluded.phase, extension=excluded.extension''',
                   (call, direction, phone, extension, phase))
        db.execute('INSERT OR IGNORE INTO queue(id,payload) VALUES(?,?)', (event['eventId'], json.dumps(event)))


def post(config, payload, suffix=''):
    timestamp = str(int(time.time()))
    message = '.'.join([config['id'], timestamp, payload]).encode()
    signature = hmac.new(config['secret'].encode(), message, hashlib.sha256).hexdigest()
    request = urllib.request.Request(config['url'] + suffix, json.dumps({'payload': payload}).encode(),
        {'Content-Type': 'application/json', 'X-PBX-Time': timestamp, 'X-PBX-Signature': signature})
    with urllib.request.urlopen(request, timeout=6) as response:
        result = json.load(response)
    return result


def deliver(config, payload):
    result = post(config, payload)
    if result['eventId'] != json.loads(payload)['eventId']:
        raise ValueError('Wrong acknowledgement')
    return result.get('contact')


def sender(config):
    db = sqlite3.connect(DB)
    while True:
        row = db.execute('SELECT id,payload,attempts FROM queue WHERE retry<=unixepoch() ORDER BY rowid LIMIT 1').fetchone()
        if not row:
            time.sleep(.3)
            continue
        key, payload, attempts = row
        try:
            contact = deliver(config, payload)
        except (OSError, ValueError, KeyError, TypeError) as exc:
            print('Delivery deferred:', type(exc).__name__, getattr(exc, 'code', ''), flush=True)
            with db:
                db.execute('UPDATE queue SET retry=unixepoch()+?, attempts=attempts+1 WHERE id=?',
                           (min(300, 2 ** min(attempts, 9)), key))
            continue
        with db:
            db.execute('UPDATE calls SET contact=? WHERE id=?', (json.dumps(contact), json.loads(payload)['callId']))
            db.execute('DELETE FROM queue WHERE id=?', (key,))
            db.execute('DELETE FROM calls WHERE created<unixepoch()-604800 AND phase="ended"')


def dial_action(command, extensions):
    extension = command['extension']
    phone = command['phone']
    if extension not in extensions or not EXT.fullmatch(extension):
        raise ValueError('Invalid extension')
    if not re.fullmatch(r'(?:996|0)?[0-9]{9}', phone):
        raise ValueError('Invalid local destination')
    number = phone[-9:]
    return (f'Action: Originate\r\nChannel: PJSIP/{extension}\r\n'
            f'Context: from-internal\r\nExten: 0{number}\r\nPriority: 1\r\n'
            f'CallerID: {extension}\r\nTimeout: 25000\r\nAsync: true\r\n\r\n').encode()


def originate(config, command):
    action = dial_action(command, config['extensions'])
    with socket.create_connection(('127.0.0.1', 5038), timeout=5) as sock:
        with sock.makefile('rb') as stream:
            def accepted():
                for line in stream:
                    if line.startswith(b'Response:'):
                        return line.strip() == b'Response: Success'
                return False
            sock.sendall(('Action: Login\r\nUsername: ' + config['ami_user'] + '\r\nSecret: ' +
                          config['ami_secret'] + '\r\nEvents: off\r\n\r\n').encode())
            if not accepted():
                return False
            sock.sendall(action)
            return accepted()


def recording_bytes(call):
    if not re.fullmatch(r'[0-9]{10}\.[0-9]{1,16}', call):
        raise ValueError('Bad call id')
    day = datetime.datetime.fromtimestamp(int(call.split('.')[0])).strftime('%Y/%m/%d')
    root = '/var/spool/asterisk/monitor/'
    matches = glob.glob(root + day + '/*-' + call + '.wav')
    if len(matches) != 1 or os.path.realpath(matches[0]) != matches[0]:
        raise ValueError('Missing recording')
    if os.stat(matches[0]).st_size > 96 * 1024 * 1024:
        raise ValueError('Recording too large')
    data = subprocess.check_output(['/usr/bin/lame', '--silent', '-m', 'm', '-b', '16', matches[0], '-'],
                                   timeout=14, stderr=subprocess.DEVNULL)
    if not data or len(data) > 12 * 1024 * 1024:
        raise ValueError('Invalid recording')
    return data


def send_recording(config, request):
    part = 0
    try:
        audio = recording_bytes(request['callId'])
        size = 384 * 1024
        for part, start in enumerate(range(0, len(audio), size)):
            payload = dict(token=request['token'], part=part, last=start + size >= len(audio),
                           audio=base64.b64encode(audio[start:start + size]).decode())
            post(config, json.dumps(payload), '/recording')
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        try:
            post(config, json.dumps(dict(token=request['token'], part=part, last=True, audio='')), '/recording')
        except (OSError, ValueError, KeyError):
            print('Recording unavailable', flush=True)


def commands(config):
    db = sqlite3.connect(DB)
    ack = None
    next_sync = 0
    while True:
        try:
            nonce = str(uuid.uuid4())
            data = {'nonce': nonce}
            if time.monotonic() >= next_sync:
                next_sync = time.monotonic() + 60
                data['extensions'] = config['extensions']
                data['hours'] = config.get('hours')
            if ack:
                data['ack'] = ack
            response = post(config, json.dumps(data), '/commands')
            if response['nonce'] != nonce:
                raise ValueError('Wrong nonce')
            ack = None
            if response.get('recording') and config.get('recordings') is True:
                threading.Thread(target=send_recording, args=(config, response['recording']), daemon=True).start()
            challenge = response.get('challenge')
            if challenge and AMI_READY.is_set():
                post(config, json.dumps({'challenge': challenge, 'ami': True}), '/probe')
            command = response.get('command')
            if command:
                key = command['id']
                # Persist before originate. An ambiguous failure must never redial.
                with db:
                    fresh = db.execute("INSERT OR IGNORE INTO dial VALUES(?, 'failed')", (key,)).rowcount
                if fresh and originate(config, command):
                    with db:
                        db.execute("UPDATE dial SET status='submitted' WHERE id=?", (key,))
                status = db.execute('SELECT status FROM dial WHERE id=?', (key,)).fetchone()[0]
                ack = {'id': key, 'status': status}
        except (OSError, ValueError, KeyError, TypeError) as exc:
            print('Command poll:', type(exc).__name__, getattr(exc, 'code', ''), flush=True)
        time.sleep(2)


def listen(config, db):
    with socket.create_connection(('127.0.0.1', 5038), timeout=10) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
        sock.settimeout(None)
        sock.sendall(('Action: Login\r\nUsername: ' + config['ami_user'] + '\r\nSecret: ' +
                      config['ami_secret'] + '\r\nEvents: call\r\n\r\n').encode())
        frame = {}
        with sock.makefile(encoding='utf8', errors='replace') as stream:
            for line in stream:
                if line.strip():
                    name, _, value = line.rstrip().partition(': ')
                    frame[name] = value
                else:
                    if frame.get('Response') == 'Error':
                        raise RuntimeError('AMI login failed')
                    if frame.get('Response') == 'Success':
                        AMI_READY.set()
                    record(db, frame)
                    frame = {}


def initialize(db):
    db.executescript('''
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS dial(id TEXT PRIMARY KEY,status TEXT);
        CREATE TABLE IF NOT EXISTS calls(id TEXT PRIMARY KEY,direction TEXT,phone TEXT,extension TEXT,
          phase TEXT,contact TEXT,created INTEGER DEFAULT (unixepoch()));
        CREATE TABLE IF NOT EXISTS queue(id TEXT PRIMARY KEY,payload TEXT,attempts INTEGER DEFAULT 0,
          retry INTEGER DEFAULT 0);
    ''')


if __name__ == '__main__':
    os.umask(0o077)
    with open(os.environ['PBX_CONFIG']) as source:
        settings = json.load(source)
    if not settings['url'].startswith('https://') or not settings['url'].endswith('/' + settings['id']):
        raise ValueError('Invalid webhook URL')
    if 'queue_id' in settings:
        DB = os.path.join(os.environ['STATE_DIRECTORY'], str(uuid.UUID(settings['queue_id'])) + '.sqlite')
    database = sqlite3.connect(DB)
    initialize(database)
    worker = threading.Thread(target=sender, args=(settings,), daemon=True)
    worker.start()
    threading.Thread(target=commands, args=(settings,), daemon=True).start()
    while worker.is_alive():
        try:
            listen(settings, database)
        except OSError:
            pass
        finally:
            AMI_READY.clear()
        time.sleep(5)
    raise RuntimeError('Sender exited')
