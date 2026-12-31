"use client";

import { useState } from "react";
import { useChatClients } from "@/lib/wazzup-cache";
import { useTranslations } from "next-intl";
import { Plus, X } from "lucide-react";
import { useMe } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export type Client = { name: string; phone: string | null; dealId: string };

export function ClientPicker({
  onClose,
  onPick,
  forward = false,
}: {
  onClose: () => void;
  onPick: (client: Client) => void;
  forward?: boolean;
}) {
  const t = useTranslations("chat.whatsapp");
  const { data: me } = useMe();
  const [query, setQuery] = useState("");
  const clients = useChatClients(me?.tenantId, me?.id);
  const matches = clients.data?.filter(
    (c) => (!forward || c.dealId) && c.phone && (c.name + " " + c.phone).toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent aria-describedby={undefined} className="max-w-sm">
        <DialogTitle>{t(forward ? "forward" : "contact")}</DialogTitle>
        <Input placeholder={t("search")} value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="max-h-[50dvh] overflow-y-auto">
          {clients.isPending && t("preparing")}
          {clients.isError && <Button onClick={() => void clients.refetch()}>{t("retry")}</Button>}
          {matches?.length === 0 && t("noResults")}
          {matches?.map((c) => (
            <button
              key={c.id}
              className="block w-full rounded-xl p-3 text-left hover:bg-muted"
              type="button"
              onClick={() => onPick(c)}
            >
              <span className="block text-sm font-medium">{c.name}</span>
              <span className="text-xs text-muted-foreground">{c.phone}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PollDialog({
  onClose,
  onInsert,
}: {
  onClose: () => void;
  onInsert: (value: string) => void;
}) {
  const t = useTranslations("chat.whatsapp");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const values = options.map((v) => v.trim()).filter(Boolean);
  const valid =
    question.trim() &&
    values.length >= 2 &&
    new Set(values.map((v) => v.toLowerCase())).size === values.length;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent aria-describedby={undefined} className="max-h-[85dvh] max-w-sm overflow-auto">
        <DialogTitle>{t("poll")}</DialogTitle>
        <p className="text-sm text-muted-foreground">{t("pollHint")}</p>
        <Input
          maxLength={200}
          placeholder={t("question")}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        {options.map((value, i) => (
          <div key={i} className="flex items-center gap-1">
            <Input
              maxLength={100}
              placeholder={t("option") + " " + (i + 1)}
              value={value}
              onChange={(e) => setOptions(options.map((v, j) => (j === i ? e.target.value : v)))}
            />
            {options.length > 2 && (
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("discard")}
                onClick={() => setOptions(options.filter((_, j) => j !== i))}
              >
                <X />
              </Button>
            )}
          </div>
        ))}
        {options.length < 12 && (
          <Button variant="outline" onClick={() => setOptions([...options, ""])}>
            <Plus />
            {t("addOption")}
          </Button>
        )}
        <Button
          disabled={!valid}
          onClick={() => onInsert([question.trim(), ...values.map((v, i) => i + 1 + ". " + v)].join("\n"))}
        >
          {t("insert")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
