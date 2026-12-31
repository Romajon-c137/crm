import { ChatAvatar } from "@/components/whatsapp-chat/ChatAvatar";
import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { useMutation, useQuery } from "@tanstack/react-query";
import { axiosInstance } from "@/lib/api";
import type { ChatClient } from "@/lib/wazzup-cache";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

function digits(value: string) {
  const raw = value.replace(/\D/g, "");
  return /^0?[1-9]\d{8}$/.test(raw) ? "996" + raw.slice(-9) : raw;
}

function completeNumber(value: string) {
  if (!/^\+?[0-9 ().-]+$/.test(value)) return "";
  const number = digits(value);
  if (/^996/.test(number)) return /^996[1-9]\d{8}$/.test(number) ? number : "";
  return /^[1-9]\d{9,14}$/.test(number) ? number : "";
}

type Check = {
  avatarUrl?: string | null;
  blocked?: boolean;
  contact?: ChatClient;
  available?: boolean | null;
};

export function StartChat({
  scope,
  clients,
  onClose,
  onPick,
}: {
  scope: string;
  clients: ChatClient[];
  onClose: () => void;
  onPick: (client: ChatClient) => void;
}) {
  const ru = useLocale() === "ru";
  const t = (a: string, b: string) => (ru ? a : b);
  const [input, setInput] = useState("");
  const query = input.trim();
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const ready = term === query && !!term;
  const search = useQuery({
    queryKey: ["chat-contacts", scope, term],
    enabled: ready,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) =>
      (
        await axiosInstance.post<ChatClient[]>(
          "inbox/contacts/search",
          { query: term },
          { signal },
        )
      ).data,
  });
  const number = completeNumber(query);
  const numeric = /^[+0-9 ().-]+$/.test(query);
  const matches = new Map<string, ChatClient>();
  for (const c of clients) {
    if (!c.phone) continue;
    if (
      !query ||
      (numeric
        ? digits(c.phone).includes(digits(query))
        : c.name.toLowerCase().includes(query.toLowerCase()))
    )
      matches.set(c.id, c);
  }
  if (ready)
    for (const c of search.data || [])
      if (!matches.has(c.id)) matches.set(c.id, c);
  const exact =
    !!number &&
    [...matches.values()].some((c) => digits(c.phone || "") === number);
  const verify = ready && !!number && search.isSuccess && !exact;
  const check = useQuery({
    queryKey: ["chat-whatsapp", scope, number],
    enabled: verify,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) =>
      (
        await axiosInstance.post<Check>(
          "inbox/contacts/check",
          { phone: number },
          { signal },
        )
      ).data,
  });
  if (verify && check.data?.contact)
    matches.set(check.data.contact.id, check.data.contact);
  const start = useMutation({
    mutationFn: async (phone: string) => {
      const result = (
        await axiosInstance.post<Check>("inbox/contacts/check", {
          phone,
          create: true,
        })
      ).data;
      if (!result.contact) throw new Error("Unavailable");
      return result.contact;
    },
    onSuccess: onPick,
  });
  const busy =
    query && (!ready || search.isPending || (verify && check.isPending));
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !start.isPending) onClose();
      }}
    >
      <DialogContent aria-describedby={undefined} className="max-w-sm">
        <DialogTitle>
          {t("Начать чат WhatsApp", "Start WhatsApp chat")}
        </DialogTitle>
        <Input
          autoFocus
          maxLength={100}
          disabled={start.isPending}
          autoComplete="off"
          placeholder={t("Имя или номер телефона", "Name or phone number")}
          value={input}
          onChange={(e) => {
            start.reset();
            setInput(e.target.value);
          }}
        />
        <div className="max-h-[50dvh] overflow-y-auto" aria-live="polite">
          {busy && (
            <Skeleton
              className="h-12 w-full"
              role="status"
              aria-label={t("Поиск", "Searching")}
            />
          )}
          {verify && check.data?.available === true && (
            <div className="flex items-center justify-between gap-2 p-2">
              <ChatAvatar key={number} src={check.data.avatarUrl} />
              <div className="min-w-0 flex-1">
                <div className="font-medium">+{number}</div>
                <div className="text-sm text-muted-foreground">WhatsApp</div>
              </div>
              <Button
                disabled={start.isPending}
                onClick={() => start.mutate(number)}
              >
                {t("Написать", "Write")}
              </Button>
            </div>
          )}
          {verify && check.data?.available === false && (
            <p>
              {t(
                "Номер не зарегистрирован в WhatsApp",
                "Number not registered on WhatsApp",
              )}
            </p>
          )}
          {verify && check.data?.blocked && (
            <p>
              {t(
                "Номер недоступен для нового чата",
                "Number unavailable for a new chat",
              )}
            </p>
          )}
          {verify && check.data?.available === null && (
            <p>
              {t(
                "Канал не поддерживает проверку номера",
                "Number lookup unavailable for this channel",
              )}
            </p>
          )}
          {((ready && search.isError) ||
            (verify && check.isError) ||
            start.isError) && (
            <Button
              variant="outline"
              onClick={() => {
                start.reset();
                void (search.isError ? search : check).refetch();
              }}
            >
              {t("Повторить поиск", "Retry search")}
            </Button>
          )}
          {!busy && !matches.size && !number && !search.isError && (
            <p className="text-sm text-muted-foreground">
              {t("Введите имя или полный номер", "Enter a name or full number")}
            </p>
          )}
          {[...matches.values()].map((c) => (
            <button
              type="button"
              key={c.id}
              disabled={start.isPending}
              className="flex w-full items-center gap-2 rounded-xl p-3 text-left hover:bg-muted"
              onClick={() => onPick(c)}
            >
              <ChatAvatar src={c.avatarUrl} />
              <span className="min-w-0">
                <span className="block truncate font-medium">{c.name}</span>
                <span className="text-sm text-muted-foreground">{c.phone}</span>
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
