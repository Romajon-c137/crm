import { WorkspacePushModule } from '../workspace-push/workspace-push.module';
import { WorkspacePushService } from '../workspace-push/workspace-push.service';
import { avatarPhone, chatPhotos } from '../inbox/avatars'
import {TenantStatusGuard} from 'src/common/guards/tenant-status.guard'
import {current} from '../inbox/channel'
import {
  Controller,
  Module,
  UseGuards,
  Get,
  Post,
  Body,
  Query,
  Param,
  Header,
  Headers,
  Res,
  ForbiddenException,
  ServiceUnavailableException,
  NotFoundException,
  Injectable,
  BadRequestException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Response } from "express";
import { z } from "zod";
import { PrismaService } from "src/common/services/prisma.service";
import { RedisService } from "src/common/services/redis.service";
import { CommonModule } from "src/common/common.module";
import { JwtAuthGuard } from "src/common/guards/jwt-auth.guard";
import { RolesGuard } from "src/common/guards/roles.guard";
import { Roles } from "src/common/decorators/roles.decorator";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { ROLE } from "src/common/constants/role.constanst";
import { Astra, phone as normalizePeer } from "./astra";
import { Calls, Actor } from "./state";
import { journalPage } from "./journal";
import { archive, playback, hasRecordingFailure } from "./files";
import { saveVideo, streamVideo } from "./video-files";

const callMode = process.env.WA_CALLS_MODE ?? "audio";
const videoEnabled = callMode === "video";
const tenant = process.env.WA_CALLS_TENANT;
const days = Number(process.env.WA_RETENTION_DAYS);
const enabled = Boolean(
  (callMode === "audio" || videoEnabled) &&
  tenant &&
  Number.isSafeInteger(days) &&
  days > 0 &&
  days <= 3650 &&
  process.env.WACALLS_API_KEY &&
  Buffer.from(process.env.WA_ARCHIVE_KEY ?? "", "base64").length === 32,
);
@Injectable()
class Service extends Calls {
  constructor(db: PrismaService, cache: RedisService, push: WorkspacePushService) {
    super(db, new Astra(), cache, days, videoEnabled, (company, id, until, stop) => {
      if (enabled && company === tenant)
        void push.call(company, id, until, stop).catch(() => console.warn("Call push failed"));
    });
  }
  async check(u: Actor) {
    if (!enabled || u.tenantId !== tenant)
      throw new NotFoundException();
    await this.access(u);
  }
  async manageLine(u:Actor){
    if(!enabled || u.role!=="ADMIN")throw new NotFoundException()
    await this.access(u)
  }
  private stop = new AbortController();
  onModuleInit() {
    if (enabled) void this.run();
  }
  onModuleDestroy() {
    this.stop.abort();
  }
  private async run() {
    const key = "wa:events",
      owner = randomUUID();
    let delay = 1000;
    while (!this.stop.signal.aborted) {
      const abort = new AbortController();
      const cancel = () => abort.abort();
      this.stop.signal.addEventListener("abort", cancel);
      let tick: NodeJS.Timeout | undefined;
      try {
        if (await this.cache.acquireLock(key, owner, 30)) {
          let syncing = false;
          const sync = async () => {
            if (syncing) return;
            syncing = true;
            try {
              const line = await this.db.waLine.findUnique({
                where: { tenantId: tenant! },
              });
              const other = await this.db.waLine.findMany({where:{tenantId:{not:tenant},state:{notIn:["closing","expired","mismatch"]}}})
              for(const row of other)await this.refresh(row,false).catch(()=>undefined)
              if (line) {
                await this.refresh(line);
                await this.reconcile(line);
              }
            } catch {
            } finally {
              syncing = false;
            }
          };
          let storing = false;
          tick = setInterval(() => {
                  void this.cache
              .getClient()
              .eval(
                "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('expire',KEYS[1],30) else return 0 end",
                1,
                key,
                owner,
              )
              .then((ok) => {
                if (!ok) cancel();
              })
              .catch(cancel);
            void sync();
            if (!storing) {
              storing = true;
              void archive(this)
                .catch(() => {})
                .finally(() => {
                  storing = false;
                });
            }
          }, 5000);
          void sync();
          for await (const e of this.api.events(abort.signal)) {
            delay = 1000;
            try {
              if(e.type==="session-qr"){
                await this.event(e);
                continue;
              }
              const line = await this.db.waLine.findFirst({
                where: { tenantId: tenant, sid: e.sessionId },
              });
              if (!line) continue;
              const operator = await this.event(e);
              if (e.type === "video-state") {
                if (operator) await this.cache.publish("wa:changed", {
                  tenantId: tenant,
                  userId: operator,
                });
                continue;
              }

              const users = await this.db.user.findMany({
                where: {
                  tenantId: tenant,
                  deletedAt: null,
                  role: {
                    tenantId: tenant,
                    name: { in: ["ADMIN", "SALES_REP", "MANAGER"] },
                  },
                },
                select: { id: true },
              });
              for (const user of users)
                await this.cache.publish("wa:changed", {
                  tenantId: tenant,
                  userId: user.id,
                });
            } catch {}
          }
        }
      } catch {
      } finally {
        clearInterval(tick);
        cancel();
        this.stop.signal.removeEventListener("abort", cancel);
        await this.cache.releaseLock(key, owner).catch(() => {});
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(15000, delay * 2);
    }
  }
}
const filters = z.object({
  filter: z.enum(["all", "inbound", "outbound", "answered", "missed", "outside", "returned"]).optional(),
  callId: z.string().uuid().optional(),
  phone: z.string().regex(/^[+]?[1-9]\d{7,14}$/).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  active: z.literal("1").optional(),
  q: z.string().max(80).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  status: z.string().max(24).optional(),
  direction: z.enum(["inbound", "outbound"]).optional(),
  kind: z.enum(["audio", "video"]).optional(),
  before: z.string().uuid().optional(),
  chat: z.literal("1").optional(),
  employee: z.string().max(100).optional(),
  operator: z.string().max(100).optional(),
  contactId: z.string().max(100).optional(),
  dealId: z.string().max(100).optional(),
});
@Controller("whatsapp-calls")
@UseGuards(JwtAuthGuard, TenantStatusGuard, RolesGuard)
class ControllerWA {
  constructor(private readonly s: Service) {}
  @Get("connection")
  @Header("Cache-Control", "private, no-store")
  async connection(@CurrentUser() u: Actor) {
    const calls=u.tenantId===tenant
    if (!enabled || (!calls && u.role!=="ADMIN"))
      return { enabled: false };
    if(calls)await this.s.check(u)
    else await this.s.manageLine(u)
    const line = await this.s.db.waLine.findUnique({
      where: { tenantId: u.tenantId },
    });
    const pairing = u.role === "ADMIN" && line?.state === "pairing";
    const code = pairing ? await this.s.cache.get("wa:code:" + line.generation) : null;
    const qr =
      pairing && !code
        ? await this.s.cache.get("wa:qr:" + line.generation)
        : null;
    return {
      enabled: true,
      video: calls && videoEnabled,
      dial: calls,
      expectedPhone: u.role === "ADMIN" && line?.state === "pairing"
        ? await this.s.cache.get("wa:expected:" + line.generation)
        : undefined,
      failed:
        calls && u.role === "ADMIN" && line?.state === "ready" &&
        await hasRecordingFailure(this.s.db, u.tenantId, line.generation, videoEnabled),
      state: line?.state ?? "none",
      phone: line?.phone,
      recording: calls && line?.state === "ready",
      ...(pairing ? { attempt: line.generation } : {}),
      ...(code ? {
        method: "phone",
        codePending: !!code.pending,
        ...(code.until > Date.now() ? { pairingCode: code.code, until: code.until } : {}),
      } : {}),
      ...(qr?.until > Date.now() ? { qr: qr.qr, until: qr.until } : {}),
    };
  }
  @Post("pair")
  @Roles(ROLE.ADMIN)
  async pair(@CurrentUser() u: Actor, @Body() b: unknown) {
    await this.s.manageLine(u);
    const input = z.object({
      riskAccepted: z.literal(true),
      method: z.enum(["qr", "phone"]).default("qr"),
      phone: z.string().trim().min(1).max(32),
    }).safeParse(b);
    if (!input.success) throw new BadRequestException();
    await this.s.pair(u.tenantId, input.data.phone, input.data.method);
  }
  @Post("disconnect")
  @Roles(ROLE.ADMIN)
  async disconnect(@CurrentUser() u: Actor, @Body() b: unknown) {
    await this.s.manageLine(u);
    const input = z.object({ confirmed: z.literal(true), attempt: z.string().uuid().optional() }).safeParse(b);
    if (!input.success) throw new BadRequestException();
    await this.s.disconnect(u.tenantId, input.data.attempt);
  }
  @Post("calls")
  @Header("Cache-Control", "no-store")
  async start(
    @CurrentUser() u: Actor,
    @Body() b: unknown,
    @Headers("idempotency-key") key: string,
  ) {
    await this.s.check(u);
    const input = z
      .object({ phone: z.string().max(32), video: z.boolean().optional() })
      .strict()
      .safeParse(b);
    if (!input.success || !z.string().uuid().safeParse(key))
      throw new BadRequestException();
    return this.s.start(u, input.data.phone, key, input.data.video);
  }
  @Post("calls/:id/accept")
  @Header("Cache-Control", "no-store")
  async accept(@CurrentUser() u: Actor, @Param("id") id: string) {
    await this.s.check(u);
    return this.s.accept(u, id);
  }
  @Post("calls/:id/decline")
  async decline(@CurrentUser() u: Actor, @Param("id") id: string) {
    await this.s.check(u);
    await this.s.decline(u, id);
  }
  @Post("calls/:id/end")
  async end(@CurrentUser() u: Actor, @Param("id") id: string) {
    await this.s.check(u);
    await this.s.end(u, id);
  }
  @Get("calls/:id/video-state")
  @Header("Cache-Control", "private, no-store")
  async videoStatus(@CurrentUser() u: Actor, @Param("id") id: string) {
    await this.s.check(u);
    return this.s.videoStatus(u, id);
  }
  @Post("calls/:id/video/:action")
  @Header("Cache-Control", "no-store")
  async videoAction(
    @CurrentUser() u: Actor,
    @Param("id") id: string,
    @Param("action") action: string,
    @Headers("origin") origin: string,
  ) {
    await this.s.check(u);
    if (!videoEnabled || origin !== "https://crm.glasscenter.kg")
      throw new ForbiddenException();
    const parsed = z.enum(["request", "accept"]).safeParse(action);
    if (!parsed.success) throw new NotFoundException();
    return this.s.changeVideo(u, id, parsed.data);
  }
  @Post("calls/:id/video")
  async video(
    @CurrentUser() u: Actor,
    @Param("id") id: string,
    @Body() body: unknown,
    @Headers("origin") origin: string,
  ) {
    await this.s.check(u);
    if (!videoEnabled || origin !== "https://crm.glasscenter.kg")
      throw new ForbiddenException();
    return saveVideo(this.s, u, id, body);
  }
  @Post("calls/:id/offer")
  @Header("Cache-Control", "no-store")
  async offer(
    @CurrentUser() u: Actor,
    @Param("id") id: string,
    @Body() b: unknown,
    @Headers("origin") origin: string,
  ) {
    await this.s.check(u);
    const input = z
      .object({
        ticket: z.string().uuid(),
        sdp: z.string().startsWith("v=0").max(65536),
      })
      .safeParse(b);
    if (!input.success || origin !== "https://crm.glasscenter.kg")
      throw new ForbiddenException();
    return this.s.signal(u, id, input.data.ticket, input.data.sdp);
  }
  @Get("calls")
  @Header("Cache-Control", "private, no-store")
  async list(@CurrentUser() u: Actor, @Query() query: unknown) {
    if(u.tenantId!==tenant)return {items:[],more:false};
    await this.s.check(u);
    const parsed = filters.safeParse(query);
    if (!parsed.success) throw new BadRequestException();
    const { tenantId, userId } = u,
      { page, filter, active, q, from, to, kind, before, chat, employee, callId, phone, ...rest } =
        parsed.data;
    const db = this.s.db;
    const peer = phone ? normalizePeer(phone) : undefined;
    if (phone && !peer) throw new BadRequestException();
    if (active) await this.s.presence(u);
    const full = await this.s.canReadAll(u);
    const scope = u.role === "ADMIN" ? {} : { ownerId: userId };
    if (
      rest.contactId &&
      !(await db.contact.count({
        where: { tenantId, id: rest.contactId, deletedAt: null, ...scope },
      }))
    )
      throw new NotFoundException();
    if (
      rest.dealId &&
      !(await db.deal.count({
        where: { tenantId, id: rest.dealId, deletedAt: null, ...scope },
      }))
    )
      throw new NotFoundException();
    const connection = chat
      ? await current(db,tenantId)
      : null;
    if (chat && (!connection || (!rest.contactId && !rest.dealId)))
      return { more: false, items: [] };
    const cursor = before
      ? await db.waCall.findFirst({
          where: {
            tenantId,
            id: before,
            ...(full ? {} : { operator: userId }),
          },
          select: { createdAt: true, id: true },
        })
      : null;
    if (before && !cursor) throw new NotFoundException();
    let confirmed: string | undefined;
    if (connection) {
      const deal = rest.dealId
        ? await db.deal.findFirst({
            where: { tenantId, id: rest.dealId, deletedAt: null, ...scope },
            select: { contactId: true },
          })
        : null;
      const contactId = deal?.contactId ?? rest.contactId;
      if (!contactId) return { more: false, items: [] };
      const contact = await db.contact.findFirst({
        where: { tenantId, id: contactId, deletedAt: null },
        select: { phone: true },
      });
      const normalized = normalizePeer(contact?.phone?.replace(/[+\s().-]/g, "") ?? "");
      const digits = normalized?.slice(1);
      if (peer && peer !== normalized) return { more: false, items: [] };
      if (!digits || !/^([1-9]\d{7,14})$/.test(digits))
        return { more: false, items: [] };
      const preview = await db.wazzupChatPreview.findFirst({
        where: {
          tenantId,
          channelId: connection.channelId,
          phone: { in: [digits, "+" + digits] },
          deleted: false,
        },
      });
      if (!preview) return { more: false, items: [] };
      confirmed = "+" + digits;
    }
    if (filter && (active || chat || before || phone || Object.keys(rest).length))
      throw new BadRequestException();
    const journal = filter
      ? await journalPage(db, this.s.cache, tenantId, userId, full, { ...parsed.data, filter })
      : undefined;
    const employees = employee && !journal
      ? await db.user.findMany({
          where: {
            tenantId,
            name: { contains: employee, mode: "insensitive" },
          },
          select: { id: true },
        })
      : [];
    const matches = q && !journal
      ? await db.contact.findMany({
          where: {
            tenantId,
            deletedAt: null,
            name: { contains: q, mode: "insensitive" },
          },
          select: { id: true },
        })
      : [];
    const rows = await db.waCall.findMany({
      where: {
        tenantId,
        ...rest,
        id: journal ? { in: journal.entries.map(e => e.id) } : callId,
        phone: peer ?? undefined,
        createdAt: { gte: from, lt: to },
        video: kind ? kind === "video" : undefined,
        AND: [
          cursor
            ? {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              }
            : {},
          employee && !journal ? { operator: { in: employees.map((e) => e.id) } } : {},
          connection
            ? {
                phone: confirmed,
                OR: [{ channelId: connection.channelId }, { channelId: null }],
              }
            : {},
          q && !journal
            ? {
                OR: [
                  { phone: { contains: q } },
                  { contactId: { in: matches.map((x) => x.id) } },
                ],
              }
            : {},
          active
            ? {
                endedAt: null,
                OR: [
                  { operator: userId },
                  {
                    operator: null,
                    status: "ringing",
                    video: videoEnabled ? undefined : false,
                    NOT: { skipped: { has: userId } },
                  },
                ],
              }
            : full
              ? {}
              : { operator: userId },
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: journal ? 0 : (page - 1) * 25,
      take: 26,
      select: {
        id: true,
        phone: true,
        line: true,
        contactId: true,
        dealId: true,
        operator: true,
        direction: true,
        status: true,
        seconds: true,
        video: true,
        createdAt: true,
        answeredAt: true,
        endedAt: !!journal,
        files: {
          where: {
            kind: { in: ["audio", "video"] },
            expires: { gt: new Date() },
          },
          select: { kind: true, status: true },
        },
      },
    });
    const photos = (active || journal) && rows.length
      ? await chatPhotos(db, await current(db, tenantId), rows.map(row => row.phone))
      : undefined
    const callerPhotos = new Map<string, string | null>();
    if (active) {
      await Promise.all(rows.filter(r => r.direction === "inbound").map(async r => {
        const url = await this.s.callerPhoto(tenantId, r.id);
        // An explicit null means the caller has no visible picture.
        if (url !== undefined) callerPhotos.set(r.id, url);
      }));
    }
    const videoStates = new Map<string, Awaited<ReturnType<Service["videoStatus"]>>["state"]>();
    if (active && videoEnabled) {
      await Promise.all(rows.filter(r => r.operator === userId && r.video).map(async r => {
        const result = await this.s.videoStatus(u, r.id).catch(() => null);
        videoStates.set(r.id, result?.state ?? null);
      }));
    }
    const contacts = await db.contact.findMany({
      where: {
        tenantId,
        deletedAt: null,
        id: { in: rows.map((r) => r.contactId ?? "") },
      },
      select: { id: true, name: true },
    });
    const users = await db.user.findMany({
      where: { tenantId, id: { in: rows.map((r) => r.operator ?? "") } },
      select: { id: true, name: true },
    });
    return {
      ...(journal && { counts: journal.counts, total: journal.total }),
      more: journal ? journal.total > page * 25 : rows.length > 25,
      items: rows.slice(0, 25).map((r) => ({
        ...r,
        ...journal?.entries.find(e => e.id === r.id),
        ...(videoStates.has(r.id) ? { videoState: videoStates.get(r.id) } : {}),
        files: u.role === "ADMIN" || r.operator === userId ? r.files : [],
        avatar: callerPhotos.has(r.id) ? callerPhotos.get(r.id) : photos?.get(avatarPhone(r.phone)),
        name: contacts.find((x) => x.id === r.contactId)?.name,
        employee: users.find((x) => x.id === r.operator)?.name,
      })),
    };
  }
  @Get("calls/:id/recordings/:kind")
  @Header("Cache-Control", "private, no-store")
  async file(
    @CurrentUser() u: Actor,
    @Param("id") id: string,
    @Param("kind") kind: string,
    @Headers("range") range: string | undefined,
    @Query("download") download: string,
    @Res() res: Response,
  ) {
    await this.s.check(u);
    if (kind === "video")
      return streamVideo(this.s, u, id, range, download === "1", res);
    if (kind !== "audio") throw new NotFoundException();
    const { bytes, start, end, size } = await playback(
      this.s,
      u,
      id,
      kind,
      range,
      download === "1",
    );
    res.set("Accept-Ranges", "bytes").type("audio/mpeg");
    if (range)
      res.status(206).set("Content-Range", `bytes ${start}-${end}/${size}`);
    if (download === "1") res.attachment("call.mp3");
    res.send(bytes);
  }
}
@Module({
  imports: [CommonModule, WorkspacePushModule],
  providers: [Service],
  controllers: [ControllerWA],
})
export class WhatsappCallsModule {}
