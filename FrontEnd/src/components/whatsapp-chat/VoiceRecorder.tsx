"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Pause, Play, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";

export function VoiceRecorder({
  onCancel,
  onReady,
}: {
  onCancel: () => void;
  onReady: (file: File) => void;
}) {
  const t = useTranslations("chat.whatsapp");
  const recorder = useRef<MediaRecorder | null>(null);
  const [state, setState] = useState<"starting" | "recording" | "paused" | "stopping">("starting");
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [session] = useState(() => ({ onCancel, onReady, error: t("micError") }));

  useEffect(() => {
    let disposed = false;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let timer: number | undefined;
    const cleanup = () => {
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      if (context && context.state !== "closed") void context.close().catch(() => {});
    };
    const fail = () => {
      cleanup();
      if (disposed) return;
      disposed = true;
      toast.error(session.error);
      session.onCancel();
    };
    async function start() {
      if (disposed) return;
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return fail();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      if (disposed) return cleanup();
      const mimeType = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/mp4"].find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      if (!mimeType) return fail();
      const rec = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      recorder.current = rec;
      const chunks: Blob[] = [];
      rec.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      rec.onerror = fail;
      rec.onstop = () => {
        cleanup();
        if (disposed) return;
        if (!chunks.length) return fail();
        const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm";
        session.onReady(new File(chunks, "voice." + ext, { type: mimeType.split(";")[0] }));
      };
      rec.start(1000);
      setState("recording");
      let meter: AnalyserNode | undefined;
      try {
        context = new AudioContext();
        meter = context.createAnalyser();
        meter.fftSize = 256;
        context.createMediaStreamSource(stream).connect(meter);
      } catch {
        /* Recording works without a level meter. */
      }
      const samples = new Uint8Array(128);
      let elapsed = 0;
      let last = performance.now();
      timer = window.setInterval(() => {
        const now = performance.now();
        if (rec.state === "recording") {
          elapsed += now - last;
          setSeconds(Math.floor(elapsed / 1000));
          meter?.getByteFrequencyData(samples);
          const peak = Math.max(...samples);
          setLevels((values) => [...values.slice(-39), Math.max(3, Math.round(peak / 9))]);
          if (elapsed >= 300000) {
            setState("stopping");
            rec.stop();
          }
        }
        last = now;
      }, 90);
    }
    // Avoid requesting a second microphone stream during React's development remount.
    void Promise.resolve().then(start).catch(fail);
    return () => {
      disposed = true;
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      recorder.current = null;
      cleanup();
    };
  }, [session]);

  const toggle = () => {
    const rec = recorder.current;
    if (rec?.state === "recording") {
      rec.pause();
      setState("paused");
    } else if (rec?.state === "paused") {
      rec.resume();
      setState("recording");
    }
  };
  const active = state === "recording" || state === "paused";
  return (
    <div className="flex h-12 items-center gap-2">
      <button
        type="button"
        aria-label={t("discard")}
        onClick={onCancel}
        className="grid size-10 shrink-0 place-items-center text-red-500"
      >
        <Trash2 size={20} />
      </button>
      {active ? (
        <>
          <span
            className={"size-2 rounded-full bg-red-500 " + (state === "recording" ? "animate-pulse" : "")}
          />
          <span className="text-sm tabular-nums">
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          </span>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-0.5 overflow-hidden" aria-hidden>
            {levels.map((height, i) => (
              <span
                key={i}
                style={{ height }}
                className="w-0.5 shrink-0 rounded-full bg-current opacity-75"
              />
            ))}
          </div>
          <button
            type="button"
            className="grid size-10 shrink-0 place-items-center"
            aria-label={t(state === "paused" ? "resume" : "pause")}
            onClick={toggle}
          >
            {state === "paused" ? <Play /> : <Pause />}
          </button>
          <button
            type="button"
            className="grid size-11 shrink-0 place-items-center rounded-full bg-red-600 text-white"
            aria-label={t("stop")}
            title={t("stop")}
            onClick={() => {
              if (recorder.current?.state === "recording" || recorder.current?.state === "paused") {
                setState("stopping");
                recorder.current.stop();
              }
            }}
          >
            <Square size={17} fill="currentColor" />
          </button>
        </>
      ) : (
        <span className="flex items-center gap-2 text-sm" role="status">
          <Loader2 className="animate-spin" size={16} />
          {t("preparing")}
        </span>
      )}
    </div>
  );
}
