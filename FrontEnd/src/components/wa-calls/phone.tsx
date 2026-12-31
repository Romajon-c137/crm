"use client";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  ReactNode,
} from "react";
import { useLocale } from "next-intl";
import { createPortal } from "react-dom";
import { useMe } from "@/hooks/useAuth";
import { axiosInstance as http } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Phone, Video } from "lucide-react";
import { Input } from "@/components/ui/input";
import Image from "next/image";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { QRCodeSVG } from "qrcode.react";

import { CallSetup, useCallPush, useIncomingTone, stopNotice } from "./alerts";
import { startTone } from "./tones";
import { cameraCall, canVideo, verifyVideo, videoCapability } from "./video";
import { useCallWindow } from "./call-window";
import { CallPanel } from "./call-panel";
import { nextVideoAction, type VideoState } from "./video-state";
export const root = "whatsapp-calls/";
export function useText() {
  const ru = useLocale() === "ru";
  return (a: string, b: string) => (ru ? a : b);
}
type Line = {
  enabled: boolean;
  state: string;
  phone?: string;
  qr?: string;
  method?: "qr" | "phone";
  attempt?: string;
  pairingCode?: string;
  codePending?: boolean;
  until?: number;
  recording?: boolean;
  video?: boolean;
  dial?: boolean;
  expectedPhone?: string;
  testPeer?: string;
  failed?: boolean;
};
export type JournalRow = Row & {
  endedAt: string | null;
  category: string;
  outside: boolean | null;
  callback: { id: string; started: string } | null;
};
export type Row = {
  avatar?: string | null;
  id: string;
  name?: string;
  phone: string;
  line: string;
  video: boolean;
  videoState?: VideoState | null;
  createdAt: string;
  answeredAt?: string;
  seconds: number;
  status: string;
  direction: string;
  operator?: string;
  employee?: string;
  dealId?: string;
  contactId?: string;
  files: { kind: string; status: string }[];
};
type Target = {
  avatar?: string | null;
  video?: boolean;
  phone: string;
  name?: string;
  id?: string;
};
const ctx = createContext<{
  line?: Line;
  active?: Row;
  dial: (v: Target) => void;
  reload: () => void;
}>({ dial: () => {}, reload: () => {} });
export const usePhone = () => useContext(ctx);
function navigatorSafeDevices() {
  return typeof navigator !== "undefined"
    ? navigator.mediaDevices as (MediaDevices & { selectAudioOutput?: () => Promise<MediaDeviceInfo> }) | undefined
    : undefined;
}
const post = (path: string, data?: object) => http.post(root + path, data);
export function WhatsAppProvider({ children }: { children: ReactNode }) {
  const me = useMe().data;
  return (
    <PhoneSession key={me?.tenantId + "-" + me?.id} user={me?.id}>
      {children}
    </PhoneSession>
  );
}
async function prepareOffer(pc: RTCPeerConnection) {
  await pc.setLocalDescription(await pc.createOffer());
  if (pc.iceGatheringState !== "complete") {
    await new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timer);
        pc.onicegatheringstatechange = null;
        resolve();
      };
      const timer = setTimeout(done, 3500);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === "complete") done();
      };
    });
  }
  return true;
}

function PhoneSession({
  children,
  user,
}: {
  children: ReactNode;
  user?: string;
}) {
  const t = useText();
  const [line, setLine] = useState<Line>(),
    [target, setTarget] = useState<Target>(),
    [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState(false),
    [busy, setBusy] = useState(false),
    [mini, setMini] = useState(false),
    [muted, setMuted] = useState(false);
  const [now, setNow] = useState(0),
    [sound, setSound] = useState(false),
    [blocked, setBlocked] = useState(false);
  const [screen, setScreen] = useState<{ local: HTMLCanvasElement; remote: HTMLCanvasElement }>();
  const [volume, setVolume] = useState(100);
  const [usingGraph, setUsingGraph] = useState(false);
  const gain = useRef<GainNode | undefined>(undefined);
  const [remoteReady, setRemoteReady] = useState(false);
  const [swapped, setSwapped] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [videoIssue, setVideoIssue] = useState<string>();
  const media = useRef<
      | {
          video?: Awaited<ReturnType<typeof cameraCall>>;
          pc: RTCPeerConnection;
          stream: MediaStream;
          id?: string;
        }
      | undefined
    >(undefined),
    audio = useRef<HTMLAudioElement>(null),
    output = useRef<AudioContext | undefined>(undefined),
    remote = useRef<MediaStreamAudioSourceNode | undefined>(undefined),
    tone = useRef<AudioContext | undefined>(undefined),
    version = useRef(0);
  const connecting = useRef(false);
  const dismissed = useRef(new Set<string>());
  const videoAction = useRef<string | undefined>(undefined);
  const videoStateWait = useRef<{ id: string; since: number } | undefined>(undefined);
  const peerSync = useRef<{ id: string; peerVideo: boolean } | undefined>(undefined);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const cleanup = useCallback(() => {
    videoAction.current = undefined;
    videoStateWait.current = undefined;
    peerSync.current = undefined;
    version.current++;
    connecting.current = false;
    const m = media.current;
    media.current = undefined;
    m?.video?.stop();
    setScreen(undefined);
    setRemoteReady(false);
    setSwapped(false);
    setCameraOff(false);
    setSwitchingCamera(false);
    m?.stream.getTracks().forEach((track) => track.stop());
    m?.pc.close();
    remote.current?.disconnect();
    remote.current = undefined;
    gain.current?.disconnect();
    gain.current = undefined;
    setVolume(100);
    setUsingGraph(false);
    if (output.current) {
      output.current.onstatechange = null;
      void output.current.close().catch(() => {});
      output.current = undefined;
    }
    if (audio.current) {
      audio.current.pause();
      audio.current.srcObject = null;
      audio.current.muted = false;
      audio.current.volume = 1;
    }
    setBusy(false);
    setMini(false);
    setMuted(false);
    setTarget(undefined);
    setBlocked(false);
  }, []);
  const request = useRef(0);
  const refreshing = useRef<number | null>(null);
  const pending = useRef(false);
  const stale = useRef(false);
  const reload = useCallback(async (): Promise<void> => {
    if (!user) return;
    const sequence = ++request.current;
    refreshing.current = sequence;
    try {
      const { data } = await http.get<Line>(root + "connection", {timeout: 6000});
      if (sequence !== request.current) return;
      setLine(data);
      if (!data.enabled || data.dial === false) {
        setRows([]);
        cleanup();
        return;
      }
      const calls = (
        await http.get<{ items: Row[] }>(root + "calls", {
          params: { active: 1 }, timeout: 6000,
        })
      ).data.items.filter(
        (row) => (row.operator || !(Date.parse(row.createdAt) + 35000 <= Date.now())) &&
          ![
            "ended",
            "completed",
            "failed",
            "cancelled",
            "declined",
            "unanswered",
            "missed",
            "busy",
          ].includes(row.status),
      );
      if (sequence !== request.current) return;
      stale.current = false;
      for (const id of dismissed.current)
        if (!calls.some((row) => row.id === id)) dismissed.current.delete(id);
      setRows(calls.filter((row) => !dismissed.current.has(row.id)));
      if (media.current?.id && !calls.some((r) => r.id === media.current?.id))
        cleanup();
    } catch {
      if (!stale.current && sequence === request.current) {
        stale.current = true;
        console.warn("AstraCalls: refresh failed");
      }
    } finally {
      if (refreshing.current === sequence) {
        refreshing.current = null;
        if (pending.current && sequence === request.current) {
          pending.current = false;
          void reload();
        }
      }
    }
  }, [user, cleanup]);
  const poll = useCallback(() => {
    if (refreshing.current !== request.current) void reload();
  }, [reload]);
  useEffect(() => {
    void reload();
    const sync = () => {
      if (refreshing.current === request.current) pending.current = true;
      else poll();
    };
    const visible = () => { if (!document.hidden) sync(); };
    window.addEventListener("wa-change", sync);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", visible);
    return () => {
      ++request.current;
      window.removeEventListener("wa-change", sync);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", visible);
      cleanup();
      void tone.current?.close();
      tone.current = undefined;
    };
  }, [reload, cleanup, poll]);
  useEffect(() => {
    if (line && !line.enabled) return;
    const timer = setInterval(
      poll,
      line?.state === "pairing" ||
        line?.state === "verifying" ||
        busy || rows.length > 0
        ? 2500
        : line?.state === "ready" ? 5000
        : 10000,
    );
    return () => clearInterval(timer);
  }, [line?.enabled, line?.state, busy, rows.length, poll]);
  const owned = rows.find((r) => r.operator === user);
  const active = owned && owned.id === media.current?.id ? owned : undefined;
  useEffect(() => {
    if (active?.video && typeof active.videoState?.peerOrientation === "number")
      media.current?.video?.orientPeer(active.videoState.peerOrientation);
  }, [active]);
  useEffect(() => {
    const m = media.current;
    if (!active?.video || m?.id !== active.id || active.status !== "connected") {
      videoStateWait.current = undefined;
      peerSync.current = undefined;
      return;
    }
    const state = active.videoState;
    // Astra's browser DataChannel is often open while the phone is still
    // ringing. Refresh the picture when the peer actually answers (and
    // again if their camera starts). Peer camera-off must not block uplink.
    const previous = peerSync.current;
    const peerVideo = state?.peerVideo ?? (previous?.id === active.id ? previous.peerVideo : false);
    if (previous?.id !== active.id || (peerVideo && !previous.peerVideo))
      m.video?.requestKeyframe();
    peerSync.current = { id: active.id, peerVideo };
    if (!state) {
      if (videoStateWait.current?.id !== active.id)
        videoStateWait.current = { id: active.id, since: Date.now() };
      else if (Date.now() - videoStateWait.current.since > 12000)
        setVideoIssue(t("AstraCalls пока не подтвердил видеоканал. Аудио может работать без видео.", "AstraCalls has not confirmed the video channel. Audio may work without video."));
      return;
    }
    videoStateWait.current = undefined;
    const action = nextVideoAction(
      active,
      !!m.video?.ready() && m.pc.connectionState === "connected",
    );
    if (!action) return;
    const key = active.id + ":" + action;
    if (videoAction.current === key) return;
    videoAction.current = key;
    void post("calls/" + active.id + "/video/" + action, {})
      .then(() => { void reload(); })
      .catch(() => {
        if (media.current?.id === active.id)
          setVideoIssue(t("Не удалось включить видео на телефоне. Завершите звонок и повторите или используйте аудио.", "Could not enable video on the phone. End the call and retry or use audio."));
      });
  }, [active, reload, t]);
  const ready = line?.state === "ready" && line.dial !== false;
  const push = useCallPush(user, ready);
  const candidate = rows.find(r => !r.operator);
  const until = candidate ? Date.parse(candidate.createdAt) + 35000 : 0;
  const incoming = !owned && !busy && candidate && !(until <= Date.now()) ? candidate : undefined;
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (previous.current && !rows.some(r => r.id === previous.current && !r.operator))
      stopNotice(previous.current);
    previous.current = candidate?.id;
  }, [rows, candidate?.id]);
  useEffect(() => {
    if (!candidate || !Number.isFinite(until)) return;
    const expire = () => {
      stopNotice(candidate.id);
      setRows(list => list.filter(r => r.id !== candidate.id));
    };
    const timer = setTimeout(expire, Math.max(0, until - Date.now()));
    return () => clearTimeout(timer);
  }, [candidate?.id, until]);
  const view = active ?? incoming ?? target;
  const callWindow = useCallWindow(!!view && (busy || !!active), !!view?.video);
  const handleAction = useRef<(id: string, action: string) => void>(() => {});
  useEffect(() => {
    handleAction.current = (id, action) => {
      if (incoming?.id !== id || busy || !line?.dial) return;
      if (action === "decline") void finish(id, "decline");
      if (action === "answer" && (!incoming.video || canVideo()))
        void connect(incoming);
    };
  });
  useEffect(() => {
    if (!incoming || !("caches" in window)) return;
    let cancelled = false;
    async function consume() {
      const token = /^#wa-action=([0-9a-f-]{36})$/.exec(location.hash)?.[1];
      if (!token) return;
      const cache = await caches.open("deer-call-actions");
      const key = "/.call/" + token;
      const response = await cache.match(key);
      if (!response || cancelled) return;
      const entry = await response.json();
      if (cancelled || !(await cache.delete(key))) return;
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search,
      );
      if (entry.until > Date.now())
        handleAction.current(entry.call, entry.action);
    }
    const run = () => void consume().catch(() => {});
    run();
    window.addEventListener("hashchange", run);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", run);
    };
  }, [incoming?.id]);
  const sameTarget = target?.phone === view?.phone ? target : undefined;
  const photo = view?.avatar || sameTarget?.avatar;
  const ringingOut =
    busy &&
    !!target &&
    !target.id &&
    !active?.answeredAt &&
    active?.status !== "connected";
  const displayName = [view?.name, sameTarget?.name].find(
    (name) => name && /[\p{L}\p{N}]/u.test(name) && name !== view?.phone,
  );
  useEffect(() => {
    if (!active?.answeredAt) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active?.answeredAt]);
  const setupKey = "wa:call-setup:" + user;
  const unlock = useCallback(() => {
    if (!window.AudioContext) return;
    let c: AudioContext;
    try {
      c = (tone.current ??= new AudioContext());
    } catch {
      setSound(false);
      return;
    }
    c.onstatechange = () => setSound(c.state === "running");
    void c
      .resume()
      .then(() => setSound(c.state === "running"))
      .catch(() => setSound(false));
  }, []);
  useEffect(() => {
    if (line?.state !== "ready" || sound) return;
    // Autoplay policy is per document. Try to resume and keep gesture
    // listeners until the browser actually reports a running audio context.
    try {
      if (localStorage.getItem(setupKey) === "enabled") unlock();
    } catch {}
    window.addEventListener("touchend", unlock, true);
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    return () => {
      window.removeEventListener("touchend", unlock, true);
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
  }, [line?.state, sound, unlock, setupKey]);
  const caller = incoming && displayName ? displayName + " · " + incoming.phone : incoming?.phone;
  useIncomingTone(incoming?.id, until, sound ? tone.current : undefined, !!push.data, caller);
  useEffect(() => {
    if (sound && tone.current && ringingOut) return startTone(tone.current, false);
  }, [sound, ringingOut]);
  async function finish(id: string | undefined, action: "end" | "decline") {
    if (!id) return;
    dismissed.current.add(id);
    setRows((rows) => rows.filter((row) => row.id !== id));
    try {
      await post("calls/" + id + "/" + action);
    } catch {
      dismissed.current.delete(id);
      setError(true);
    }
    void reload();
  }
  function hangup() {
    if (!media.current && !connecting.current) return;
    ++request.current;
    const id = media.current?.id;
    cleanup();
    void finish(id ?? target?.id, id ? "end" : "decline");
  }
  function enablePlayback() {
    const context = output.current;
    const element = audio.current;
    if (context && remote.current && context.state === "running") {
      setUsingGraph(true);
      setBlocked(false);
      return;
    }
    if (element?.srcObject) {
      // Use one audible path even if Android later resumes the suspended graph.
      remote.current?.disconnect();
      remote.current = undefined;
      gain.current?.disconnect();
      gain.current = undefined;
      setUsingGraph(false);
      element.muted = false;
      const stream = element.srcObject;
      void element
        .play()
        .then(() => {
          if (element.srcObject === stream) setBlocked(false);
        })
        .catch(() => {
          if (element.srcObject === stream) setBlocked(true);
        });
    }
  }
  async function connect(v: Target) {
    if (busy || connecting.current) return;
    connecting.current = true;
    try {
      unlock();
    } catch {}
    setBusy(true);
    setError(false);
    setVideoIssue(undefined);
    setTarget(v);
    const token = ++version.current;
    try {
      if (!window.RTCPeerConnection) throw Error();
      // Start playback in the click handler, before microphone and network awaits.
      try {
        const context = new AudioContext();
        output.current = context;
        context.onstatechange = () => {
          if (output.current === context && remote.current && context.state !== "running")
            enablePlayback();
        };
        void context.resume().catch(() => {});
      } catch {
        // Browsers without Web Audio use the native media element.
      }
      let verifiedFormat: Awaited<ReturnType<typeof verifyVideo>> | undefined;
      if (v.video) {
        if (!line?.video) throw Error("video-disabled");
        verifiedFormat = await verifyVideo();
        if (token !== version.current) return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: v.video
          ? { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15 }, facingMode: "user" }
          : false,
      });
      if (token !== version.current) {
        stream.getTracks().forEach((x) => x.stop());
        return;
      }
      let pc: RTCPeerConnection;
      try {
        pc = new RTCPeerConnection();
      } catch (err) {
        stream.getTracks().forEach((track) => track.stop());
        throw err;
      }
      const m = (media.current = {
        pc,
        stream,
        id: undefined as string | undefined,
        video: undefined as Awaited<ReturnType<typeof cameraCall>> | undefined,
      });
      void navigator.mediaDevices.enumerateDevices().then(devices => {
        if (token === version.current) setDevices(devices);
      }).catch(() => console.warn("AstraCalls: device list unavailable"));
      pc.addTrack(stream.getAudioTracks()[0], stream);
      // addTrack already negotiates sendrecv. Bind only the remote audio track.
      pc.ontrack = ({ track }) => {
        const element = audio.current;
        if (!element || media.current !== m || track.kind !== "audio") return;
        const incomingStream = new MediaStream([track]);
        remote.current?.disconnect();
        remote.current = undefined;
        const context = output.current;
        if (context?.state === "running") {
          try {
            const source = context.createMediaStreamSource(incomingStream);
            gain.current?.disconnect();
            const level = context.createGain();
            level.gain.value = element.volume;
            source.connect(level);
            level.connect(context.destination);
            gain.current = level;
            remote.current = source;
          } catch {
            // Fall back to native playback if this stream cannot be routed.
          }
        }
        // Keep the WebRTC sink attached, with only one audible path.
        element.muted = !!remote.current;
        setUsingGraph(!!remote.current);
        element.srcObject = incomingStream;
        if (remote.current) {
          void element.play().catch(() => {});
          setBlocked(context?.state !== "running");
        } else enablePlayback();
      };
      pc.onconnectionstatechange = async () => {
        if (pc.connectionState !== "failed" || media.current !== m) return;
        // A normal remote hangup can close ICE before waChanged arrives.
        await new Promise(resolve => setTimeout(resolve, 350));
        if (media.current !== m || pc.connectionState !== "failed") return;
        if (m.id) await reload();
        if (media.current !== m || pc.connectionState !== "failed") return;
        setError(true);
        hangup();
      };
      if (token !== version.current) return;
      if (v.video) {
        m.video = await cameraCall(pc, stream, () => {
          if (media.current === m) {
            setVideoIssue(t("Видео или запись прерваны. Позвоните повторно или выберите аудио.", "Video or recording interrupted. Call again or choose audio."));
            void hangup();
          }
        }, output.current, () => {
          if (media.current === m) setRemoteReady(true);
        }, verifiedFormat);
        if (token !== version.current) {
          m.video.stop();
          return;
        }
        setScreen(m.video.screens);
      }
      // Gather candidates while the server reserves the call. It accepts one complete SDP.
      const offerReady = prepareOffer(pc).catch(() => false);
      const { data } = v.id
        ? await post("calls/" + v.id + "/accept")
        : await http.post(
            root + "calls",
            { phone: v.phone, video: !!v.video },
            { headers: { "Idempotency-Key": crypto.randomUUID() } },
          );
      ++request.current;
      m.id = data.id;
      if (v.id) stopNotice(v.id);
      if (token !== version.current) {
        await post("calls/" + data.id + "/end");
        return;
      }
      if (!(await offerReady)) throw Error("Local offer failed");
      if (token !== version.current) return;
      const response = await post("calls/" + data.id + "/offer", {
        ticket: data.ticket,
        sdp: pc.localDescription?.sdp,
      });
      if (token !== version.current) return;
      if (m.video && !response.data.upload) throw Error("video-recording");
      await pc.setRemoteDescription({
        type: "answer",
        sdp: response.data.answer,
      });
      if (token !== version.current) return;
      m.video?.start(data.id, response.data.upload);
      void reload();
    } catch (err) {
      if (token === version.current) {
        console.warn("AstraCalls: connection failed", err instanceof DOMException ? err.name : "signalling");
        if (v.video) {
          const capability = videoCapability();
          const message = err instanceof Error && err.message === "video-codec-timeout"
            ? t("Браузер не ответил при проверке H.264. Повторите вызов или выберите аудио.", "H.264 check timed out. Retry or choose audio.")
            : err instanceof Error && err.message === "video-codec"
            ? t("Браузер не поддерживает H.264. Выберите аудио.", "H.264 is unavailable. Choose audio.")
            : !capability.transport
            ? t("Браузер не поддерживает видеосвязь.", "Video calling is not supported by this browser.")
            : !capability.recording
              ? t("Браузер не поддерживает обязательную запись видео.", "Required video recording is not supported by this browser.")
              : t("Не удалось подключить видео. Проверьте камеру, микрофон и сеть.", "Video failed to connect. Check camera, microphone and network.");
          setVideoIssue(message);
        } else setError(true);
        if (media.current?.id) void hangup();
        else {
          cleanup();
          if (v.video && !v.id) setTarget(v);
        }
      }
    }
  }
  function toggleCamera() {
    const track = media.current?.stream.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCameraOff(!track.enabled);
    media.current?.video?.requestKeyframe();
  }
  const cameras = devices.filter(d => d.kind === "videoinput" && d.deviceId);
  const microphones = devices.filter(d => d.kind === "audioinput" && d.deviceId);
  const speakers = devices.filter(d => d.kind === "audiooutput");
  async function switchCamera() {
    const m = media.current, video = m?.video;
    if (!m || !video || switchingCamera) return;
    const old = m.stream.getVideoTracks()[0];
    const oldSettings = old.getSettings();
    const alternate = cameras.find(d => d.deviceId !== oldSettings.deviceId);
    const facing = oldSettings.facingMode;
    if (!alternate && !facing) return;
    setSwitchingCamera(true);
    let next: MediaStreamTrack | undefined;
    try {
      const capture = (video: MediaTrackConstraints) =>
        navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15 }, ...video },
        }).then(stream => stream.getVideoTracks()[0]);
      if (facing === "user" || facing === "environment") {
        try {
          next = await capture({ facingMode: { exact: facing === "user" ? "environment" : "user" } });
        } catch {
          if (!alternate) throw new Error("No alternate camera");
          next = await capture({ deviceId: { exact: alternate.deviceId } });
        }
      } else if (alternate) next = await capture({ deviceId: { exact: alternate.deviceId } });
      if (!next) throw new Error("No camera track");
      if (media.current !== m) { next.stop(); return; }
      next.enabled = old.enabled;
      await video.camera(next);
      if (media.current !== m) { next.stop(); return; }
      m.stream.removeTrack(old);
      m.stream.addTrack(next);
      old.stop();
    } catch {
      next?.stop();
      if (media.current === m) {
        await video.camera(old).catch(() => {});
        setVideoIssue(t("Не удалось переключить камеру.", "Could not switch camera."));
      }
    } finally { if (media.current === m) setSwitchingCamera(false); }
  }
  async function chooseMicrophone(id: string) {
    const m = media.current;
    if (!m) return;
    let next: MediaStreamTrack | undefined;
    try {
      next = (await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: id } } })).getAudioTracks()[0];
      const old = m.stream.getAudioTracks()[0];
      if (media.current !== m) { next.stop(); return; }
      next.enabled = old.enabled;
      const sender = m.pc.getSenders().find(x => x.track === old);
      if (!sender) throw new Error("No audio sender");
      await sender.replaceTrack(next);
      if (media.current !== m) { next.stop(); return; }
      m.stream.removeTrack(old);
      m.stream.addTrack(next);
      m.video?.microphone(next);
      old.stop();
    } catch {
      next?.stop();
      if (media.current === m)
        setVideoIssue(t("Не удалось переключить микрофон.", "Could not switch microphone."));
    }
  }
  // The existing audio graph has one audible output. Only show an output
  // selector when the API actually supports routing that same sink.
  // A suspended graph may switch to native audio while the menu is open.
  // Re-render eligibility when the route changes and read the live refs
  // again at selection time, not the sink captured by a previous render.
  const sink = (usingGraph ? output.current : audio.current) as
    | { setSinkId?: (id: string) => Promise<void> }
    | null;
  const outputPicker = navigatorSafeDevices();
  async function chooseSpeaker(id: string) {
    const current = (remote.current ? output.current : audio.current) as typeof sink;
    try { await current?.setSinkId?.(id); }
    catch { setVideoIssue(t("Не удалось переключить звук.", "Could not switch audio output.")); }
  }
  async function toggleWindow() {
    if (callWindow.surface) {
      callWindow.close();
      return;
    }
    if (mini) {
      setMini(false);
      return;
    }
    const token = version.current;
    if (!(await callWindow.open()) && token === version.current) setMini(true);
  }
  const seconds = active?.answeredAt
    ? Math.max(0, Math.floor((now - Date.parse(active.answeredAt)) / 1000))
    : 0;
  const label = active?.answeredAt
    ? String(Math.floor(seconds / 60)).padStart(2, "0") +
      ":" +
      String(seconds % 60).padStart(2, "0")
    : incoming
      ? t("Входящий", "Incoming")
      : busy
        ? ringingOut
          ? t("Вызов…", "Calling…")
          : t("Соединение…", "Connecting…")
        : t("Вызов", "Call");
  const panel = view ? (
    <CallPanel
      t={t} name={displayName || view.phone} phone={displayName ? view.phone : undefined}
      avatar={photo} label={label} incoming={!!incoming} ringingOut={ringingOut}
      video={!!view.video} active={busy || !!active} mini={mini && !callWindow.surface}
      inPip={!!callWindow.surface} screens={screen} remoteReady={remoteReady} swapped={swapped}
      switchViews={() => setSwapped(swapped => !swapped)}
      rotateRemote={() => media.current?.video?.rotatePeer()}
      cameraOff={cameraOff} switchingCamera={switchingCamera}
      cameraSwitch={!!screen && cameras.length > 1}
      hasMedia={!!media.current} muted={muted} blocked={blocked} videoIssue={videoIssue}
      notice={view.video && !busy && !canVideo()
        ? incoming
          ? t("Для ответа на видео откройте CRM в браузере с H.264 и записью.", "To answer video, open CRM in a browser with H.264 and recording support.")
          : t("Для видео нужен браузер с H.264 и поддержкой записи. Можно использовать аудиозвонок.", "Video needs H.264 and recording support. Audio calling is available.")
        : undefined}
      canAnswer={line?.state === "ready" && line.dial !== false &&
        (!view.video || !!line.video && canVideo())}
      output={{
        volume,
        changeVolume: value => {
          setVolume(value);
          if (audio.current) audio.current.volume = value / 100;
          if (gain.current) gain.current.gain.value = value / 100;
          enablePlayback();
        },
        microphones, speakers, canChooseOutput: !!sink?.setSinkId && (speakers.length > 1 || !!outputPicker?.selectAudioOutput),
        chooseMicrophone: id => { void chooseMicrophone(id); },
        chooseSpeaker: id => { void chooseSpeaker(id); },
        selectSpeaker: outputPicker?.selectAudioOutput ? () => {
          void outputPicker.selectAudioOutput?.().then(device => chooseSpeaker(device.deviceId)).catch(() => {});
        } : undefined,
      }}
      toggleWindow={() => { void toggleWindow(); }} toggleCamera={toggleCamera}
      toggleMicrophone={() => {
        if (!media.current) return;
        media.current.stream.getAudioTracks().forEach(track => { track.enabled = muted; });
        setMuted(!muted);
      }}
      switchCamera={() => { void switchCamera(); }} playSound={enablePlayback}
      answer={() => { void connect(view); }}
      audioFallback={view.video && !incoming && !busy ? () => { setVideoIssue(undefined); void connect({ ...view, video: false }); } : undefined}
      cancel={() => { cleanup(); if (incoming) void finish(incoming.id, "decline"); }}
      end={hangup}
    />
  ) : null;
  return (
    <ctx.Provider
      value={{
        line,
        active,
        dial: (v) => {
          if (busy || connecting.current || owned || incoming) return;
          setVideoIssue(undefined);
          void connect(v);
        },
        reload,
      }}
    >
      {children}
      <audio ref={audio} autoPlay />
      {videoIssue && !view && (
        <Button className="fixed top-4 left-1/2 z-[120] max-w-[90vw] -translate-x-1/2 whitespace-normal" onClick={() => setVideoIssue(undefined)}>{videoIssue} ×</Button>
      )}
      {error && (
        <Button
          className="fixed top-4 left-1/2 z-[120] -translate-x-1/2"
          onClick={() => setError(false)}
        >
          {t(
            "Сбой звонка. Проверьте микрофон и сеть",
            "Call failed. Check microphone and network",
          )}{" "}
          ×
        </Button>
      )}
      {callWindow.surface ? createPortal(panel, callWindow.surface.root) : panel}
      {ready && user && !view && (
        <CallSetup user={user} storageKey={setupKey} sound={sound} unlock={unlock} push={push} t={t} />
      )}
    </ctx.Provider>
  );
}
export function Dial({
  showLabels,
  name,
  avatar,
  phone,
  close,
}: {
  name?: string;
  avatar?: string | null;
  phone?: string | null;
  close?: () => void;
  showLabels?: boolean;
}) {
  const { line, dial } = usePhone(),
    t = useText(),
    locale = useLocale();
  const admin = useMe().data?.role === "ADMIN";
  if (!line?.enabled || !phone || !/^\+?[\d ()-]{8,24}$/.test(phone))
    return null;
  if (line.dial === false) return null;
  if (line.state !== "ready")
    return admin ? (
      <a href={"/" + locale + "/settings?tab=whatsapp-calls"}>
        {t("Подключить WhatsApp", "Connect WhatsApp")}
      </a>
    ) : null;
  return (
    <>
      {line.video && (
        <Button
          variant="outline"
          title={t("Видеозвонок WhatsApp", "WhatsApp video")}
          onClick={(e) => {
            e.stopPropagation();
            close?.();
            dial({ name, avatar, phone, video: true });
          }}
        >
          <Video />
          {showLabels && t("Видеозвонок WhatsApp", "WhatsApp video")}
        </Button>
      )}
      <Button
        variant="outline"
        title={"WhatsApp · " + line.phone}
        onClick={(e) => {
          e.stopPropagation();
          close?.();
          dial({ name, avatar, phone });
        }}
      >
        <Phone />
        {showLabels ? t("Звонок WhatsApp", "WhatsApp call") : "WhatsApp"}
      </Button>
    </>
  );
}
// Journal rows already identify the original call kind. Confirm that single
// kind once; the global call provider starts the call in the same click.
export function RepeatDial({
  phone, name, avatar, video,
}: Pick<Row, "phone" | "name" | "avatar" | "video">) {
  const { line, dial } = usePhone();
  const t = useText();
  const locale = useLocale();
  const admin = useMe().data?.role === "ADMIN";
  const [open, setOpen] = useState(false);
  const submitted = useRef(false);
  if (!line?.enabled || line.dial === false || !/^\+?[\d ()-]{8,24}$/.test(phone))
    return null;
  if (line.state !== "ready")
    return admin ? (
      <a href={"/" + locale + "/settings?tab=whatsapp-calls"}>
        {t("Подключить WhatsApp", "Connect WhatsApp")}
      </a>
    ) : null;
  const available = !video || !!line.video;
  const label = video ? t("Видеозвонок WhatsApp", "WhatsApp video call") : t("Аудиозвонок WhatsApp", "WhatsApp audio call");
  function change(value: boolean) {
    if (value) submitted.current = false;
    setOpen(value);
  }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          title={label}
          aria-label={label}
          onClick={e => e.stopPropagation()}
        >
          {video ? <Video /> : <Phone />}
          {t("Позвонить", "Call")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>
          {video ? t("Повторить видеозвонок?", "Repeat video call?") : t("Повторить аудиозвонок?", "Repeat voice call?")}
        </DialogTitle>
        <DialogDescription className="break-words">
          {name ? name + " · " + phone : phone}
          {" · WhatsApp"}
          {!available && " · " + t("Видеозвонки сейчас недоступны.", "Video calling is currently unavailable.")}
        </DialogDescription>
        <DialogFooter>
          <Button variant="outline" onClick={() => change(false)}>{t("Отмена", "Cancel")}</Button>
          <Button disabled={!available} onClick={() => {
            if (submitted.current || !available) return;
            submitted.current = true;
            setOpen(false);
            dial({ phone, name, avatar, video });
          }}>
            {video ? <Video /> : <Phone />}
            {t("Позвонить", "Call")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function LineCard() {
  const { line, reload } = usePhone(),
    t = useText(),
    admin = useMe().data?.role === "ADMIN";
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [failedAction, setFailedAction] = useState<"pair" | "disconnect">();
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<"qr" | "phone">("qr");
  const [number, setNumber] = useState("");
  const digits = number.trim().replace(/[ ()-]/g, "");
  const correct =
    /^(?:0?[2579]\d{8}|996[2579]\d{8}|[+][1-9]\d{7,14})$/.test(digits) &&
    (method === "qr" || !digits.startsWith("+") || digits.length >= 11) &&
    (!digits.startsWith("+996") || digits.length === 13);
  const [valid, setValid] = useState<number>();
  useEffect(() => {
    const until = line?.until;
    if (!until) return;
    setValid(until);
    const timer = setTimeout(
      () => setValid(undefined),
      Math.max(0, until - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [line?.until]);
  useEffect(() => {
    if (!line) return;
    if (
      (failedAction === "pair" && !["none", "expired"].includes(line.state)) ||
      (failedAction === "disconnect" &&
        ["none", "closing"].includes(line.state))
    )
      setFailedAction(undefined);
  }, [failedAction, line]);
  useEffect(() => {
    if (line && !["none", "expired", "pairing"].includes(line.state))
      setOpen(false);
  }, [line?.state]);
  if (!admin || (line && !line.enabled))
    return <p>{t("Интеграция недоступна", "Integration unavailable")}</p>;
  if (!line)
    return (
      <Button variant="outline" onClick={reload}>
        {t("Обновить статус", "Refresh status")}
      </Button>
    );
  const pairing = line.state === "pairing";
  const expired = line.state === "expired";
  const start = line.state === "none" || expired;
  const ready = line.state === "ready";
  const byPhone = line.method === "phone";
  const selected = pairing ? (byPhone ? "phone" : "qr") : method;
  const code =
    pairing && valid && valid === line.until ? line.pairingCode : null;
  const qr =
    pairing && line.qr && valid && valid === line.until ? line.qr : null;
  async function action(pair: boolean, switchTo?: "phone" | "qr") {
    if (submitting.current || (pair && (!start || !correct))) return;
    if (
      !pair &&
      !confirm(
        pairing
          ? switchTo
            ? t(
                "Отменить текущую попытку и сменить способ входа?",
                "Cancel this attempt and switch methods?",
              )
            : t("Отменить подключение?", "Cancel pairing?")
          : t(
              "Отключить эту линию WhatsApp?",
              "Disconnect this WhatsApp line?",
            ),
      )
    )
      return;
    submitting.current = true;
    setPending(true);
    setFailedAction(undefined);
    try {
      await post(
        pair ? "pair" : "disconnect",
        pair
          ? { riskAccepted: true, phone: digits, method }
          : { confirmed: true, attempt: pairing ? line?.attempt : undefined },
      );
      if (switchTo) {
        setMethod(switchTo);
        setNumber(line?.expectedPhone || number);
      } else if (!pair) {
        setOpen(false);
        setNumber("");
      }
    } catch {
      setFailedAction(pair ? "pair" : "disconnect");
    } finally {
      await reload();
      submitting.current = false;
      setPending(false);
    }
  }
  return (
    <section className="max-w-3xl rounded-xl border bg-card p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <strong className="text-lg tabular-nums">
          {line.phone ||
            (pairing && line.expectedPhone) ||
            (start ? t("Подключение", "Connect") : "WhatsApp")}
        </strong>
        <span role="status" className="text-sm text-muted-foreground">
          {ready
            ? t("Подключено", "Connected")
            : pairing
              ? byPhone
                ? t("Привязка по номеру", "Linking by phone")
                : t("Ожидаем сканирования", "Waiting for scan")
              : expired
                ? t("Сеанс завершён", "Session expired")
                : line.state === "verifying"
                  ? t("Проверяем номер", "Verifying number")
                  : line.state === "mismatch"
                    ? t("Номер не подтверждён", "Number not verified")
                    : line.state === "offline"
                      ? t("Нет соединения", "Offline")
                      : line.state === "closing"
                        ? t("Отключение", "Disconnecting")
                        : t("Не подключено", "Not connected")}
        </span>
      </div>
      {(start || pairing) && (
        <Dialog open={open} onOpenChange={setOpen}>
          <Button className="mt-4" onClick={() => setOpen(true)}>
            {pairing
              ? t("Продолжить подключение", "Continue linking")
              : t("Авторизоваться", "Sign in")}
          </Button>
          <DialogContent
            showCloseButton={false}
            className="max-w-2xl gap-0 p-0"
            style={{ width: "calc(100% - 2rem)" }}
          >
            <div className="space-y-2 p-4 sm:p-5">
              <DialogTitle>
                {t("Авторизация канала", "Channel authorization")}
              </DialogTitle>
              <DialogDescription className="flex items-center gap-2">
                <Image
                  unoptimized
                  src="/channels/whatsapp.svg"
                  width={22}
                  height={22}
                  alt="WhatsApp"
                />
                {line.expectedPhone || (correct ? digits : "WhatsApp")}
              </DialogDescription>
            </div>
            <Tabs
              className="min-w-0 flex-col gap-0"
              value={selected}
              onValueChange={(v) => {
                if (v !== "qr" && v !== "phone") return;
                if (pairing) void action(false, v);
                else {
                  setMethod(v);
                  setFailedAction(undefined);
                }
              }}
            >
              <TabsList
                variant="line"
                className="w-full justify-start border-b px-2 sm:px-5"
              >
                <TabsTrigger
                  disabled={pending}
                  value="qr"
                  className="text-xs sm:text-sm"
                  style={
                    selected === "qr"
                      ? {
                          color: "var(--primary)",
                          borderBottomColor: "currentColor",
                        }
                      : undefined
                  }
                >
                  {t("Вход по QR-коду", "QR code")}
                </TabsTrigger>
                <TabsTrigger
                  disabled={pending}
                  value="phone"
                  className="text-xs sm:text-sm"
                  style={
                    selected === "phone"
                      ? {
                          color: "var(--primary)",
                          borderBottomColor: "currentColor",
                        }
                      : undefined
                  }
                >
                  {t("Вход по номеру", "Phone number")}
                </TabsTrigger>
              </TabsList>
              <TabsContent value={selected} className="min-w-0 p-4 sm:p-5">
                <div className="space-y-3 rounded-xl bg-muted/50 p-4 text-sm">
                  {start ? (
                    <>
                      <label
                        htmlFor="wa-line-phone"
                        className="text-sm font-medium"
                      >
                        {t("Номер WhatsApp", "WhatsApp number")}
                      </label>
                      <Input
                        id="wa-line-phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="off"
                        placeholder="+996 XXX XXX XXX"
                        maxLength={32}
                        disabled={pending}
                        value={number}
                        onChange={(e) => {
                          setNumber(e.target.value);
                          setFailedAction(undefined);
                        }}
                        aria-invalid={!!number && !correct}
                        aria-describedby="wa-line-help"
                      />
                      <p
                        id="wa-line-help"
                        className="text-sm text-muted-foreground"
                      >
                        {number && !correct
                          ? t(
                              "Проверьте номер. Для другой страны укажите код с +.",
                              "Check the number. Include + and the country code for international numbers.",
                            )
                          : method === "phone"
                            ? t(
                                "Введите номер аккаунта, на котором откроете WhatsApp.",
                                "Enter the number of the WhatsApp account you’ll use.",
                              )
                            : t(
                                "Сканируйте код с этого номера.",
                                "Scan the code with this WhatsApp account.",
                              )}
                      </p>
                      <p className="mt-4 text-sm text-muted-foreground">
                        {t(
                          "Звонки записываются с согласия участников. Хранение — 90 дней.",
                          "Calls are recorded with consent and kept for 90 days.",
                        )}
                      </p>
                      <details className="my-3 text-sm text-muted-foreground">
                        <summary className="cursor-pointer">
                          {t("Условия подключения", "Connection terms")}
                        </summary>
                        <p className="mt-2">
                          {t(
                            "AstraCalls — стороннее связанное устройство с доступом к данным WhatsApp. Возможны отключение и блокировка номера. Запись действует для всей линии.",
                            "AstraCalls is a third-party linked device with access to WhatsApp data. Disconnection or account suspension is possible. Recording applies to the entire line.",
                          )}
                        </p>
                      </details>
                      <Button
                        disabled={pending || !correct}
                        onClick={() => action(true)}
                      >
                        {pending
                          ? t("Подключаем…", "Connecting…")
                          : method === "phone"
                            ? t("Принять и получить код", "Accept and get code")
                            : expired
                              ? t("Получить новый QR-код", "Get a new QR code")
                              : t(
                                  "Принять и показать QR-код",
                                  "Accept and show QR code",
                                )}
                      </Button>
                    </>
                  ) : (
                    <>
                      <h3 className="font-semibold">
                        {byPhone
                          ? t(
                              "Введите код из 8 символов в WhatsApp на телефоне",
                              "Enter the 8-character code in WhatsApp on your phone",
                            )
                          : t(
                              "Отсканируйте QR-код в WhatsApp",
                              "Scan the QR code in WhatsApp",
                            )}
                      </h3>
                      <p>
                        {t(
                          "Подключаем аккаунт WhatsApp",
                          "Linking WhatsApp account",
                        )}{" "}
                        <strong>{line.expectedPhone}</strong>
                      </p>
                      {byPhone ? (
                        <div
                          role="status"
                          className="rounded-lg bg-background p-2 text-center"
                        >
                          {code ? (
                            <strong
                              dir="ltr"
                              className="font-mono text-2xl tracking-widest"
                            >
                              {code.slice(0, 4)} – {code.slice(4)}
                            </strong>
                          ) : line.codePending ? (
                            t("Получаем код…", "Getting code…")
                          ) : (
                            t(
                              "Код недоступен. Отмените подключение и запросите новый код.",
                              "Code unavailable. Cancel pairing and request a new code.",
                            )
                          )}
                        </div>
                      ) : (
                        <div
                          className="mx-auto grid w-full place-items-center rounded-xl bg-white text-slate-700"
                          style={{ maxWidth: 240, aspectRatio: "1" }}
                        >
                          {qr ? (
                            <QRCodeSVG
                              value={qr}
                              size={240}
                              style={{
                                width: "100%",
                                height: "auto",
                                maxWidth: 240,
                              }}
                              marginSize={4}
                              title={t("QR-код WhatsApp", "WhatsApp QR code")}
                            />
                          ) : (
                            <span role="status">
                              {t("Обновляем QR-код…", "Refreshing QR code…")}
                            </span>
                          )}
                        </div>
                      )}
                      <ol className="list-decimal space-y-2 pl-5 leading-6">
                        <li>
                          {t(
                            "Откройте WhatsApp на телефоне.",
                            "Open WhatsApp on your phone.",
                          )}
                        </li>
                        <li>
                          {t(
                            "Откройте меню на Android или «Настройки» на iPhone → «Связанные устройства» → «Привязка устройства».",
                            "Tap ⋮ on Android or Settings on iPhone → Linked devices → Link a device.",
                          )}
                        </li>
                        <li>
                          {byPhone
                            ? t(
                                "Выберите «Привязать по номеру телефона» и введите код выше.",
                                "Choose Link with phone number instead and enter the code above.",
                              )
                            : t(
                                "Наведите камеру на QR-код выше.",
                                "Point your camera at the QR code above.",
                              )}
                        </li>
                      </ol>
                      <p className="rounded-lg border-l-4 border-primary bg-background p-3 text-muted-foreground">
                        {t(
                          "Никому не передавайте код. Он открывает доступ к вашему WhatsApp.",
                          "Never share the code. It gives access to your WhatsApp account.",
                        )}
                      </p>
                    </>
                  )}
                  {failedAction && (
                    <p className="mt-3 text-sm text-destructive" role="alert">
                      {t(
                        "Не удалось выполнить действие. Повторите попытку.",
                        "Action failed. Please retry.",
                      )}
                    </p>
                  )}
                </div>
              </TabsContent>
            </Tabs>
            <div className="flex justify-end border-t px-4 py-3">
              <Button
                variant="ghost"
                disabled={pending}
                onClick={() => (pairing ? void action(false) : setOpen(false))}
              >
                {t("Отмена", "Cancel")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {ready && (
        <div className="mt-4 space-y-2 border-t pt-4 text-sm">
          <p>
            {line.dial
              ? t("Запись включена · 90 дней", "Recording enabled · 90 days")
              : t("Звонки пока недоступны", "Calls disabled")}
          </p>
          {line.dial && line.testPeer && (
            <div className="flex flex-wrap items-center gap-2">
              <span>
                {t("Тестовый номер", "Test number")} {line.testPeer}
              </span>
              <Dial phone={line.testPeer} />
            </div>
          )}
        </div>
      )}
      {line.state === "mismatch" && (
        <p role="alert" className="mt-3 text-sm">
          {t(
            "Не удалось подтвердить введённый номер. Отключите линию и повторите привязку с нужного аккаунта.",
            "Could not verify the number. Disconnect and link again with the correct account.",
          )}
        </p>
      )}
      {line.state === "offline" && (
        <p className="mt-3 text-sm">
          {t(
            "Проверьте номер и интернет на телефоне. Чтобы сменить привязку, отключите линию.",
            "Check the number and the phone’s connection. Disconnect the line to link it again.",
          )}
        </p>
      )}
      {failedAction && !open && (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {t(
            "Не удалось выполнить действие. Повторите попытку.",
            "Action failed. Please retry.",
          )}
        </p>
      )}
      {line.failed && (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {t("Ошибка сохранения записи", "Recording failed")}
        </p>
      )}
      {!start && !pairing && (
        <Button
          className="mt-4"
          disabled={pending}
          variant="outline"
          onClick={() => action(false)}
        >
          {pairing ? t("Отменить", "Cancel") : t("Отключить", "Disconnect")}
        </Button>
      )}
    </section>
  );
}
