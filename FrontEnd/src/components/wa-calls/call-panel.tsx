"use client";

import { useCallback, useState, type ReactNode } from "react";
import {
  ArrowLeftRight, AudioLines, CameraOff, ChevronDown, Maximize2, Mic, MicOff, Minimize2,
  MoreHorizontal, Phone, PhoneOff, RotateCw, SwitchCamera, Video, Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChatAvatar } from "@/components/whatsapp-chat/ChatAvatar";
import styles from "./call-panel.module.css";

type Text = (ru: string, en: string) => string;
type Screens = { local: HTMLCanvasElement; remote: HTMLCanvasElement };
type DeviceChoice = {
  volume: number;
  changeVolume: (value: number) => void;
  microphones: MediaDeviceInfo[];
  speakers: MediaDeviceInfo[];
  canChooseOutput: boolean;
  chooseMicrophone: (id: string) => void;
  chooseSpeaker: (id: string) => void;
  selectSpeaker?: () => void;
};
type Props = {
  t: Text;
  name: string;
  phone?: string;
  avatar?: string | null;
  label: string;
  video: boolean;
  active: boolean;
  incoming: boolean;
  ringingOut: boolean;
  inPip: boolean;
  mini: boolean;
  screens?: Screens;
  remoteReady: boolean;
  swapped: boolean;
  switchViews: () => void;
  rotateRemote: () => void;
  cameraOff: boolean;
  cameraSwitch: boolean;
  switchingCamera: boolean;
  hasMedia: boolean;
  muted: boolean;
  blocked: boolean;
  videoIssue?: string;
  notice?: string;
  canAnswer: boolean;
  output: DeviceChoice;
  toggleWindow: () => void;
  toggleCamera: () => void;
  toggleMicrophone: () => void;
  switchCamera: () => void;
  playSound: () => void;
  answer: () => void;
  audioFallback?: () => void;
  cancel: () => void;
  end: () => void;
};

function Frame({ canvas, primary, flipped, ready, t, onSwap, placeholder }: {
  canvas: HTMLCanvasElement;
  primary: boolean;
  flipped: boolean;
  ready: boolean;
  t: Text;
  onSwap: () => void;
  placeholder: ReactNode;
}) {
  const attach = useCallback((node: HTMLSpanElement | null) => {
    if (node && canvas.parentNode !== node) node.replaceChildren(canvas);
  }, [canvas]);
  return (
    <button
      type="button"
      aria-label={t("Поменять видео местами", "Swap video views")}
      className={primary ? styles.mainFrame : styles.smallFrame}
      onClick={onSwap}
    >
      <span ref={attach} className={styles.feed} data-flipped={flipped} hidden={!ready} />
      {!ready && placeholder}
    </button>
  );
}

export function CallPanel(p: Props) {
  const { t } = p;
  const [menu, setMenu] = useState<"settings" | "output">();
  const av = <ChatAvatar className={styles.avatar} src={p.avatar} />;
  const localPlaceholder = <CameraOff className={styles.camPlaceholder} aria-hidden />;
  const control = (label: string, icon: ReactNode, onClick: () => void, extra?: {
    active?: boolean; danger?: boolean; disabled?: boolean;
  }) => (
    <Button
      type="button"
      variant={extra?.danger ? "destructive" : "ghost"}
      size="icon"
      aria-label={label}
      title={label}
      aria-pressed={extra?.active}
      disabled={extra?.disabled}
      data-on={extra?.active}
      data-end={extra?.danger}
      className={styles.control}
      onClick={onClick}
    >
      {icon}
    </Button>
  );
  const hasSettings = !!p.screens || p.output.microphones.length > 1 || p.blocked || p.cameraSwitch;
  return (
    <section
      role="dialog"
      aria-label="WhatsApp"
      data-surface={p.inPip ? "pip" : p.mini ? "mini" : "main"}
      data-mode={p.video ? "video" : "audio"}
      className={styles.panel}
    >
      <header className={styles.header}>
        <div className={styles.headAction}>
          {p.active && control(
            p.inPip || p.mini ? t("Вернуть звонок", "Return to call") : t("Свернуть звонок", "Minimize call"),
            p.inPip || p.mini ? <Maximize2 /> : <Minimize2 />,
            p.toggleWindow,
          )}
        </div>
        <div className={styles.identity}>
          <strong>{p.name}</strong>
          {p.phone && !p.active && <small>{p.phone}</small>}
          <span className={styles.timer}>{p.label}</span>
          {p.video && !p.mini && <small className={styles.record} aria-label={t("Видеозвонок с записью", "Recorded video call")}>
            <i aria-hidden />{t("Запись", "Recording")}
          </small>}
        </div>
        <div className={styles.headAction}>
          {p.mini && control(t("Завершить", "End"), <PhoneOff />, p.end, { danger: true })}
        </div>
      </header>

      {!p.mini && (
        <>
          <div className={styles.stage} data-media={!!p.screens}>
            {p.screens ? (
              <>
                <Frame
                  canvas={p.swapped ? p.screens.local : p.screens.remote}
                  primary flipped={p.swapped}
                  ready={p.swapped ? !p.cameraOff : p.remoteReady}
                  t={t} onSwap={p.switchViews}
                  placeholder={p.swapped ? localPlaceholder : av}
                />
                <div className={styles.preview}>
                  <Frame
                    canvas={p.swapped ? p.screens.remote : p.screens.local}
                    primary={false} flipped={!p.swapped}
                    ready={p.swapped ? p.remoteReady : !p.cameraOff}
                    t={t} onSwap={p.switchViews}
                    placeholder={p.swapped ? av : localPlaceholder}
                  />
                  {!p.swapped && p.cameraSwitch && control(t("Сменить камеру", "Switch camera"),
                    <SwitchCamera />, p.switchCamera, { disabled: p.switchingCamera })}
                </div>
              </>
            ) : (
              <div className={styles.placeholder} data-ringing={p.incoming || p.ringingOut}>
                {av}
              </div>
            )}
          </div>
          <footer className={styles.footer}>
            {p.videoIssue && <p role="alert" className={styles.notice}>{p.videoIssue}</p>}
            {p.notice && <p role="status" className={styles.notice}>{p.notice}</p>}
            {p.blocked && <Button size="sm" onClick={p.playSound}>{t("Включить звук", "Play sound")}</Button>}
            {p.active ? (
              <>
                {menu && (
                  <div className={styles.menu}>
                    {menu === "settings" && (
                      <>
                        {p.screens && <Button variant="ghost" size="sm" onClick={() => { p.switchViews(); setMenu(undefined); }}><ArrowLeftRight />{t("Поменять видео местами", "Swap video views")}</Button>}
                        {p.remoteReady && <Button variant="ghost" size="sm" onClick={() => { p.rotateRemote(); setMenu(undefined); }}><RotateCw />{t("Повернуть видео собеседника", "Rotate remote video")}</Button>}
                        {p.output.microphones.length > 1 && (
                          <label>
                            {t("Вход микрофона", "Microphone input")}
                            <select defaultValue="" onChange={e => { if (e.target.value) p.output.chooseMicrophone(e.target.value); }}>
                              <option value="" disabled>{t("Выбрать", "Select")}</option>
                              {p.output.microphones.map((d, i) => (
                                <option key={d.deviceId} value={d.deviceId}>{d.label || t("Микрофон ", "Microphone ") + (i + 1)}</option>
                              ))}
                            </select>
                          </label>
                        )}
                        {p.cameraSwitch && <Button variant="ghost" size="sm" onClick={p.switchCamera} disabled={p.switchingCamera}><SwitchCamera />{t("Сменить камеру", "Switch camera")}</Button>}
                        {p.blocked && <Button variant="ghost" size="sm" onClick={p.playSound}><AudioLines />{t("Включить звук", "Play sound")}</Button>}
                      </>
                    )}
                    {menu === "output" && (
                      <label>
                        {t("Громкость", "Volume")} {p.output.volume}%
                        <input type="range" min="0" max="100" value={p.output.volume}
                          aria-label={t("Громкость собеседника", "Call volume")}
                          onChange={e => p.output.changeVolume(Number(e.target.value))} />
                      </label>
                    )}
                    {menu === "output" && p.output.canChooseOutput && (
                      <label>
                        {t("Выход звука", "Audio output")}
                        <select defaultValue="" onChange={e => p.output.chooseSpeaker(e.target.value)}>
                          <option value="">{t("Системный", "System default")}</option>
                          {p.output.speakers.filter(d => d.deviceId && d.deviceId !== "default").map((d, i) => (
                            <option key={d.deviceId} value={d.deviceId}>{d.label || t("Выход ", "Output ") + (i + 1)}</option>
                          ))}
                        </select>
                        {p.output.selectSpeaker && <Button variant="ghost" size="sm" onClick={p.output.selectSpeaker}>{t("Выбрать устройство", "Choose device")}<ChevronDown /></Button>}
                      </label>
                    )}
                  </div>
                )}
                <div className={styles.toolbar} data-call-controls>
                  {hasSettings && control(t("Дополнительно", "More"), <MoreHorizontal />,
                    () => setMenu(menu === "settings" ? undefined : "settings"))}
                  {control(t("Громкость", "Volume"), <Volume2 />,
                    () => setMenu(menu === "output" ? undefined : "output"),
                    { active: menu === "output" })}
                  {p.video && control(t("Камера", "Camera"), p.cameraOff ? <CameraOff /> : <Video />,
                    p.toggleCamera, { active: !p.cameraOff, disabled: !p.screens })}
                  {control(t("Микрофон", "Microphone"), p.muted ? <MicOff /> : <Mic />,
                    p.toggleMicrophone, { active: !p.muted, disabled: !p.hasMedia })}
                  {control(t("Завершить", "End"), <PhoneOff />, p.end, { danger: true })}
                </div>
              </>
            ) : (
              <div className={styles.actions}>
                <Button variant="outline" size="lg" onClick={p.cancel}>
                  {p.incoming && <PhoneOff />}
                  {p.incoming ? t("Пропустить", "Skip") : t("Отмена", "Cancel")}
                </Button>
                {p.audioFallback && <Button variant="outline" size="lg" onClick={p.audioFallback}><Phone />{t("Аудио", "Audio")}</Button>}
                <Button size="lg" disabled={!p.canAnswer} onClick={p.answer}>
                  {p.video ? <Video /> : <Phone />}
                  {p.incoming ? t("Ответить", "Answer") : t("Позвонить", "Call")}
                </Button>
              </div>
            )}
          </footer>
        </>
      )}
    </section>
  );
}
