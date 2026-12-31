"use client";

import { useApiError } from "@/hooks/useApiError";

import { memo, useEffect, useRef, useState } from "react";
import {
  Camera,
  ChartNoAxesColumn,
  ContactRound,
  FileText,
  ImagePlus,
  Loader2,
  MapPin,
  Mic,
  Paperclip,
  Send,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { isPhoneViewport } from "@/lib/viewport";
import { VoiceRecorder } from "./VoiceRecorder";
import { ClientPicker, PollDialog } from "./ShareDialog";
import type { WazzupMessage } from "./types";

const drafts = new Map<string, string>();
const emojis = Array.from(
  "😀😃😄😁😅😂🤣😊😉😍😘😎🤗🤔😢😭😡🥳😇🙃🙌👏👍👎👌🙏🤝💪👋💚❤🔥🎉💯✅📍📞⭐☕💐🚚📦💰🕐🔔🎁🚀💬",
);
const circle =
  "grid size-11 shrink-0 place-items-center rounded-full bg-[#2754AE] text-white transition hover:bg-[#1E438D] active:scale-95 disabled:opacity-60";
const icon =
  "grid size-10 shrink-0 place-items-center rounded-full text-[#58708F] transition hover:bg-[#E8F0FF] hover:text-[#2754AE]";
const accepted =
  "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,audio/mpeg,audio/ogg,audio/mp4,application/pdf";

interface ComposerProps {
  draftKey: string;
  onSend: (text: string) => void;
  onFile: (file: File, voice: boolean) => Promise<void>;
  quote?: WazzupMessage;
  clearQuote: () => void;
}

const Preview = memo(function Preview({ file }: { file: File }) {
  function bind(el: HTMLMediaElement | HTMLDivElement | null) {
    if (!el) return;
    const url = URL.createObjectURL(file);
    if (el instanceof HTMLMediaElement) el.src = url;
    else el.style.backgroundImage = "url(" + url + ")";
    return () => URL.revokeObjectURL(url);
  }
  if (file.type.startsWith("audio/")) return <audio controls ref={bind} className="h-10 w-full" />;
  if (file.type.startsWith("video/"))
    return <video controls ref={bind} className="max-h-40 w-full rounded-lg" />;
  if (file.type.startsWith("image/"))
    return (
      <div
        role="img"
        aria-label={file.name}
        ref={bind}
        className="h-32 rounded-lg bg-contain bg-center bg-no-repeat"
      />
    );
  return (
    <span className="block truncate text-sm">
      <FileText className="mr-1 inline" size={18} />
      {file.name}
    </span>
  );
});

export function Composer({ draftKey, onSend, onFile, quote, clearQuote }: ComposerProps) {
  const t = useTranslations("chat.whatsapp");
  const apiError = useApiError();
  const [text, setText] = useState(() => drafts.get(draftKey) ?? "");
  const [panel, setPanel] = useState<"attach" | "emoji" | "contact" | "poll" | null>(null);
  const [recording, setRecording] = useState(false);
  const [upload, setUpload] = useState<{ file: File; voice: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (quote?.messageId) input.current?.focus();
  }, [quote?.messageId]);
  const picker = useRef<HTMLInputElement>(null);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  function update(value: string) {
    setText(value);
    if (value) drafts.set(draftKey, value);
    else drafts.delete(draftKey);
  }
  function insert(value: string, emoji = false) {
    setPanel(null);
    const current = drafts.get(draftKey) ?? "";
    const from = emoji ? (input.current?.selectionStart ?? current.length) : current.length;
    const to = emoji ? (input.current?.selectionEnd ?? from) : from;
    const addition = (!emoji && current ? "\n" : "") + value;
    const next = current.slice(0, from) + addition + current.slice(to);
    if (next.length > 4096) {
      toast.error(t("tooLong"));
      return;
    }
    update(next);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(from + addition.length, from + addition.length);
    });
  }
  function locate() {
    setPanel(null);
    if (!navigator.geolocation) {
      toast.error(t("locationError"));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!alive.current) return;
        setLocating(false);
        insert(
          "📍 https://maps.google.com/?q=" + coords.latitude.toFixed(6) + "," + coords.longitude.toFixed(6),
        );
      },
      () => {
        if (alive.current) {
          setLocating(false);
          toast.error(t("locationError"));
        }
      },
      { timeout: 12000 },
    );
  }
  function pick(source: string) {
    setPanel(null);
    const el = picker.current;
    if (!el) return;
    el.accept =
      source === "camera"
        ? "image/jpeg,image/png"
        : source === "gallery"
          ? "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
          : accepted;
    if (source === "camera") el.setAttribute("capture", "environment");
    else el.removeAttribute("capture");
    el.click();
  }
  function preview(file: File, voice = false) {
    setRecording(false);
    setPanel(null);
    if (!file.size || file.size > 10 * 1024 * 1024 || (!voice && !accepted.split(",").includes(file.type))) {
      toast.error(t("invalidFile"));
      return;
    }
    setUpload({ file, voice });
  }
  async function sendUpload() {
    if (!upload || busy) return;
    setBusy(true);
    try {
      await onFile(upload.file, upload.voice);
      setUpload(null);
    } catch (error) {
      toast.error(apiError(error, t("uploadError")));
    } finally {
      setBusy(false);
    }
  }
  function submit() {
    if (!text.trim()) return;
    onSend(text.trim());
    update("");
  }
  const items = [
    ["camera", Camera, "bg-pink-600", () => pick("camera")],
    ["gallery", ImagePlus, "bg-blue-600", () => pick("gallery")],
    ["file", FileText, "bg-violet-600", () => pick("file")],
    ["location", MapPin, "bg-emerald-600", locate],
    ["contact", ContactRound, "bg-sky-600", () => setPanel("contact")],
    ["poll", ChartNoAxesColumn, "bg-amber-600", () => setPanel("poll")],
  ] as const;
  return (
    <div className="relative shrink-0 border-t border-[#DCE7F5] bg-[#F8FBFF] p-2 text-[#1A1A18]">
      {quote && (
        <div className="mb-2 flex items-center gap-2 rounded-lg border-l-4 border-[#2754AE] bg-[#E8F0FF]/80 px-3 py-1">
          <span className="min-w-0 flex-1">
            <span className="text-xs font-semibold text-[#2754AE]">{t("reply")}</span>
            <span className="block truncate text-sm">
              {quote.text || t(quote.type === "voice" || quote.type === "audio" ? "voice" : "attachment")}
            </span>
          </span>
          <button
            type="button"
            disabled={busy}
            aria-label={t("cancel")}
            onClick={clearQuote}
            className={icon}
          >
            <X size={17} />
          </button>
        </div>
      )}
      <input
        hidden
        type="file"
        ref={picker}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) preview(file);
          e.target.value = "";
        }}
      />
      {panel === "contact" && (
        <ClientPicker onClose={() => setPanel(null)} onPick={(c) => insert(c.name + "\n" + c.phone)} />
      )}
      {panel === "poll" && <PollDialog onClose={() => setPanel(null)} onInsert={insert} />}
      {recording ? (
        <VoiceRecorder onCancel={() => setRecording(false)} onReady={(file) => preview(file, true)} />
      ) : upload ? (
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={icon}
            aria-label={t("discard")}
            onClick={() => setUpload(null)}
            disabled={busy}
          >
            <Trash2 size={19} />
          </button>
          <div className="min-w-0 flex-1">
            <Preview file={upload.file} />
          </div>
          <button
            type="button"
            className={circle}
            onClick={() => void sendUpload()}
            disabled={busy}
            aria-label={t(upload.voice ? "sendVoice" : "send")}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Send size={20} />}
          </button>
        </div>
      ) : (
        <div className="flex items-end gap-1.5">
          <div className="flex min-w-0 flex-1 items-end rounded-[23px] border border-[#DCE7F5] bg-white focus-within:border-[#2754AE]">
            <Popover open={panel === "emoji"} onOpenChange={(open) => setPanel(open ? "emoji" : null)}>
              <PopoverTrigger asChild>
                <button type="button" className={icon + " mb-0.5"} title={t("emoji")} aria-label={t("emoji")}>
                  <Smile size={22} />
                </button>
              </PopoverTrigger>
              <PopoverContent
                side="top"
                align="start"
                onCloseAutoFocus={(e) => e.preventDefault()}
                className="grid max-h-[45dvh] grid-cols-6 gap-0.5 overflow-auto rounded-2xl bg-white p-2 text-[#1A1A18]"
              >
                {emojis.map((e) => (
                  <button
                    key={e}
                    type="button"
                    className="h-10 rounded-md text-xl hover:bg-[#E8F0FF]"
                    onClick={() => insert(e, true)}
                  >
                    {e}
                  </button>
                ))}
              </PopoverContent>
            </Popover>
            <Textarea
              ref={input}
              rows={1}
              maxLength={4096}
              value={text}
              onChange={(e) => update(e.target.value)}
              placeholder={t("placeholder")}
              aria-label={t("placeholder")}
              onPaste={(e) => {
                const file = e.clipboardData.files[0];
                if (file) {
                  e.preventDefault();
                  preview(file);
                }
              }}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === "Enter" && !e.shiftKey && !isPhoneViewport()) {
                  e.preventDefault();
                  submit();
                }
              }}
              className="field-sizing-content max-h-32 min-h-11 min-w-0 flex-1 resize-none rounded-none border-0 bg-transparent! px-0 py-2.5 text-[#1A1A18] caret-[#2754AE] shadow-none placeholder:text-[#58708F] focus-visible:ring-0 md:text-[15px]"
            />
            <Popover
              open={panel === "attach"}
              onOpenChange={(open) => setPanel((old) => (open ? "attach" : old === "attach" ? null : old))}
            >
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={icon + " mb-0.5"}
                  disabled={locating}
                  title={t("attach")}
                  aria-label={t("attach")}
                >
                  {locating ? <Loader2 className="animate-spin" /> : <Paperclip size={21} />}
                </button>
              </PopoverTrigger>
              <PopoverContent
                side="top"
                align="end"
                className="grid max-h-[55dvh] grid-cols-3 gap-y-3 overflow-auto rounded-2xl bg-white p-3 text-[#1A1A18]"
              >
                {items.map(([label, Icon, color, action]) => (
                  <button
                    type="button"
                    key={label}
                    className="flex flex-col items-center gap-1 rounded-lg py-1 text-xs hover:bg-[#E8F0FF]"
                    onClick={action}
                  >
                    <span className={"grid size-11 place-items-center rounded-full text-white " + color}>
                      <Icon size={22} />
                    </span>
                    {t(label)}
                  </button>
                ))}
              </PopoverContent>
            </Popover>
          </div>
          <button
            type="button"
            className={circle}
            title={t(text.trim() ? "send" : "record")}
            aria-label={t(text.trim() ? "send" : "record")}
            onClick={() => {
              if (text.trim()) submit();
              else {
                setPanel(null);
                setRecording(true);
              }
            }}
          >
            {text.trim() ? <Send size={20} /> : <Mic size={22} />}
          </button>
        </div>
      )}
    </div>
  );
}
