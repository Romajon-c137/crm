"use client";

import { useQuery } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Copy, Ellipsis, Phone, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";
import { useApiError } from "@/hooks/useApiError";
import {
  filters,
  filterExtensions,
  type Extension,
} from "./TelephonySettings.model";
import { usePhoneLines, type PhoneLine } from "@/hooks/usePhoneLines";
import { API_BASE_URL, axiosInstance } from "@/lib/api";

type Setup = { id: string; secret: string; path: string };

export function TelephonySettings() {
  const t = useTranslations("telephony");
  const copy = useTranslations("channelPhone");
  const getApiError = useApiError();
  const format = useFormatter();
  const nameId = useId();
  const [name, setName] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [setup, setSetup] = useState<Setup>();
  const [pending, setPending] = useState("");
  const [selected, setSelected] = useState<string>();
  const [disconnect, setDisconnect] = useState<PhoneLine>();
  const running = useRef(false);
  const lines = usePhoneLines(true, 5000);
  const enabled = lines.data?.filter((line) => line.enabled) ?? [];
  const line = enabled.find((item) => item.id === selected) ?? enabled[0];

  async function run(id: string, action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setPending(id);
    try {
      await action();
      await lines.refetch();
    } catch (error) {
      toast.error(getApiError(error, t("error")));
    } finally {
      running.current = false;
      setPending("");
    }
  }

  async function check(id: string) {
    const { data } = await axiosInstance.post<{ started: number }>(
      `telephony/connections/${id}/check`,
    );
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const updated = await lines.refetch();
      if (
        updated.data?.some(
          (item) =>
            item.id === id &&
            item.online &&
            Number(item.verified) >= data.started,
        )
      ) {
        toast.success(t("online"));
        return;
      }
    }
    toast.error(t("failed"));
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold">{copy("connections")}</h3>
        <Dialog
          open={connecting}
          onOpenChange={(open) => {
            if (pending === "create") return;
            setConnecting(open);
            if (!open) {
              setName("");
              setSetup(undefined);
            }
          }}
        >
          <DialogTrigger asChild>
            <Button disabled={!!pending || lines.isPending || lines.isError}>
              <Plus />
              {t("add")}
            </Button>
          </DialogTrigger>
          <DialogContent
            showCloseButton={!pending}
            className="max-h-[85dvh] overflow-y-auto sm:max-w-md"
          >
            <DialogHeader>
              <DialogTitle>{setup ? copy("configure") : t("add")}</DialogTitle>
              <DialogDescription>
                {setup ? t("setup") : copy("connectHint")}
              </DialogDescription>
            </DialogHeader>
            {setup ? (
              <>
                {Object.entries({
                  Webhook: new URL(API_BASE_URL + setup.path, location.origin)
                    .href,
                  ID: setup.id,
                  [t("key")]: setup.secret,
                }).map(([label, value]) => (
                  <div key={label} className="space-y-1">
                    <span className="text-xs">{label}</span>
                    <div className="flex gap-2">
                      <Input
                        aria-label={label}
                        type={value === setup.secret ? "password" : "text"}
                        readOnly
                        value={value}
                      />
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label={t("copy") + " " + label}
                        onClick={() =>
                          navigator.clipboard.writeText(value).then(
                            () => toast.success(t("copied")),
                            () => toast.error(t("error")),
                          )
                        }
                      >
                        <Copy />
                      </Button>
                    </div>
                  </div>
                ))}
                <DialogFooter>
                  <DialogClose asChild>
                    <Button>{t("close")}</Button>
                  </DialogClose>
                </DialogFooter>
              </>
            ) : (
              <form
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!name.trim()) return;
                  void run("create", async () => {
                    const { data } = await axiosInstance.post<Setup>(
                      "telephony/connections",
                      {
                        name: name.trim(),
                      },
                    );
                    setSetup(data);
                    setSelected(data.id);
                  });
                }}
              >
                <div className="space-y-2">
                  <Label htmlFor={nameId}>{t("name")}</Label>
                  <Input
                    id={nameId}
                    maxLength={80}
                    required
                    value={name}
                    disabled={!!pending}
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button
                      variant="outline"
                      type="button"
                      disabled={!!pending}
                    >
                      {copy("cancel")}
                    </Button>
                  </DialogClose>
                  <Button disabled={!!pending || !name.trim()}>
                    {pending ? copy("saving") : copy("next")}
                  </Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </div>
      {lines.isPending ? (
        <div aria-label={t("loading")} role="status">
          <Skeleton className="h-44 rounded-xl" />
        </div>
      ) : lines.isError ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-muted-foreground">
              {t("error")}
            </p>
            <Button variant="outline" disabled={lines.isFetching} onClick={() => void lines.refetch()}>
              {t("retry")}
            </Button>
          </CardContent>
        </Card>
      ) : !line ? (
        <Card>
          <CardHeader>
            <CardTitle>{copy("noConnections")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              {copy("noConnectionsHint")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {enabled.length > 1 && (
            <div
              className="flex flex-wrap gap-2"
              aria-label={copy("connections")}
              role="group"
            >
              {enabled.map((item) => (
                <Button
                  key={item.id}
                  className="h-auto min-h-10 max-w-full whitespace-normal break-words"
                  variant={item.id === line.id ? "secondary" : "outline"}
                  aria-pressed={item.id === line.id}
                  onClick={() => setSelected(item.id)}
                >
                  {item.name}
                </Button>
              ))}
            </div>
          )}
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center gap-2">
              <Phone className="size-4 shrink-0 text-primary" />
              <CardTitle className="mr-auto min-w-0 break-words">
                {line.name}
              </CardTitle>
              <Badge variant={line.online ? "secondary" : "outline"}>
                {t(
                  line.online
                    ? "online"
                    : line.verified
                      ? "offline"
                      : "waiting",
                )}
              </Badge>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={copy("actions", { name: line.name })}
                    disabled={!!pending}
                  >
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => setDisconnect(line)}
                  >
                    {t("disconnect")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </CardHeader>
            <CardContent className="space-y-4">
              <dl className="divide-y border-y text-sm">
                {[
                  {
                    title: copy("incomingTitle"),
                    direction: t("incoming"),
                    at: line.seen,
                    ok: line.receiving,
                  },
                  {
                    title: copy("outgoingTitle"),
                    direction: t("outgoing"),
                    at: line.verified,
                    ok: line.online,
                  },
                ].map(({ title, direction, at, ok }) => (
                  <div
                    key={direction}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <dt className="font-medium">
                      {title}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {direction}
                      </span>
                    </dt>
                    <dd className="space-y-1 text-xs">
                      <Badge variant={ok ? "secondary" : "outline"}>
                        {at
                          ? ok
                            ? t("online")
                            : copy("noRecentSignal")
                          : copy("noCheck")}
                      </Badge>
                      {at != null && (
                        <p className="tabular-nums text-muted-foreground">
                          {format.dateTime(new Date(at), {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </p>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={!!pending}
                  onClick={() => void run(line.id, () => check(line.id))}
                >
                  <RefreshCw
                    className={
                      pending === line.id
                        ? "motion-safe:animate-spin"
                        : undefined
                    }
                  />
                  {t(pending === line.id ? "testing" : "check")}
                </Button>
                {line.verified && (
                  <Button asChild variant="ghost">
                    <Link href="/calls">{t("title")}</Link>
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {copy("checkHint")}
              </p>
            </CardContent>
          </Card>
          <Channels key={line.id} id={line.id} />
        </>
      )}
      <AlertDialog
        open={!!disconnect}
        onOpenChange={(open) => {
          if (!open) setDisconnect(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">
              {copy("disconnectTitle", { name: disconnect?.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("confirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{copy("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={!!pending}
              onClick={() => {
                if (disconnect)
                  void run("remove", async () => {
                    await axiosInstance.delete(
                      "telephony/connections/" + disconnect.id,
                    );
                  });
              }}
            >
              {t("disconnect")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

type Member = { id: string; name: string };

function Channels({ id }: { id: string }) {
  const t = useTranslations("telephony");
  const copy = useTranslations("channelPhone");
  const getApiError = useApiError();
  const [filter, setFilter] = useState<(typeof filters)[number]>("all");
  const [search, setSearch] = useState("");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [editing, setEditing] = useState<string>();
  const [saving, setSaving] = useState(false);
  const assignmentPending = useRef(false);
  const assignmentTrigger = useRef<HTMLButtonElement>(null);
  const extensionsSearch = useRef<HTMLInputElement>(null);
  const url = "telephony/connections/" + id + "/extensions";
  const query = useQuery({
    queryKey: ["telephony", "extensions", id],
    queryFn: async ({ signal }) =>
      (
        await axiosInstance.get<{ members: Member[]; channels: Extension[] }>(
          url,
          { signal },
        )
      ).data,
    refetchInterval: 15000,
  });

  async function assign(userId: string | null) {
    if (!editing || assignmentPending.current) return;
    assignmentPending.current = true;
    setSaving(true);
    try {
      await axiosInstance.post(url, { extension: editing, userId });
      setEditing(undefined);
      const updated = await query.refetch();
      if (updated.isError) toast.error(copy("assignmentRefreshFailed"));
      else toast.success(copy("assignmentSaved"));
    } catch (error) {
      toast.error(getApiError(error, t("error")));
    } finally {
      assignmentPending.current = false;
      setSaving(false);
    }
  }

  const extensions = query.data?.channels ?? [];
  const members = query.data?.members ?? [];
  const memberNames = new Map(
    members.map((member) => [member.id, member.name]),
  );
  const assigned = extensions.filter(({ userId }) => userId !== null).length;
  const edited = extensions.find(({ extension }) => extension === editing);
  const visible = filterExtensions(extensions, memberNames, filter, search);
  const eligible = members.filter((member) =>
    member.name
      .toLocaleLowerCase()
      .includes(employeeSearch.trim().toLocaleLowerCase()),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {copy("extensions")}
          {query.isSuccess && ` · ${extensions.length}`}
        </CardTitle>
        {query.isSuccess && extensions.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {copy("assignedCount", { count: assigned })} ·{" "}
            {copy("availableCount", { count: extensions.length - assigned })}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {query.isPending ? (
          <div role="status" aria-label={t("loading")}>
            <Skeleton className="h-24" />
          </div>
        ) : query.isError ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-muted-foreground" role="alert">
              {t("error")}
            </p>
            <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
              {t("retry")}
            </Button>
          </div>
        ) : extensions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {copy("pendingExtensions")}
          </p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {copy("journalHint")}
            </p>
            <Input
              ref={extensionsSearch}
              type="search"
              className="max-w-sm"
              aria-label={copy("searchExtensions")}
              placeholder={copy("searchExtensions")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {(extensions.length >= 8 || filter !== "all") && (
              <div className="flex flex-wrap gap-2">
                {filters.map((value) => (
                  <Button
                    size="sm"
                    key={value}
                    variant={filter === value ? "secondary" : "outline"}
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {value === "all" ? t("all") : copy(value)}
                  </Button>
                ))}
              </div>
            )}
            {visible.length ? (
              <ul className="divide-y border-y">
                {visible.map(({ extension, userId }) => (
                  <li
                    key={extension}
                    className="flex min-w-0 flex-wrap items-center gap-2 py-2 text-sm"
                  >
                    <span className="min-w-16 font-medium tabular-nums">
                      #{extension}
                    </span>
                    <span className="min-w-0 flex-1 break-words">
                      {userId
                        ? (memberNames.get(userId) ?? copy("unknownEmployee"))
                        : copy("available")}
                      {userId && (
                        <span className="block text-xs text-muted-foreground">
                          {copy("assigned")}
                        </span>
                      )}
                    </span>
                    <Button
                      className="min-h-10"
                      size="sm"
                      variant="outline"
                      aria-disabled={saving}
                      aria-label={`${copy(userId ? "edit" : "assign")} #${extension}`}
                      onClick={(event) => {
                        if (assignmentPending.current) return;
                        assignmentTrigger.current = event.currentTarget;
                        setEmployeeSearch("");
                        setEditing(extension);
                      }}
                    >
                      {copy(userId ? "edit" : "assign")}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status" className="text-sm text-muted-foreground">
                {copy("noResults")}
              </p>
            )}
          </>
        )}
      </CardContent>
      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open && !saving) setEditing(undefined);
        }}
      >
        <DialogContent
          className="max-h-[85dvh]"
          showCloseButton={!saving}
          onCloseAutoFocus={(event) => {
            if (assignmentTrigger.current?.isConnected) {
              event.preventDefault();
              assignmentTrigger.current.focus();
            } else {
              extensionsSearch.current?.focus();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {copy("pickEmployee", { extension: editing ?? "" })}
            </DialogTitle>
            <DialogDescription>{copy("pickHint")}</DialogDescription>
          </DialogHeader>
          <Input
            type="search"
            aria-label={copy("searchEmployee")}
            placeholder={copy("searchEmployee")}
            value={employeeSearch}
            onChange={(event) => setEmployeeSearch(event.target.value)}
          />
          <div className="grid max-h-[38dvh] gap-1 overflow-y-auto">
            {eligible.map((member) => (
              <Button
                key={member.id}
                variant={member.id === edited?.userId ? "secondary" : "ghost"}
                className="h-auto min-h-10 justify-start whitespace-normal break-words text-left"
                disabled={saving || !edited || member.id === edited.userId}
                onClick={() => void assign(member.id)}
              >
                {member.name}
              </Button>
            ))}
            {eligible.length === 0 && (
              <p role="status" className="text-sm text-muted-foreground">
                {copy("noResults")}
              </p>
            )}
          </div>
          {saving && (
            <p role="status" className="text-sm text-muted-foreground">
              {copy("saving")}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={saving}>
                {copy("cancel")}
              </Button>
            </DialogClose>
            {edited?.userId && (
              <Button
                variant="ghost"
                className="text-destructive"
                disabled={saving}
                onClick={() => void assign(null)}
              >
                {copy("remove")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
