"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Pause, Play } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

const clock = (seconds: number) =>
  Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
let playing: HTMLAudioElement | undefined;

export function VoicePlayer({ src, autoPlay = false }: { src: string; autoPlay?: boolean }) {
  const t = useTranslations("chat.whatsapp");
  const audio = useRef<HTMLAudioElement>(null);
  const [active, setActive] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    const el = audio.current;
    return () => {
      if (el === playing) {
        el?.pause();
        playing = undefined;
      }
    };
  }, [src]);
  function toggle() {
    const el = audio.current;
    if (!el) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    if (playing !== el) playing?.pause();
    playing = el;
    el.playbackRate = speed;
    void el.play().catch(() => toast.error(t("audioError")));
  }
  return (
    <div className="flex w-[260px] max-w-full items-center gap-2 py-1">
      <audio
        ref={audio}
        autoPlay={autoPlay}
        preload="metadata"
        src={src}
        onPlay={(e) => { if (playing !== e.currentTarget) playing?.pause(); playing=e.currentTarget; setActive(true); }}
        onPause={() => setActive(false)}
        onEnded={() => {
          setActive(false);
          setPosition(0);
          playing = undefined;
        }}
        onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
        onDurationChange={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
        }}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={t(active ? "pause" : "play")}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-[#2754AE] text-white transition hover:bg-[#1E438D]"
      >
        {active ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
      </button>
      <div className="min-w-0 flex-1">
        <input
          type="range"
          className="block h-5 w-full cursor-pointer accent-[#2754AE]"
          aria-label={t("position")}
          min={0}
          max={duration || 1}
          step={0.1}
          value={position}
          disabled={!duration}
          onChange={(e) => {
            if (audio.current) audio.current.currentTime = Number(e.target.value);
          }}
        />
        <span className="flex items-center gap-1 text-[11px] tabular-nums opacity-80">
          <Mic size={12} />
          {clock(active || position ? position : Math.round(duration))}
        </span>
      </div>
      <button
        type="button"
        onClick={() => {
          const next = speed === 2 ? 1 : speed + 0.5;
          setSpeed(next);
          if (audio.current) audio.current.playbackRate = next;
        }}
        className="min-w-9 rounded-full bg-[#2754AE]/12 px-1.5 py-1 text-xs font-medium text-[#2754AE] transition hover:bg-[#2754AE]/20"
        aria-label={t("speed")}
      >
        {speed}×
      </button>
    </div>
  );
}
