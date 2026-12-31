"""Backfill external calls once per connection, then reconcile recent CDRs."""
import json
import re
import subprocess
import os
import time
import uuid
from pathlib import Path
from bridge import post, PHONE, EXT

SQL = r"""
SELECT c.linkedid,unix_timestamp(c.calldate),duration,billsec,src,dst,
substring_index(substring(channel,7),'-',1),
substring_index(substring(dstchannel,7),'-',1),disposition,lastapp,
coalesce(b.ans,0),coalesce(b.ext,'')
FROM asteriskcdrdb.cdr c LEFT JOIN (
 SELECT linkedid,min(unix_timestamp(eventtime)) ans,
 substring_index(group_concat(substring_index(substring(channame,7),'-',1) order by eventtime,id),',',1) ext
 FROM asteriskcdrdb.cel WHERE eventtype='BRIDGE_ENTER' AND channame regexp '^PJSIP/[0-9]{2,6}-'
 AND eventtime>=from_unixtime({since}) GROUP BY linkedid
) b USING(linkedid)
WHERE calldate>=from_unixtime({since}) AND channel LIKE 'PJSIP/%' AND uniqueid=linkedid
ORDER BY c.linkedid,calldate,sequence
"""


def read_calls(since, now):
    calls = {}
    rows = subprocess.check_output(['mysql','-NB','-e',SQL.replace("{since}",str(since))],text=True)
    for row in rows.splitlines():
        key, ts, duration, bill, src, dst, origin, target, status, app, ans, ext = row.split('\t')
        if not re.fullmatch(r'[0-9]{10}\.[0-9]{1,16}',key):
            continue
        outbound = bool(EXT.fullmatch(origin))
        phone = dst if outbound else src
        if not PHONE.fullmatch(phone):
            continue
        start = int(float(ts))
        end = start + int(duration)
        answered = int(float(ans)) or None
        if outbound:
            ext = origin
            answered = end-int(bill) if status=='ANSWERED' and app=='Dial' else None
        elif not answered and app=='Dial' and status=='ANSWERED' and EXT.fullmatch(target):
            answered, ext = end-int(bill), target
        c = calls.setdefault(key,dict(callId=key,phone=phone,direction='outbound' if outbound else 'inbound',
                                      started=start,ended=end,answered=None,extension=None))
        c['ended'] = max(c['ended'], end, answered or 0)
        if answered and answered>=c['started'] and not c['answered']:
            c.update(answered=answered,extension=ext or None)
        if outbound:
            c['extension']=origin
    return [c for c in calls.values() if c['ended']<=now-90]


def main():
    config=json.loads(Path(os.environ['CREDENTIALS_DIRECTORY'],'config').read_text())
    key=str(uuid.UUID(config['id']))
    if config['url']!='https://crm.glasscenter.kg/api/telephony/webhook/'+key:
        raise ValueError('Invalid destination')
    cursor=Path(os.environ['STATE_DIRECTORY'],key)
    now=int(time.time())
    since=max(0,int(cursor.read_text())-86400) if cursor.exists() else 0
    calls=read_calls(since,now)
    inserted=0
    for i in range(0,len(calls),100):
        batch=calls[i:i+100]
        result=post(config,json.dumps(batch),'/history')
        if result['received']!=len(batch):
            raise ValueError('Incomplete import')
        inserted+=result['inserted']
    cursor.write_text(str(now))
    print('external calls:',len(calls),'new events:',inserted)


if __name__=='__main__':
    main()
