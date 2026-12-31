import type { PrismaClient } from '../../../generated/prisma-client/client'
import type { RedisService } from 'src/common/services/redis.service'
import { probeKey } from '../telephony/health'

type Period = { start: number; end: number }
type Hours = Period & {
  zone: string
  days?: number[]
  exceptions?: Record<string, boolean | Period>
}

// WhatsApp has no PBX binding. Only apply a common schedule across enabled lines.
async function sharedHours(db: PrismaClient, cache: RedisService, tenantId: string) {
  const lines = await db.telephonyConnection.findMany({
    where: { tenantId, enabled: true },
    select: { id: true },
  })
  const schedules = await Promise.all(lines.map(({ id }) => cache.get(probeKey(tenantId, id) + ':hours')))
  const first: Hours | null = schedules[0] ?? null
  return schedules.every((h) => JSON.stringify(h) === JSON.stringify(first)) ? first : null
}

type Entry = {
  id: string
  category: string
  outside: boolean | null
  callback: { id: string; started: string } | null
}

export async function journalPage(
  db: PrismaClient,
  cache: RedisService,
  tenantId: string,
  userId: string,
  full: boolean,
  {
    from,
    to,
    q,
    kind,
    employee,
    callId,
    page,
    filter,
  }: {
    from?: Date
    to?: Date
    q?: string
    kind?: string
    employee?: string
    callId?: string
    page: number
    filter: string
  },
) {
  const hours = await sharedHours(db, cache, tenantId)
  const needle = (q ?? '').replace(/[+() -]/g, '').toLowerCase()
  // Find the next answered outbound call before restricting dates, search or page.
  const [result] = await db.$queryRaw<
    {
      entries: Entry[]
      counts: Record<string, number>
      total: number
    }[]
  >`
    WITH visible AS (
      SELECT id, phone, direction, status, "createdAt", "answeredAt", "endedAt",
        operator, "contactId", video, line
      FROM "WaCall"
      WHERE "tenantId"=${tenantId} AND (${full} OR operator=${userId})
        AND "createdAt">=coalesce(${from ?? null}::timestamp, '-infinity'::timestamp)
    ), timeline AS (
      SELECT id, phone, "endedAt" AS at, false AS outgoing FROM visible
        WHERE direction='inbound' AND "answeredAt" IS NULL AND "endedAt" IS NOT NULL AND status<>'ended'
      UNION ALL
      SELECT id, phone, "createdAt", true FROM visible
        WHERE direction='outbound' AND "answeredAt" IS NOT NULL
    ), callbacks AS (
      SELECT id, min(at) FILTER (WHERE outgoing) OVER (
        PARTITION BY phone ORDER BY at RANGE BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING
      ) AS next_at FROM timeline WHERE at IS NOT NULL
    ), matched AS (
      SELECT a.*, b.next_at, ${JSON.stringify(hours)}::jsonb AS h,
        (a."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${hours?.zone ?? 'UTC'} AS local_time
      FROM visible a
      LEFT JOIN callbacks b ON a.id=b.id
      LEFT JOIN "Contact" c ON c.id=a."contactId" AND c."tenantId"=${tenantId} AND c."deletedAt" IS NULL
      LEFT JOIN "User" u ON u.id=a.operator AND u."tenantId"=${tenantId}
      WHERE a."createdAt"<coalesce(${to ?? null}::timestamp,'infinity'::timestamp)
        AND (${callId ?? null}::text IS NULL OR a.id=${callId ?? null})
        AND (${kind ?? null}::text IS NULL OR a.video=${kind === 'video'})
        AND strpos(lower(coalesce(u.name,'')),lower(${employee ?? ''}))>0
        AND strpos(lower(regexp_replace(concat_ws('|',a.phone,c.name,u.name,a.line),'[+() -]','','g')),${needle})>0
    ), marked AS (
      SELECT *, CASE WHEN h='null'::jsonb THEN NULL
        WHEN exception='false'::jsonb THEN true
        WHEN exception IS NULL AND h ? 'days' AND NOT (h->'days' @> to_jsonb(extract(isodow FROM local_time)::int)) THEN true
        ELSE extract(hour FROM local_time)<coalesce(exception->>'start',h->>'start')::int
          OR extract(hour FROM local_time)>=coalesce(exception->>'end',h->>'end')::int END AS outside
      FROM matched CROSS JOIN LATERAL (
        SELECT h->'exceptions'->to_char(local_time,'YYYY-MM-DD') AS exception
      ) ex
    ), classified AS (
      SELECT *, CASE WHEN direction='outbound' THEN 'outbound'
        WHEN "answeredAt" IS NOT NULL OR "endedAt" IS NULL OR status='ended' THEN 'inbound'
        WHEN next_at IS NOT NULL THEN 'returned'
        WHEN outside THEN 'outside' ELSE 'missed' END AS category,
        ("answeredAt" IS NOT NULL AND "endedAt" IS NOT NULL) AS answered
      FROM marked
    ), filtered AS (
      SELECT * FROM classified WHERE ${filter}='all' OR category=${filter}
        OR (${filter}='answered' AND answered)
    ), page AS (
      SELECT * FROM filtered ORDER BY "createdAt" DESC,id DESC LIMIT 25 OFFSET ${(page - 1) * 25}
    )
    SELECT (SELECT count(*)::int FROM filtered) AS total,
      jsonb_build_object('all',count(*),'answered',count(*) FILTER(WHERE answered),
        'inbound',count(*) FILTER(WHERE category='inbound'),'outbound',count(*) FILTER(WHERE category='outbound'),
        'missed',count(*) FILTER(WHERE category='missed'),'returned',count(*) FILTER(WHERE category='returned'),
        'outside',count(*) FILTER(WHERE category='outside')) AS counts,
      (SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'category',p.category,'outside',p.outside,
        'callback', CASE WHEN p.category='returned' THEN (
          SELECT jsonb_build_object('id',o.id,'started',o."createdAt" AT TIME ZONE 'UTC')
          FROM visible o WHERE o.phone=p.phone AND o.direction='outbound' AND o."answeredAt" IS NOT NULL
            AND o."createdAt"=p.next_at ORDER BY o.id LIMIT 1
        ) END)), '[]'::jsonb) FROM page p) AS entries
    FROM classified`
  return result
}
