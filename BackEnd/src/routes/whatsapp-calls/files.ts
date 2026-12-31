import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import {
  ForbiddenException,
  NotFoundException,
  HttpException,
} from "@nestjs/common";
import type { Calls, Actor } from "./state";
const digest = (b: Buffer) => createHash("sha256").update(b).digest("hex");
export function key() {
  const k = Buffer.from(process.env.WA_ARCHIVE_KEY ?? "", "base64");
  if (k.length !== 32) throw new ForbiddenException();
  return k;
}
// Only the latest completed archive result of each enabled recording type
// controls the line warning. Older failed files remain visible in call history.
export async function hasRecordingFailure(
  db: Pick<Calls["db"], "waFile">,
  tenantId: string,
  generation: string,
  video: boolean,
) {
  const now = new Date();
  const latest = await Promise.all((video ? ["audio", "video"] : ["audio"]).map(kind =>
    db.waFile.findFirst({
      where: {
        tenantId, kind, expires: { gt: now },
        status: { in: ["ready", "failed"] },
        call: { generation, endedAt: { not: null } },
      },
      orderBy: [{ call: { endedAt: "desc" } }, { callId: "desc" }],
      select: { status: true },
    })
  ));
  return latest.some(file => file?.status === "failed");
}
export async function archive(s: Calls) {
  const now = new Date();
  await s.db.waFile.deleteMany({ where: { expires: { lte: now } } });
  await s.db.waFile.updateMany({
    where: { kind: "video", status: "processing", retryAt: { lte: now } },
    data: { status: "failed" },
  });
  const where = { status: "pending", retryAt: { lte: now } };
  const f = await s.db.waFile.findFirst({
    where,
    orderBy: { retryAt: "asc" },
    include: { call: true },
  });
  if (!f) return;
  const { tenantId, callId, kind, attempts, call } = f;
  const identity = { tenantId, callId, kind };
  if (
    !(
      await s.db.waFile.updateMany({
        where: { ...identity, ...where, attempts },
        data: {
          attempts: { increment: 1 },
          retryAt: new Date(Date.now() + 60000 * 2 ** attempts),
        },
      })
    ).count
  )
    return;
  try {
    if (
      kind !== "audio" ||
      !call.providerId ||
      !call.answeredAt ||
      !call.operator
    )
      throw new Error();
    const history = await s.api.history(call.sid);
    if (!history.some((x) => x.callId === call.providerId && x.endedAt))
      throw new Error();
    const bytes = await s.api.audio(call.providerId);
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key(), iv);
    cipher.setAAD(Buffer.from(JSON.stringify(identity)));
    const payload = Buffer.concat([
      iv,
      cipher.update(bytes),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    await s.db.waFile.updateMany({
      where: { ...identity, attempts: attempts + 1 },
      data: {
        status: "ready",
        data: new Uint8Array(payload),
        digest: digest(bytes),
      },
    });
  } catch {
    if (attempts >= 4)
      await s.db.waFile.updateMany({
        where: { ...identity, status: "pending" },
        data: { status: "failed" },
      });
  }
}
export async function playback(
  s: Calls,
  u: Actor,
  callId: string,
  kind: string,
  range?: string,
  download = false,
) {
  if (download && u.role !== "ADMIN") throw new ForbiddenException();
  const tenantId = u.tenantId,
    identity = { tenantId, callId, kind };
  const f = await s.db.waFile.findFirst({
    where: {
      ...identity,
      status: "ready",
      expires: { gt: new Date() },
      call: { tenantId, ...(u.role === "ADMIN" ? {} : { operator: u.userId }) },
    },
  });
  if (!f?.data) throw new NotFoundException();
  const b = Buffer.from(f.data),
    dec = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  dec.setAAD(Buffer.from(JSON.stringify(identity)));
  dec.setAuthTag(b.subarray(-16));
  const raw = Buffer.concat([dec.update(b.subarray(12, -16)), dec.final()]);
  if (digest(raw) !== f.digest) throw new NotFoundException();
  const size = raw.length;
  let start = 0,
    end = size - 1;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || (!m[1] && !m[2])) throw new HttpException("Range", 416);
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
    if (start > end) throw new HttpException("Range", 416);
  }
  await s.db.waAudit.create({
    data: {
      ...identity,
      userId: u.userId,
      action: download ? "download" : "play",
    },
  });
  return { bytes: raw.subarray(start, end + 1), start, end, size };
}
