import {
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  HttpException,
} from "@nestjs/common";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import { z } from "zod";
import type { Response } from "express";
import type { Calls, Actor } from "./state";
import { key } from "./files";
const input = z.object({
  upload: z.string().uuid(),
  index: z.number().int().min(0).max(18000),
  chunk: z.string().max(700000).optional(),
  both: z.boolean().optional(),
  format: z.enum(["webm", "mp4"]).default("webm"),
});
type Format = "webm" | "mp4";
const part = (index: number, format: Format) => format + "-" + String(index).padStart(5, "0");
function container(bytes: Buffer, format: Format) {
  return format === "webm"
    ? bytes.length >= 4 && bytes.readUInt32BE() === 0x1a45dfa3
    : bytes.length >= 8 && bytes.subarray(4, 8).toString("ascii") === "ftyp";
}
function recordingFormat(rows: { kind: string }[]): Format | undefined {
  const format = rows[0]?.kind.startsWith("mp4-") ? "mp4" : "webm";
  return rows.length && rows.every((v, i) => v.kind === part(i, format)) ? format : undefined;
}
const digest = (b: Buffer) => createHash("sha256").update(b).digest("hex");
export async function saveVideo(
  s: Calls,
  u: Actor,
  callId: string,
  body: unknown,
) {
  const data = input.safeParse(body);
  if (!data.success) throw new BadRequestException();
  const { upload, index, chunk, both, format } = data.data,
    tenantId = u.tenantId,
    cacheKey = "wa:upload:" + callId;
  if ((await s.cache.get(cacheKey)) !== upload) throw new ForbiddenException();
  const call = await s.db.waCall.findFirst({
    where: { tenantId, id: callId, operator: u.userId, video: true },
  });
  if (!call || (call.endedAt && Date.now() - call.endedAt.getTime() > 60000))
    throw new ForbiddenException();
  const expires = new Date(call.createdAt.getTime() + s.retention * 86400000);
  const where = { tenantId, callId };
  if (chunk) {
    const bytes = Buffer.from(chunk, "base64");
    if (
      !bytes.length ||
      bytes.length > 524288 ||
      (!index && !container(bytes, format))
    )
      throw new BadRequestException();
    const kind = part(index, format),
      iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", key(), iv);
    c.setAAD(Buffer.from(JSON.stringify([tenantId, callId, kind])));
    const encrypted = Buffer.concat([
      iv,
      c.update(bytes),
      c.final(),
      c.getAuthTag(),
    ]);
    const stored = await s.db.waFile.upsert({
      where: { tenantId_callId_kind: { ...where, kind } },
      create: {
        ...where,
        kind,
        digest: digest(bytes),
        data: new Uint8Array(encrypted),
        expires,
        status: "chunk",
        attempts: bytes.length,
      },
      update: {},
      select: { digest: true },
    });
    if (stored.digest !== digest(bytes)) throw new BadRequestException();
    await s.cache.set(cacheKey, upload, 60);
    return { index };
  }
  const chunks = await s.db.waFile.findMany({
    where: { ...where, status: "chunk" },
    orderBy: { kind: "asc" },
    select: { kind: true },
  });
  // Keep the completeness guarantee; diagnose rejected final manifests without
  // ever logging the recording, upload token, account or call identifiers.
  const reason = !both ? "missing-camera-frames"
    : !call.answeredAt ? "not-answered"
    : !index || chunks.length !== index ? "chunk-count"
    : recordingFormat(chunks) !== format ? "chunk-sequence-or-format" : null;
  if (reason) {
    console.warn("Astra video archive finalization rejected", { reason });
    throw new BadRequestException("Video archive finalization: " + reason);
  }
  await s.db.waFile.upsert({
    where: { tenantId_callId_kind: { ...where, kind: "video" } },
    create: {
      ...where,
      kind: "video",
      status: "ready",
      expires,
      attempts: index,
    },
    update: { status: "ready", attempts: index },
  });
  await s.cache.delete(cacheKey);
  return { ready: true };
}
export async function streamVideo(
  s: Calls,
  u: Actor,
  callId: string,
  range: string | undefined,
  download: boolean,
  res: Response,
) {
  const tenantId = u.tenantId,
    where = { tenantId, callId, expires: { gt: new Date() } };
  if (download && u.role !== "ADMIN") throw new ForbiddenException();
  const file = await s.db.waFile.findFirst({
    where: {
      ...where,
      kind: "video",
      status: "ready",
      call: { tenantId, ...(u.role === "ADMIN" ? {} : { operator: u.userId }) },
    },
    select: { attempts: true },
  });
  if (!file) throw new NotFoundException();
  const rows = await s.db.waFile.findMany({
    where: { ...where, status: "chunk" },
    select: { kind: true, attempts: true },
    orderBy: { kind: "asc" },
  });
  const format = recordingFormat(rows);
  if (!format || rows.length !== file.attempts) throw new NotFoundException();
  const size = rows.reduce((n, r) => n + r.attempts, 0);
  let start = 0,
    end = size - 1,
    offset = 0;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || (!m[1] && !m[2])) throw new HttpException("Range", 416);
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
    if (start > end) throw new HttpException("Range", 416);
    res.status(206).set("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  await s.db.waAudit.create({
    data: {
      tenantId,
      userId: u.userId,
      kind: "video",
      callId,
      action: download ? "download" : "play",
    },
  });
  res
    .set("Accept-Ranges", "bytes")
    .type("video/" + format)
    .set("Content-Length", String(end - start + 1));
  if (download) res.attachment("call." + format);
  for (const { kind, attempts } of rows) {
    if (res.destroyed || offset > end) break;
    if (offset + attempts > start) {
      const item = await s.db.waFile.findFirstOrThrow({
        where: { ...where, kind },
      });
      const b = Buffer.from(item.data!),
        d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
      d.setAAD(Buffer.from(JSON.stringify([tenantId, callId, kind])));
      d.setAuthTag(b.subarray(-16));
      const audioVideo = Buffer.concat([
        d.update(b.subarray(12, -16)),
        d.final(),
      ]);
      if (digest(audioVideo) !== item.digest) throw new NotFoundException();
      if (
        !res.write(
          audioVideo.subarray(Math.max(0, start - offset), end - offset + 1),
        )
      )
        await new Promise<void>((done) => {
          const finish = () => {
            res.off("drain", finish);
            res.off("close", finish);
            done();
          };
          res.once("drain", finish);
          res.once("close", finish);
        });
    }
    offset += attempts;
  }
  res.end();
}
