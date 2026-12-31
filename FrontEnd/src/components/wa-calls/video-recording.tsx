"use client";

import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { AudioLines, Maximize2, Minimize2, RefreshCw, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { VoicePlayer } from "@/components/whatsapp-chat/VoicePlayer";
import { axiosInstance } from "@/lib/api";
import { root, type Row, useText } from "./phone";
import styles from "./video-recording.module.css";

type RecordingCall = Pick<Row, "id" | "name" | "phone" | "files">;
type Kind = "video" | "audio";
type NativeVideo = HTMLVideoElement & {
  webkitSupportsFullscreen?: boolean;
  webkitEnterFullscreen?: () => void;
};

export function VideoRecordingAction({ call, label }: { call: RecordingCall; label?: string }) {
  const t = useText();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Video />
        {label || t("Смотреть запись", "Watch recording")}
      </Button>
      {open && <VideoRecordingDialog call={call} close={() => setOpen(false)} />}
    </>
  );
}

// A WaFile video is one encrypted composite recording of both cameras with
// the mixed audio already included. Do not play another MP3 in parallel.
export function VideoRecordingDialog({ call, close }: { call: RecordingCall; close: () => void }) {
  const t = useText();
  const [kind, setKind] = useState<Kind>("video");
  const [large, setLarge] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [playable, setPlayable] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const videoStatus = call.files.find(f => f.kind === "video")?.status;
  const audioReady = call.files.some(f => f.kind === "audio" && f.status === "ready");
  const ready = kind === "video" ? videoStatus === "ready" : audioReady;
  const processing = videoStatus === "pending" || videoStatus === "processing";

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stage.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  function exitFull() {
    if (document.fullscreenElement === stage.current && document.exitFullscreen)
      void document.exitFullscreen().catch(() => {});
    setLarge(false);
  }
  function changeKind(next: Kind) {
    exitFull();
    setPlayable(false);
    setKind(next);
  }
  function toggleFullscreen() {
    const el = stage.current, player = video.current as NativeVideo | null;
    if (!el || !player || !playable) return;
    if (fullscreen || large) { exitFull(); return; }
    // Native fullscreen is preferable; Safari iPhone exposes fullscreen
    // on the media element instead of on arbitrary HTML elements.
    if (document.fullscreenEnabled && el.requestFullscreen) {
      void el.requestFullscreen().catch(() => setLarge(true));
      return;
    }
    if (player.webkitEnterFullscreen && player.webkitSupportsFullscreen !== false) {
      try { player.webkitEnterFullscreen(); return; } catch {}
    }
    setLarge(true); // browser without either fullscreen API: fill the viewport
  }
  function dismiss() {
    exitFull();
    video.current?.pause();
    close();
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) dismiss(); }}>
      <DialogContent
        className={large ? styles.expanded : styles.dialog}
        showCloseButton
      >
        <div className="pr-8">
          <DialogTitle>{t("Запись видеозвонка", "Video call recording")}</DialogTitle>
          <DialogDescription className="mt-1 break-words">
            {call.name || call.phone}
            {kind === "video" && ready && " · " + t("Обе камеры, один звук", "Both cameras, one audio track")}
            {kind === "audio" && " · " + t("Только аудио", "Audio only")}
          </DialogDescription>
        </div>
        <div ref={stage} className={styles.stage}>
          {ready ? (
            <RecordingMedia
              key={call.id + ":" + kind}
              id={call.id}
              kind={kind}
              videoRef={video}
              onPlayable={setPlayable}
            />
          ) : (
            <div className="grid min-h-28 place-items-center px-2 text-center text-sm text-muted-foreground" role="status">
              {kind === "video" && processing
                ? t("Видеозапись ещё обрабатывается.", "Video recording is still processing.")
                : kind === "video"
                  ? t("Видеозапись недоступна. Видео не сохранено или запись завершилась ошибкой.", "Video recording unavailable. It was either not saved or the recording failed.")
                  : t("Аудиозапись недоступна.", "Audio recording unavailable.")}
            </div>
          )}
          {kind === "video" && ready && (
            <div className={styles.playerFooter}>
              <span className="min-w-0 text-xs text-muted-foreground">
                {t("Слева Deer CRM · справа собеседник", "Deer CRM left · participant right")}
              </span>
              <Button
                size="icon"
                variant="outline"
                disabled={!playable}
                aria-label={fullscreen || large ? t("Выйти из полноэкранного режима", "Exit fullscreen") : t("На весь экран", "Fullscreen")}
                title={fullscreen || large ? t("Выйти из полноэкранного режима", "Exit fullscreen") : t("На весь экран", "Fullscreen")}
                onClick={toggleFullscreen}
                className="shrink-0"
              >
                {fullscreen || large ? <Minimize2 /> : <Maximize2 />}
              </Button>
            </div>
          )}
        </div>
        {audioReady && kind === "video" && (
          <Button variant="outline" onClick={() => changeKind("audio")}>
            <AudioLines />{t("Слушать только аудио", "Play audio only")}
          </Button>
        )}
        {kind === "audio" && (
          <Button variant="outline" onClick={() => changeKind("video")}>
            <Video />{t("Вернуться к видео", "Return to video")}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RecordingMedia({
  id,
  kind,
  videoRef,
  onPlayable,
}: {
  id: string;
  kind: Kind;
  videoRef: RefObject<HTMLVideoElement | null>;
  onPlayable: (value: boolean) => void;
}) {
  const t = useText();
  const [src, setSrc] = useState<string>();
  const [problem, setProblem] = useState<"fetch" | "format">();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    setSrc(undefined);
    setProblem(undefined);
    onPlayable(false);
    // Use the workspace-aware axios client: a native unauthenticated video
    // URL cannot send the CRM's active workspace header.
    void axiosInstance.get<Blob>(root + "calls/" + id + "/recordings/" + kind, {
      responseType: "blob", signal: controller.signal, timeout: 120000,
    }).then(({ data }) => {
      if (controller.signal.aborted) return;
      if (!data.size || !data.type.startsWith(kind + "/")) throw new Error("Recording MIME");
      if (kind === "video" && !document.createElement("video").canPlayType(data.type)) {
        setProblem("format");
        return;
      }
      url = URL.createObjectURL(data);
      setSrc(url);
    }).catch(() => {
      if (!controller.signal.aborted) setProblem("fetch");
    });
    return () => {
      controller.abort();
      videoRef.current?.pause();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, kind, attempt, onPlayable, videoRef]);
  if (problem) return (
    <div className="flex min-h-28 flex-col items-center justify-center gap-2 p-2 text-center">
      <p className="text-sm text-muted-foreground" role="status">
        {problem === "format"
          ? t("Браузер не может воспроизвести формат этой записи.", "This browser cannot play the recording format.")
          : t("Не удалось открыть запись. Попробуйте ещё раз.", "Could not open the recording. Try again.")}
      </p>
      {problem === "fetch" && <Button variant="outline" onClick={() => retry(n => n + 1)}>
        <RefreshCw />{t("Повторить", "Retry")}
      </Button>}
    </div>
  );
  if (!src) return (
    <div className="flex min-h-28 items-center justify-center gap-2 p-2 text-sm text-muted-foreground" role="status">
      <RefreshCw className="size-4 animate-spin" />{t("Загрузка записи…", "Loading recording…")}
    </div>
  );
  return kind === "video" ? (
    <video
      ref={videoRef}
      className={styles.video}
      src={src}
      controls
      playsInline
      autoPlay
      preload="metadata"
      aria-label={t("Видеозапись обоих участников", "Video of both participants")}
      onLoadedMetadata={e => {
        if (e.currentTarget.videoWidth <= 0 || e.currentTarget.videoHeight <= 0) {
          setProblem("format");
          onPlayable(false);
          return;
        }
        onPlayable(true);
      }}
      onError={() => { setProblem("format"); onPlayable(false); }}
    />
  ) : (
    <div className="grid min-h-28 place-items-center p-2">
      <VoicePlayer src={src} autoPlay />
    </div>
  );
}
