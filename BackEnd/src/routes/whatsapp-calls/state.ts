import { saveChatPhoto } from '../inbox/avatars'
import { rememberSender } from "../inbox/channel";
import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type {
  PrismaClient,
  WaLine,
  WaCall,
} from "../../../generated/prisma-client/client";
import type { RedisService } from "src/common/services/redis.service";
import { Astra, phone, Signal, videoState, VideoAction, VideoState } from "./astra";
import { link } from "./link";
const ringDurationMs = 35000;
const videoStateKey = (row: Pick<WaCall, "tenantId" | "generation" | "id">) =>
  "wa:video-state:" + row.tenantId + ":" + row.generation + ":" + row.id;
const pendingVideoStateKey = (row: Pick<WaCall, "tenantId" | "generation" | "sid">, providerId: string) =>
  "wa:video-pending:" + row.tenantId + ":" + row.generation + ":" + row.sid + ":" + providerId;
export type Actor = { tenantId: string; userId: string; role: string };
export class Calls {
  constructor(
    readonly db: PrismaClient,
    readonly api: Astra,
    readonly cache: RedisService,
    readonly retention: number,
    readonly videoEnabled = true,
    private readonly notify?: (tenantId: string, id: string, until: number, stop: boolean) => void,
  ) {}
  async access(u: Actor) {
    const user = await this.db.user.findFirst({
      where: {
        tenantId: u.tenantId,
        id: u.userId,
        deletedAt: null,
        identity: { disabledAt: null },
        role: { tenantId: u.tenantId, name: u.role },
      },
    });
    if (
      !u.userId ||
      !u.tenantId ||
      !user ||
      !["ADMIN", "MANAGER", "SALES_REP"].includes(u.role)
    )
      throw new ForbiddenException();
  }
  async canReadAll(u: Actor) {
    if (u.role === "ADMIN") return true;
    const rows = await this.db.$queryRaw<
      unknown[]
    >`SELECT 1 FROM "User" u JOIN "Role" r ON r.id=u."roleId" AND r."tenantId"=u."tenantId" JOIN "RolePermission" rp ON rp."roleId"=r.id JOIN "Permission" p ON p.id=rp."permissionId" WHERE u.id=${u.userId} AND u."tenantId"=${u.tenantId} AND p.subject='Call' AND p.action='read' AND rp.conditions IS NULL`;
    return rows.length > 0;
  }
  async pair(tenantId: string, raw: string, method: "qr" | "phone" = "qr") {
    const digits = raw.trim().replace(/[ ()-]/g, "");
    if (!/^(?:0?[2579]\d{8}|996[2579]\d{8}|[+][1-9]\d{7,14})$/.test(digits))
      throw new BadRequestException();
    const expected = phone(digits);
    if (!expected || (expected.startsWith("+996") && expected.length !== 13))
      throw new BadRequestException();
    if (method === "phone" && expected.length < 11) throw new BadRequestException();
    const generation = randomUUID();
    const lock = "wa:pair:" + tenantId;
    if (!(await this.cache.acquireLock(lock, generation, 45)))
      throw new ConflictException();
    try {
      const existing = await this.db.waLine.findUnique({ where: { tenantId } });
      if (method === "phone")
        await this.cache.set("wa:code:" + generation, { pending: true }, 200);
      let sid: string;
      if (existing) {
        if (existing.phone || existing.state !== "expired" ||
            !(await this.api.canRetry(existing.sid))) throw new ConflictException();
        await this.cache.set("wa:expected:" + generation, expected, 600);
        const claimed = await this.db.waLine.updateMany({
          where: { tenantId, generation: existing.generation, state: "expired", phone: null },
          data: { state: "pairing", generation, createdAt: new Date() },
        });
        if (!claimed.count) throw new ConflictException();
        sid = existing.sid;
      } else {
        await this.cache.set("wa:expected:" + generation, expected, 600);
        sid = await this.api.create("Deer-" + generation);
        await this.db.waLine.create({
          data: { tenantId, generation, sid, state: "pairing" },
        });
      }
      if (method === "qr") return await this.api.pair(sid);
      try {
        const code = await this.api.pairCode(sid, expected);
        await this.cache.set("wa:code:" + generation, { code, until: Date.now() + 60000 }, 200);
      } catch (error) {
        await this.cache.set("wa:code:" + generation, { failed: true }, 200);
        throw error;
      }
    } finally {
      await this.cache.releaseLock(lock, generation);
    }
  }
  async disconnect(tenantId: string, attempt?: string) {
    const line = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "WaLine" WHERE "tenantId"=${tenantId} FOR UPDATE`;
      if (attempt && !await tx.waLine.findFirst({
        where: { tenantId, generation: attempt, state: "pairing", phone: null },
      })) throw new ConflictException();
      if (await tx.waCall.count({ where: { tenantId, endedAt: null } }))
        throw new ConflictException();
      return tx.waLine.update({
        where: { tenantId },
        data: { state: "closing" },
      });
    });
    await rememberSender(this.db, tenantId, "astra:" + line.generation, line.phone);
    await this.api.logout(line.sid);
    await this.db.waLine.deleteMany({
      where: { tenantId, generation: line.generation },
    });
    await this.cache.delete("wa:code:" + line.generation);
    await this.cache.delete("wa:qr:" + line.generation);
    await this.cache.delete("wa:expected:" + line.generation);
  }
  async refresh(line: WaLine, calls = true) {
    const { generation, sid, state } = line;
    if (state === "closing") return;
    const info = await this.api.line(sid);
    let next = "offline";
    if (info && !line.phone && (info.duplicate ||
        (await this.cache.get("wa:expected:" + generation)) !== info.number)) {
      next = "mismatch";
    } else if (info && !info.duplicate && (!line.phone || line.phone === info.number)) {
      if (!line.phone) {
        await this.db.waLine.update({
          where: { generation, state },
          data: { phone: info.number, state: "verifying" },
        });
        await this.cache.delete("wa:code:" + generation);
        await this.cache.delete("wa:qr:" + generation);
        await this.cache.delete("wa:expected:" + generation);
        return;
      }
      if (!calls || await this.api.recording(sid, !info.recording)) next = "ready";
    } else if (!info && !line.phone && ["pairing", "expired", "offline", "mismatch"].includes(state)) {
      const age = Date.now() - line.createdAt.getTime();
      if (state === "pairing" && age < 15000) return;
      if (await this.api.canRetry(sid)) next = "expired";
      else if (state === "pairing" && age < 180000) return;
      if (next === state) return;
    }
    await this.db.waLine.updateMany({
      where: { generation, state },
      data: { state: next },
    });
  }
  async ready(tenantId: string) {
    const line = await this.db.waLine.findUnique({ where: { tenantId } });
    if (!line?.phone || line.state !== "ready")
      throw new ServiceUnavailableException();
    const info = await this.api.line(line.sid);
    if (
      !info?.recording ||
      info.duplicate ||
      line.phone !== info.number ||
      !(await this.api.recording(line.sid))
    )
      throw new ServiceUnavailableException();
    return { ...line, phone: line.phone };
  }
  async start(
    { tenantId, userId }: Actor,
    raw: string,
    requestKey: string,
    video = false,
  ) {
    const number = phone(raw);
    if (!number || raw.includes("@") || !/^\+?[0-9 ()-]+$/.test(raw))
      throw new BadRequestException();
    if (video && !this.videoEnabled) throw new ForbiddenException();
    const prior = await this.db.waCall.findUnique({
      where: { tenantId_requestKey: { tenantId, requestKey } },
    });
    if (prior) {
      if (
        prior.initiator !== userId ||
        prior.phone !== number ||
        prior.video !== video ||
        !prior.providerId ||
        prior.endedAt
      )
        throw new ConflictException();
      return this.grant(prior);
    }
    const line = await this.ready(tenantId);
    const row = await this.db.$transaction(async (tx) => {
      const active = await tx.$queryRaw<
        unknown[]
      >`SELECT 1 FROM "WaLine" WHERE generation=${line.generation} AND state='ready' FOR UPDATE`;
      if (!active.length) throw new ConflictException();
      const c = await tx.waCall.create({
        data: {
          tenantId,
          generation: line.generation,
          sid: line.sid,
          line: line.phone,
          phone: number,
          requestKey,
          initiator: userId,
          operator: userId,
          direction: "outbound",
          video,
          status: "starting",
        },
      });
      await link(tx, c);
      return c;
    });
    // Persist the reservation before dialing. Never retry a POST on an ambiguous outcome.
    try {
      const providerId = await this.api.start(
        row.sid,
        number,
        row.ownerToken,
        video,
      );
      await this.db.waCall.updateMany({
        where: { id: row.id, providerId: null },
        data: { providerId },
      });
      return await this.grant({ ...row, providerId });
    } catch {
      await this.reconcile(line).catch(() => {});
      throw new ServiceUnavailableException();
    }
  }
  async accept({ tenantId, userId }: Actor, id: string) {
    const line = await this.ready(tenantId);
    const incoming = await this.db.waCall.findFirst({
      where: { id, tenantId, generation: line.generation, status: "ringing" },
    });
    if (!incoming || (incoming.video && !this.videoEnabled))
      throw new ForbiddenException();
    const claim = await this.db.waCall.updateMany({
      where: {
        tenantId,
        id,
        generation: line.generation,
        status: "ringing",
        operator: null,
        direction: "inbound",
        createdAt: { gt: new Date(Date.now() - ringDurationMs) },
        video: incoming.video,
        endedAt: null,
        NOT: { skipped: { has: userId } },
      },
      data: { operator: userId, status: "accepting" },
    });
    if (!claim.count) throw new ConflictException();
    this.notify?.(tenantId, id, Date.now() + 40_000, true);
    const row = await this.db.waCall.findUniqueOrThrow({
      where: { id, tenantId },
    });
    try {
      await this.api.act(row.sid, row.providerId!, row.ownerToken, "accept");
    } catch {
      await this.reconcile(line).catch(() => {});
      throw new ServiceUnavailableException();
    }
    return this.grant(row);
  }
  async grant(row: WaCall) {
    const ticket = randomUUID();
    const ok = await this.db.waCall.updateMany({
      where: {
        id: row.id,
        tenantId: row.tenantId,
        endedAt: null,
        operator: row.operator,
        providerId: row.providerId,
      },
      data: { ticket, ticketUntil: new Date(Date.now() + 20000) },
    });
    if (!ok.count) throw new ConflictException();
    return { id: row.id, ticket };
  }
  async signal(
    { tenantId, userId }: Actor,
    id: string,
    ticket: string,
    sdp: string,
  ) {
    const where = {
      id,
      tenantId,
      operator: userId,
      ticket,
      ticketUntil: { gt: new Date() },
      endedAt: null,
    };
    const row = await this.db.waCall.findFirst({ where });
    if (
      !row?.providerId ||
      !(await this.db.waCall.updateMany({ where, data: { ticket: null } }))
        .count
    )
      throw new ForbiddenException();
    const upload = row.video ? randomUUID() : undefined;
    if (upload) await this.cache.set("wa:upload:" + id, upload, 60);
    return {
      upload,
      answer: await this.api.offer(
        row.sid,
        row.providerId,
        row.ownerToken,
        sdp,
      ),
    };
  }
  // Resolve only the current line and the operator who owns this live video call.
  private async activeVideo({ tenantId, userId }: Actor, id: string) {
    if (!this.videoEnabled) throw new ForbiddenException();
    const row = await this.db.waCall.findFirst({
      where: { tenantId, id, operator: userId, video: true, endedAt: null },
    });
    if (!row?.providerId) throw new NotFoundException();
    const current = await this.db.waLine.findFirst({
      where: { tenantId, sid: row.sid, generation: row.generation, state: "ready" },
    });
    if (!current) throw new ConflictException();
    return { ...row, providerId: row.providerId };
  }
  private async readVideoState(row: Pick<WaCall, "tenantId" | "generation" | "id" | "sid" | "providerId">): Promise<VideoState | null> {
    const current = await this.cache.get(videoStateKey(row));
    // Astra can emit the initial state before its start POST returns a call ID.
    // Read that state only after the DB reservation is bound to this provider ID.
    const early = current == null && row.providerId
      ? await this.cache.get(pendingVideoStateKey(row, row.providerId)) : null;
    return videoState.safeParse(current ?? early).data ?? null;
  }
  private async rememberVideoState(key: string, state: VideoState, ttl: number) {
    const previous = videoState.safeParse(await this.cache.get(key)).data;
    await this.cache.set(key, state, ttl);
    if (!previous || previous.kind !== state.kind || previous.localVideo !== state.localVideo ||
        previous.peerVideo !== state.peerVideo || previous.upgradeIncoming !== state.upgradeIncoming ||
        previous.upgradeOutgoing !== state.upgradeOutgoing) {
      // Operational diagnosis without call identifiers, contact data, or SDP.
      console.info("Astra video-state", {
        kind: state.kind, localVideo: state.localVideo, peerVideo: state.peerVideo,
        upgradeIncoming: state.upgradeIncoming, upgradeOutgoing: state.upgradeOutgoing,
      });
    }
  }
  async videoStatus(u: Actor, id: string) {
    const row = await this.activeVideo(u, id);
    return { status: row.status, state: await this.readVideoState(row) };
  }
  async changeVideo(u: Actor, id: string, action: VideoAction) {
    const inspect = async () => {
      const row = await this.activeVideo(u, id);
      if (row.status !== "connected" || !row.answeredAt || row.ticket)
        throw new ConflictException("Video negotiation requires a connected call");
      const state = await this.readVideoState(row);
      if (!state) throw new ConflictException("Video state is not available");
      if (action === "request") {
        if (row.direction !== "outbound") throw new ConflictException();
        if (state.localVideo || state.upgradeOutgoing)
          return { row, state, done: true, pending: state.upgradeOutgoing };
        if (state.upgradeIncoming) throw new ConflictException("Incoming video upgrade is pending");
      } else if (!state.upgradeIncoming) {
        if (state.localVideo || state.peerVideo)
          return { row, state, done: true, pending: false };
        throw new ConflictException("No incoming video upgrade");
      }
      return { row, state, done: false, pending: false };
    };
    const initial = await inspect();
    if (initial.done) return { state: initial.state, pending: initial.pending };
    // One explicit negotiation per action per video call. The provider POST is
    // not idempotent; retain the claim on an ambiguous transport outcome.
    const key = videoStateKey(initial.row) + ":" + action;
    const token = randomUUID();
    if (!(await this.cache.acquireLock(key, token, 600)))
      return { state: initial.state, pending: true };
    let attempted = false;
    try {
      const current = await inspect();
      if (current.done) {
        await this.cache.releaseLock(key, token);
        return { state: current.state, pending: current.pending };
      }
      attempted = true;
      console.info("Astra video negotiation", { action, outcome: "attempt" });
      await this.api.videoAction(current.row.sid, current.row.providerId, current.row.ownerToken, action);
      console.info("Astra video negotiation", { action, outcome: "applied" });
      // Do not optimistically report active video. Only the gateway event is authoritative.
      const state = await this.readVideoState(current.row);
      return { state, pending: !state ||
        (action === "request" ? !state.localVideo || state.upgradeOutgoing : state.upgradeIncoming) };
    } catch (error) {
      if (attempted) console.info("Astra video negotiation", {
        action, outcome: error instanceof ConflictException ? "conflict" : "unconfirmed",
      });
      if (!attempted || error instanceof ConflictException)
        await this.cache.releaseLock(key, token).catch(() => {});
      throw error;
    }
  }
  async end({ tenantId, userId }: Actor, id: string) {
    const where = { tenantId, id, operator: userId };
    const row = await this.db.waCall.findFirst({ where });
    if (!row?.providerId) throw new NotFoundException();
    if (row.endedAt) return;
    try {
      await this.api.act(row.sid, row.providerId, row.ownerToken, "end");
    } catch (error) {
      // The peer may have hung up between the read and the gateway request.
      if (!(await this.db.waCall.count({ where: { ...where, endedAt: { not: null } } })))
        throw error;
    }
  }
  async presence({ tenantId, userId }: Actor) {
    await this.cache.set("wa:available:" + tenantId + ":" + userId, 1, 25);
  }
  async decline({ tenantId, userId }: Actor, id: string) {
    const changed = await this.db.waCall.updateMany({
      where: {
        tenantId,
        id,
        operator: null,
        status: "ringing",
        NOT: { skipped: { has: userId } },
      },
      data: { skipped: { push: userId } },
    });
    if (!changed.count) return;
    const row = await this.db.waCall.findFirst({
      where: { id, tenantId, endedAt: null, operator: null },
    });
    if (!row?.providerId) return;
    const members = await this.db.user.findMany({
      where: {
        tenantId,
        deletedAt: null,
        role: { tenantId, name: { in: ["ADMIN", "MANAGER", "SALES_REP"] } },
      },
      select: { id: true },
    });
    const busy = await this.db.waCall.findMany({
      where: { tenantId, operator: { not: null }, endedAt: null },
      select: { operator: true },
    });
    const available = await Promise.all(
      members
        .filter((u) => !busy.some((b) => b.operator === u.id))
        .map(async (m) =>
          (await this.cache.get("wa:available:" + tenantId + ":" + m.id))
            ? m.id
            : null,
        ),
    );
    const online = available.filter((id): id is string => !!id);
    if (!online.length || !online.every((id) => row.skipped.includes(id)))
      return;
    const claimed = await this.db.waCall.updateMany({
      where: { tenantId, id, operator: null, status: "ringing", endedAt: null },
      data: { status: "rejecting" },
    });
    if (claimed.count)
      await this.api.act(row.sid, row.providerId, row.ownerToken, "reject");
  }
  // A re-paired line has a new chat channel. Resolve the caller on the
  // receiving session without waiting for a chat or reading older channels.
  private async loadCallerPhoto(tenantId: string, id: string, sid: string, number: string, generation: string) {
    const url = await this.api.picture(sid, number.slice(1));
    await this.cache.set("wa:photo:" + tenantId + ":" + id, { url }, 360);
    await saveChatPhoto(this.db, tenantId, "astra:" + generation, number.slice(1), url);
  }
  async callerPhoto(tenantId: string, id: string): Promise<string | null | undefined> {
    const photo = await this.cache.get("wa:photo:" + tenantId + ":" + id).catch(() => null);
    return photo?.url;
  }
  async event(e: Signal) {
    const line = await this.db.waLine.findUnique({
      where: { sid: e.sessionId },
    });
    if (!line) return;
    const { tenantId, generation, sid } = line;
    if (e.type === "session-qr") {
      if (line.state === "pairing") {
        if (await this.cache.get("wa:code:" + generation)) return;
        // whatsmeow rotates the first QR after 60s, later codes after 20s.
        const ttl = Date.now() - line.createdAt.getTime() < 30000 ? 60 : 20;
        await this.cache.set(
          "wa:qr:" + generation,
          { qr: e.qr, until: Date.now() + ttl * 1000 },
          ttl,
        );
      }
      return;
    }
    const providerId = e.id;
    if (e.type === "incoming") {
      const number = phone(e.phone);
      if (
        !number ||
        (e.video && !this.videoEnabled) ||
        !line.phone ||
        line.state !== "ready" ||
        e.offeredAt < line.createdAt.getTime()
      )
        return;
      const data = {
        tenantId,
        generation,
        sid,
        providerId,
        line: line.phone,
        phone: number,
        direction: "inbound",
        video: e.video,
        status: "ringing",
        createdAt: new Date(e.offeredAt),
      };
      const id = await this.db.$transaction(async (tx) => {
        const created = await tx.waCall.createMany({ data, skipDuplicates: true });
        if (!created.count) return;
        const call = await tx.waCall.findFirstOrThrow({ where: { tenantId, sid, providerId } });
        await link(tx, call);
        return call.id;
      });
      if (id) {
        const until = e.offeredAt + ringDurationMs;
        this.notify?.(tenantId, id, until, false);
        if (until > Date.now())
          void this.loadCallerPhoto(tenantId, id, sid, number, generation).catch(() => {});
      }
      return;
    }
    const where = { tenantId, sid, providerId, endedAt: null };
    if (e.type === "video-state") {
      if (!this.videoEnabled || line.state !== "ready") return;
      const row = await this.db.waCall.findFirst({
        where: { ...where, generation, video: true },
        select: { id: true, tenantId: true, generation: true, operator: true },
      });
      if (!row) {
        const pending = await this.db.waCall.findFirst({
          where: { tenantId, sid, generation, video: true, direction: "outbound",
            status: "starting", providerId: null, endedAt: null },
          select: { operator: true },
        });
        if (pending?.operator)
          await this.rememberVideoState(pendingVideoStateKey(line, providerId), videoState.parse(e), 30);
        return;
      }
      // Keep state ephemeral, isolated to this call/line generation. Never trust
      // data from an unrelated provider call or replay it into call history.
      await this.rememberVideoState(videoStateKey(row), videoState.parse(e), 60);
      return row.operator ?? undefined;
    }
    if (e.type === "call-ended" && e.owner) {
      await this.db.waCall.updateMany({
        where: {
          tenantId,
          sid,
          operator: { not: null },
          providerId: null,
          ownerToken: e.owner,
          endedAt: null,
        },
        data: { providerId },
      });
    }
    if (e.type === "call-status") {
      if (e.status === "connected" && e.owner) {
        const external = await this.db.waCall.updateManyAndReturn({
          where: { ...where, operator: null, status: { not: "external" } },
          data: { status: "external" },
          select: { id: true },
        });
        for (const row of external)
          this.notify?.(tenantId, row.id, Date.now() + 40_000, true);
      }
      if (e.owner)
        await this.db.waCall.updateMany({
          where: {
            tenantId,
            sid,
            providerId: null,
            ownerToken: e.owner,
            endedAt: null,
          },
          data: { providerId },
        });
      if (e.status === "connected")
        await this.db.waCall.updateMany({
          where: { ...where, answeredAt: null, operator: { not: null } },
          data: { answeredAt: new Date(), status: "connected" },
        });
      if (e.status === "ringing")
        await this.db.waCall.updateMany({
          where: { ...where, status: "starting" },
          data: { status: "ringing" },
        });
    } else await this.finish(tenantId, sid, providerId, e.endedAt, e.reason);
  }
  async finish(
    tenantId: string,
    sid: string,
    providerId: string,
    time: number,
    reason: string,
  ) {
    const stopped = await this.db.$transaction(async (tx) => {
      const where = { tenantId, sid, providerId, endedAt: null };
      await tx.$queryRaw`SELECT 1 FROM "WaCall" WHERE "tenantId"=${tenantId} AND sid=${sid} AND "providerId"=${providerId} FOR UPDATE`;
      const row = await tx.waCall.findFirst({ where });
      if (!row) return;
      const seconds = row.answeredAt
        ? Math.max(0, Math.floor((time - row.answeredAt.getTime()) / 1000))
        : 0;
      const status = row.answeredAt
        ? "completed"
        : row.status === "rejecting"
          ? "declined"
          : /busy/i.test(reason)
            ? "busy"
            : /reject|declin/i.test(reason)
              ? "declined"
              : /fail|error/i.test(reason)
                ? "failed"
                : row.direction === "inbound"
                  ? "missed"
                  : /cancel/i.test(reason)
                    ? "cancelled"
                    : "unanswered";
      const closed = await tx.waCall.updateMany({
        where,
        data: {
          seconds,
          status,
          reason: status,
          endedAt: new Date(time),
          ticket: null,
        },
      });
      if (closed.count && row.video && row.answeredAt && row.operator)
        await tx.waFile.createMany({
          data: {
            tenantId,
            callId: row.id,
            kind: "video",
            status: "processing",
            retryAt: new Date(Date.now() + 60000),
            expires: new Date(time + this.retention * 86400000),
          },
          skipDuplicates: true,
        });
      if (closed.count && row.answeredAt && row.operator)
        await tx.waFile.create({
          data: {
            tenantId,
            callId: row.id,
            kind: "audio",
            expires: new Date(time + this.retention * 86400000),
          },
        });
      if (closed.count && row.direction === "inbound" && !row.operator) return row.id;
    });
    if (stopped) this.notify?.(tenantId, stopped, Date.now() + 40_000, true);
  }
  // The gateway keeps only a rolling window. Recover completed attempts
  // missed by the event stream without creating leads or claiming an operator.
  private async restoreJournal(line: WaLine, rows: Awaited<ReturnType<Astra['history']>>) {
    const {tenantId, generation, sid, phone: own} = line;
    if (!own || line.state !== 'ready') return;
    const candidates = rows.flatMap(r => {
      if (r.source === 'sip' || !r.endedAt || r.startedAt < line.createdAt.getTime() ||
          r.endedAt < r.startedAt || r.endedAt > Date.now()+60000 ||
          !['inbound','outbound'].includes(r.direction)) return [];
      const number = phone(r.peer);
      if (!number || number === own) return [];
      const reason = r.endReason ?? '';
      const status = /busy/i.test(reason) ? 'busy'
        : /reject|declin/i.test(reason) ? 'declined'
        : /error|fail/i.test(reason) ? 'failed'
        : r.direction === 'inbound' && !r.owner ? 'missed'
        : /cancel/i.test(reason) ? 'cancelled'
        : /timeout|unanswered|no.answer/i.test(reason) ? 'unanswered' : 'ended';
      return [{tenantId,generation,sid,providerId:r.callId,phone:number,line:own,
        direction:r.direction,video:false,status,reason:status,createdAt:new Date(r.startedAt),endedAt:new Date(r.endedAt)}];
    });
    if (!candidates.length) return;
    const known = await this.db.waCall.findMany({
      where:{tenantId,sid,providerId:{in:candidates.map(r=>r.providerId)}},select:{providerId:true},
    });
    const seen = new Set(known.map(r=>r.providerId));
    const missing = candidates.filter(r=>!seen.has(r.providerId));
    if (!missing.length) return;
    await this.db.$transaction(async tx=>{
      const current = await tx.$queryRaw<Array<{id:string}>>`SELECT "tenantId" AS id FROM "WaLine"
        WHERE "tenantId"=${tenantId} AND generation=${generation} AND sid=${sid}
        AND phone=${own} AND state='ready' FOR UPDATE`;
      if (!current.length) return;
      await tx.waCall.createMany({data:missing,skipDuplicates:true});
    });
  }
  async reconcile(line: WaLine) {
    const active = await this.api.active(line.sid);
    const rows = await this.api.history(line.sid);
    const pendingRows = await this.db.waCall.findMany({
      where: {
        tenantId: line.tenantId,
        generation: line.generation,
        endedAt: null,
      },
      select: { providerId: true, ownerToken: true },
    });
    for (const r of rows) {
      if (
        !pendingRows.some(
          (p) => p.providerId === r.callId || p.ownerToken === r.owner,
        )
      )
        continue;
      if (r.source === "sip" || r.startedAt < line.createdAt.getTime())
        continue;
      if (r.owner)
        await this.db.waCall.updateMany({
          where: {
            tenantId: line.tenantId,
            sid: line.sid,
            providerId: null,
            ownerToken: r.owner,
            endedAt: null,
          },
          data: { providerId: r.callId },
        });

      if (r.endedAt)
        await this.finish(
          line.tenantId,
          line.sid,
          r.callId,
          r.endedAt,
          r.endReason ?? "",
        );
    }
    await this.restoreJournal(line, rows);
    // A count of zero is the only per-session snapshot that proves absence.
    if (active === 0) {
      const cutoff = new Date(Date.now() - 90000);
      const pending = await this.db.waCall.findMany({
        where: {
          tenantId: line.tenantId,
          generation: line.generation,
          endedAt: null,
          createdAt: { lt: cutoff },
        },
      });
      for (const row of pending) {
        if (row.providerId)
          await this.finish(
            line.tenantId,
            line.sid,
            row.providerId,
            Date.now(),
            "failed",
          );
        else
          await this.db.waCall.updateMany({
            where: { id: row.id, providerId: null, endedAt: null },
            data: { status: "failed", reason: "unknown", endedAt: new Date() },
          });
      }
    }
  }
}
