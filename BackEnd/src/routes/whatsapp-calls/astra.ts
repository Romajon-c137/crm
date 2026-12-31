import { trustedChatPhoto } from '../inbox/avatars'
import { z } from "zod";
import { ConflictException, ServiceUnavailableException } from "@nestjs/common";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const session = (sid: string) => "/api/sessions/" + id.parse(sid);
const call = (sid: string, cid: string) =>
  session(sid) + "/calls/" + id.parse(cid);
const base = "http://127.0.0.1:18080";
const common = z.object({ sessionId: id, id });
// Absence of a flag is not evidence that the camera is inactive.
export const videoState = z.object({
  kind: z.enum(["state", "upgrade-request"]),
  peerVideo: z.boolean(),
  localVideo: z.boolean(),
  upgradeIncoming: z.boolean(),
  upgradeOutgoing: z.boolean(),
  peerOrientation: z.number().int().optional(),
});
export type VideoState = z.infer<typeof videoState>;
export type VideoAction = "request" | "accept";
const event = z.discriminatedUnion("type", [
  common.extend({ type: z.literal("video-state"), ...videoState.shape }),
  z.object({
    type: z.literal("session-qr"),
    sessionId: id,
    qr: z.string().min(1).max(2048),
  }),
  common.extend({
    type: z.literal("incoming"),
    source: z.literal("whatsapp"),
    phone: z.string(),
    video: z.boolean(),
    offeredAt: z.number(),
  }),
  common.extend({
    type: z.literal("call-status"),
    status: z.enum(["connected", "ringing", "starting"]),
    owner: z.string().nullish(),
  }),
  common.extend({
    type: z.literal("call-ended"),
    owner: z.string().nullish(),
    reason: z.string().max(100),
    endedAt: z.number(),
  }),
]);
export type Signal = z.infer<typeof event>;
let lastInvalidVideoState = 0;
export function parseSignal(input: string) {
  try {
    const raw = JSON.parse(input);
    const parsed = event.safeParse(raw);
    if (!parsed.success && raw?.type === "video-state" &&
        Date.now() - lastInvalidVideoState > 30000) {
      lastInvalidVideoState = Date.now();
      console.warn("Astra video-state ignored: invalid event schema");
    }
    return parsed.data;
  } catch {
    return undefined;
  }
}
export function phone(raw: string) {
  const v = raw
    .replace(/(?::\d+)?@s\.whatsapp\.net$/, "")
    .replace(/[ ()-]/g, "");
  const number = v.replace(/^0?([2579]\d{8})$/, "996$1");
  return /^\+?[1-9]\d{7,14}$/.test(number)
    ? "+" + number.replace(/^\+/, "")
    : null;
}
export class Astra {
  private async request(
    path: string,
    method = "GET",
    data?: unknown,
    owner = "deer",
    signal?: AbortSignal,
    videoNegotiation = false,
  ) {
    const key = process.env.WACALLS_API_KEY;
    if (!key) throw new ServiceUnavailableException();
    let status: number | undefined;
    try {
      const response = await fetch(base + path, {
        method,
        redirect: "error",
        signal: signal ?? AbortSignal.timeout(12000),
        headers: {
          "X-API-Key": key,
          "X-Client-Id": owner,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      });
      if (response.ok) return response;
      status = response.status;
      await response.body?.cancel();
    } catch {}
    // The documented video action 404/409 means no active call; never blindly retry.
    if (videoNegotiation && (status === 404 || status === 409))
      throw new ConflictException("Video negotiation requires an active call");
    throw new ServiceUnavailableException("AstraCalls unavailable");
  }
  async create(name: string) {
    return z
      .object({ id })
      .parse(
        await (await this.request("/api/sessions", "POST", { name })).json(),
      ).id;
  }
  async pair(sid: string) {
    await this.request(session(sid) + "/pair", "POST", {});
  }
  async pairCode(sid: string, number: string) {
    const response = await this.request(session(sid) + "/pair-code", "POST", {
      phone: number.replace(/^\+/, ""),
    });
    const result = z.object({ code: z.string().regex(/^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/) })
      .safeParse(await response.json().catch(() => null));
    if (!result.success) throw new ServiceUnavailableException("Invalid pairing response");
    return result.data.code.replace("-", "");
  }
  async logout(sid: string) {
    await this.request(session(sid) + "/logout", "POST", {});
  }
  private async sessions() {
    const { sessions } = z
      .object({
        sessions: z.array(
          z.object({
            id: z.string(),
            jid: z.string(),
            state: z.string(),
            paired: z.boolean(),
            recording: z.boolean(),
          }),
        ),
      })
      .parse(await (await this.request("/api/sessions")).json());
    return sessions;
  }
  async canRetry(sid: string) {
    const item = (await this.sessions()).find((s) => s.id === sid);
    return !!item && !item.paired && item.state === "logged_out";
  }
  async line(sid: string) {
    const sessions = await this.sessions();
    const line = sessions.find((s) => s.id === sid);
    if (!line?.paired || line.state !== "open") return null;
    const number = phone(line.jid);
    return number
      ? {
          number,
          recording: line.recording,
          duplicate: sessions.some(
            (s) => s.id !== sid && phone(s.jid) === number,
          ),
        }
      : null;
  }
  async picture(sid: string, phone: string) {
    const digits = z.string().regex(/^[1-9]\d{7,14}$/).parse(phone);
    const response = await this.request(
      session(sid) + "/contacts/" + digits + "/picture?preview=true",
      "GET", undefined, "deer", AbortSignal.timeout(3000),
    );
    const { url } = z.object({ url: z.string().max(4096) }).parse(await response.json());
    if (!url) return null;
    const u = new URL(url);
    if (!trustedChatPhoto(url) || u.hostname === "store.wazzup24.com") throw new Error("Invalid profile photo URL");
    return url;
  }
  async recording(sid: string, enable = false) {
    const url = session(sid) + "/recording";
    if (enable) await this.request(url, "PUT", { enabled: true });
    return (await (await this.request(url)).json()).enabled === true;
  }
  async start(sid: string, number: string, owner: string, video: boolean) {
    const res = await this.request(
      session(sid) + "/calls",
      "POST",
      { phone: number.slice(1), record: true, video, duration_ms: 300000 },
      owner,
    );
    return id.parse((await res.json()).call.callId);
  }
  async act(
    sid: string,
    cid: string,
    owner: string,
    action: "accept" | "reject" | "end",
  ) {
    const end = action === "end";
    await this.request(
      call(sid, cid) + (end ? "" : "/" + action),
      end ? "DELETE" : "POST",
      end ? undefined : {},
      owner,
    );
  }
  async videoAction(sid: string, cid: string, owner: string, action: VideoAction) {
    await this.request(call(sid, cid) + "/video/" + action, "POST", {}, owner, undefined, true);
  }
  async offer(sid: string, cid: string, owner: string, sdp: string) {
    const res = await this.request(
      call(sid, cid) + "/webrtc",
      "POST",
      { sdp_offer: sdp },
      owner,
    );
    return z
      .string()
      .max(65536)
      .parse((await res.json()).sdp_answer);
  }
  async active(sid: string) {
    const response = await this.request(session(sid) + "/calls");
    return z
      .number()
      .int()
      .nonnegative()
      .parse((await response.json()).active);
  }
  async history(sid: string) {
    const res = await this.request(session(sid) + "/history?limit=50");
    return z
      .array(
        z.object({
          callId: id,
          owner: z.string().nullish(),
          source: z.string().optional(),
          endedAt: z.number().nullable(),
          endReason: z.string().nullish(),
          peer: z.string(),
          direction: z.string(),
          startedAt: z.number(),
        }),
      )
      .parse((await res.json()).rows ?? []);
  }
  async *events(signal: AbortSignal) {
    const res = await this.request(
      "/api/events",
      "GET",
      undefined,
      "deer",
      signal,
    );
    if (!res.body) throw new Error();
    const reader = res.body.getReader(),
      decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        if (buffer.length > 1048576) throw new Error();
        for (const line of lines)
          if (line.startsWith("data:")) {
            const item = parseSignal(line.slice(5));
            if (item) yield item;
          }
      }
    } finally {
      await reader.cancel();
    }
  }
  async audio(cid: string) {
    const r = await fetch(base + "/recordings/" + id.parse(cid) + ".mp3", {
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    const size = Number(r.headers.get("content-length"));
    if (
      r.status !== 200 ||
      r.headers.get("content-type") !== "audio/mpeg" ||
      !Number.isSafeInteger(size) ||
      size < 128 ||
      size > 32 * 1024 * 1024
    ) {
      await r.body?.cancel();
      throw new Error();
    }
    const b = Buffer.from(await r.arrayBuffer());
    if (
      b.length !== size ||
      !(
        b.toString("ascii", 0, 3) === "ID3" ||
        (b[0] === 255 && (b[1] & 224) === 224)
      )
    )
      throw new Error();
    return b;
  }
}
