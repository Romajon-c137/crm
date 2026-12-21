"use client";
import { useEffect, useState } from "react";
import { useGetContacts } from "@/hooks/useContacts";
import { useTranslations } from "next-intl";
import { Plus, Users, X, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { getInitials } from "@/lib/helper";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import type { ExtraRecipient } from "@/services/campaigns.service";

const clean = (value: string) => value.trim().replace(/[+\s().-]/g, "");
const valid = (phone: string) => /^[1-9]\d{7,14}$/.test(phone);

export function ExtraRecipients({
  items,
  change,
}: {
  items: ExtraRecipient[];
  change: (items: ExtraRecipient[]) => void;
}) {
  const t = useTranslations("campaigns");
  const [mode, setMode] = useState<"contacts" | "manual" | null>(null);
  const [picked, setPicked] = useState<ExtraRecipient[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [search, setSearch] = useState("");
  const openPicker = mode === "contacts";
  const {
    data,
    hasNextPage,
    fetchNextPage,
    isFetching,
    isError,
    isPending,
    refetch,
  } = useGetContacts({ limit: 100 }, openPicker);
  useEffect(() => {
    if (openPicker && hasNextPage && !isFetching && !isError) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [openPicker, hasNextPage, isFetching, isError, fetchNextPage]);

  const query = search.trim().toLowerCase();
  const digits = clean(query);
  const rows = openPicker
    ? (data?.pages ?? [])
        .flatMap((page) => page.data)
        .filter(
          (c) =>
            !query ||
            [c.name, c.company, c.email].some((v) =>
              v?.toLowerCase().includes(query),
            ) ||
            (!!digits && clean(c.phone ?? "").includes(digits)),
        )
    : [];
  const selected = new Set(picked.map((r) => r.phone));
  const selectable = new Map<string, ExtraRecipient>();
  for (const c of rows) {
    const number = clean(c.phone ?? "");
    if (valid(number) && !selectable.has(number)) {
      selectable.set(number, { id: c.id, name: c.name, phone: number });
    }
  }
  const marked = [...selectable.keys()].filter((p) => selected.has(p)).length;
  const loading = isPending || hasNextPage;
  function toggleAll(add: boolean) {
    setPicked((prev) =>
      add
        ? [
            ...prev,
            ...[...selectable.values()].filter((r) => !selected.has(r.phone)),
          ]
        : prev.filter((r) => !selectable.has(r.phone)),
    );
  }
  const number = clean(phone);
  const duplicate = items.some((r) => r.phone === number);
  function open(kind: "contacts" | "manual") {
    setSearch("");
    setPhone("");
    setName("");
    setPicked(items);
    setMode(kind);
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => open("contacts")}
        >
          <Users />
          {t("fromContacts")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => open("manual")}
        >
          <Plus />
          {t("addNumber")}
        </Button>
      </div>
      {!!items.length && (
        <div className="flex max-h-36 flex-wrap gap-2 overflow-auto">
          {items.map((r) => (
            <button
              type="button"
              key={r.phone}
              title={t("removePerson") + " · +" + r.phone}
              className="flex max-w-full items-center gap-2 rounded-lg bg-muted px-2 py-1.5 text-xs hover:bg-destructive/10"
              onClick={() => change(items.filter((x) => x.phone !== r.phone))}
            >
              <span className="truncate">
                {r.name} · +{r.phone}
              </span>
              <X className="size-3.5 shrink-0" />
            </button>
          ))}
        </div>
      )}
      <Sheet
        open={openPicker}
        onOpenChange={(v) => {
          if (!v) setMode(null);
        }}
      >
        <SheetContent
          side="right"
          className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
        >
          <SheetHeader className="px-5 pt-5 pb-4 pr-12">
            <SheetTitle className="text-xl">{t("fromContacts")}</SheetTitle>
            <SheetDescription>{t("pickerHint")}</SheetDescription>
          </SheetHeader>
          <div className="px-5 pb-4">
            <div className="relative">
              <Search
                className="absolute left-3 top-3 size-4 text-muted-foreground"
                aria-hidden
              />
              <Input
                type="search"
                className="h-10 pl-9"
                aria-label={t("findContact")}
                placeholder={t("findContact")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 border-y bg-muted/40 px-5 py-3">
            <label className="flex items-center gap-3 font-medium cursor-pointer">
              <Checkbox
                disabled={loading || isError || !selectable.size}
                checked={
                  marked === 0
                    ? false
                    : marked === selectable.size
                      ? true
                      : "indeterminate"
                }
                onCheckedChange={(value) => toggleAll(value === true)}
              />
              {t(query ? "selectFound" : "selectAllContacts")}
            </label>
            <span aria-live="polite" className="text-xs text-muted-foreground">
              {t("contactCount", { count: rows.length })}
            </span>
          </div>
          <div
            key={query}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain divide-y"
            aria-busy={isFetching}
          >
            {rows.map((c) => {
              const phone = clean(c.phone ?? "");
              const checked = selected.has(phone);
              return (
                <label
                  key={c.id}
                  className={`flex items-center gap-3 px-5 py-3 ${valid(phone) ? "cursor-pointer hover:bg-muted/60" : "opacity-60"} ${checked ? "bg-primary/5" : ""}`}
                >
                  <Checkbox
                    aria-label={c.name}
                    disabled={!valid(phone)}
                    checked={checked}
                    onCheckedChange={(value) =>
                      setPicked((prev) =>
                        value
                          ? [...prev, { id: c.id, name: c.name, phone }]
                          : prev.filter((r) => r.phone !== phone),
                      )
                    }
                  />
                  <Avatar className="size-10 shrink-0">
                    {c.avatarUrl && (
                      <AvatarImage
                        src={c.avatarUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <AvatarFallback>{getInitials(c.name)}</AvatarFallback>
                  </Avatar>
                  <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {c.name}
                      </span>
                      {c.company && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {c.company}
                        </span>
                      )}
                    </span>
                    <span className="text-xs sm:text-sm tabular-nums text-muted-foreground">
                      {valid(phone) ? "+" + phone : t("badPhone")}
                    </span>
                  </span>
                </label>
              );
            })}
            {isError ? (
              <div role="alert" className="p-5">
                <p>{t("contactsError")}</p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    void (hasNextPage ? fetchNextPage() : refetch())
                  }
                >
                  {t("retryContacts")}
                </Button>
              </div>
            ) : loading ? (
              <p className="p-5">{t("loading")}</p>
            ) : (
              !rows.length && (
                <p className="p-5 text-center text-muted-foreground">
                  {t("noContacts")}
                </p>
              )
            )}
          </div>
          {picked.length > 10000 && (
            <p role="alert" className="px-5 py-2 text-destructive">
              {t("pickerLimit")}
            </p>
          )}
          <div className="flex justify-end gap-3 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <Button
              type="button"
              variant="outline"
              onClick={() => setMode(null)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              disabled={picked.length > 10000}
              onClick={() => {
                change(picked);
                setMode(null);
              }}
            >
              {t("applyContacts", { count: picked.length })}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
      <Dialog
        open={mode === "manual"}
        onOpenChange={(v) => {
          if (!v) setMode(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-auto">
          <DialogHeader>
            <DialogTitle>{t("addNumber")}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && valid(number) && !duplicate) {
                change([...items, { name: name.trim(), phone: number }]);
                setMode(null);
              }
            }}
          >
            <label className="grid gap-1.5 text-sm">
              {t("personName")}
              <Input
                required
                maxLength={160}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              {t("phone")}
              <Input
                required
                type="tel"
                placeholder="+996 555 123 456"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              {duplicate
                ? t("duplicate")
                : phone && !valid(number)
                  ? t("badPhone")
                  : t("manualHint")}
            </p>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setMode(null)}
              >
                {t("cancel")}
              </Button>
              <Button disabled={!valid(number) || !name.trim() || duplicate}>
                <Plus />
                {t("addPerson")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
