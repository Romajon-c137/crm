"use client";

import { Fragment, type ReactNode } from "react";
import { CheckCheck, MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import type { Recipient } from "@/services/campaigns.service";

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g).map((part, i) => {
    if (part.length < 3 || part[0] !== part.at(-1)) return part;
    const body = part.slice(1, -1);
    switch (part[0]) {
      case "*": return <strong key={i}>{inline(body)}</strong>;
      case "_": return <em key={i}>{inline(body)}</em>;
      case "~": return <del key={i}>{inline(body)}</del>;
      case "`": return <code key={i} className="rounded bg-black/5 px-1 dark:bg-white/10">{body}</code>;
      default: return part;
    }
  });
}

export function ChatPreview({ text, recipient }: { text: string; recipient?: Recipient }) {
  const t = useTranslations("campaigns");
  const rendered = text.replace(/{{\s*([^{}]+?)\s*}}/g, (match, key: string) => recipient?.values?.[key.trim()] || match);
  return (
    <Card className="overflow-hidden gap-0 py-0 shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{t("preview")}</h2>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <MessageCircle className="size-3.5" /> WhatsApp
        </span>
      </div>
      <div className="flex min-w-0 items-center gap-3 bg-muted/55 px-4 py-3">
        <Avatar className="size-9">
          <AvatarFallback className="bg-primary/10 text-primary">
            {recipient?.name?.trim().slice(0, 1).toUpperCase() || "?"}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{recipient?.name || t("previewRecipient")}</p>
          <p className="text-xs text-muted-foreground">{recipient?.phone ? "+" + recipient.phone : t("previewHint")}</p>
        </div>
      </div>
      <div className="relative isolate flex min-h-28 sm:min-h-44 lg:min-h-52 justify-end bg-[#ecf2f4] px-4 py-5 before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:bg-[url(/whatsapp-wallpaper.png)] before:opacity-25 dark:bg-[#172326] dark:before:opacity-10">
        <div className="h-fit max-h-64 max-w-[95%] overflow-y-auto min-w-20 rounded-xl rounded-tr-sm bg-[#d9f6df] px-3 py-2.5 text-sm text-[#143822] shadow-sm dark:bg-[#254535] dark:text-[#eff9f0]">
          <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
            {rendered ? rendered.split(/(```[\s\S]+?```)/g).map((block, blockIndex) => (
              <Fragment key={blockIndex}>
                {block.startsWith("```") && block.endsWith("```") && block.length > 6
                  ? <code className="rounded bg-black/5 px-1 dark:bg-white/10">{block.slice(3, -3)}</code>
                  : block.split("\n").map((line, i) => (
                    <Fragment key={i}>
                      {i > 0 && "\n"}
                      {line.startsWith("> ")
                        ? <span className="inline-block border-l-2 border-current/40 pl-2">{inline(line.slice(2))}</span>
                        : inline(line.replace(/^[-*] /, "• "))}
                    </Fragment>
                  ))}
              </Fragment>
            )) : <span className="opacity-70">{t("messagePlaceholder")}</span>}
          </div>
          <CheckCheck className="ml-auto mt-1.5 size-3.5 text-[#357c8a] dark:text-[#73cad6]" aria-hidden="true" />
        </div>
      </div>
    </Card>
  );
}
