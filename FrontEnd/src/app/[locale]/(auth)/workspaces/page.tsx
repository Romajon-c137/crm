"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BrandLogo } from "@/components/BrandLogo";
import { finishAccountChange } from "@/hooks/useAuth";
import { useApiError } from "@/hooks/useApiError";
import { workspaceDestination, workspaceSelectionPath } from "@/lib/workspace-routing";
import {
  consumeSignInReturn,
  reloadRestoredWorkspace,
  watchWorkspaceChange,
  WORKSPACE_CONTEXT_ERROR,
} from "@/lib/workspace-session";
import { authService } from "@/services/auth.service";

const workspacesKey = ["auth", "workspaces", "selection"] as const;

const tile = "flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-2xl border p-4 text-center [overflow-wrap:anywhere] shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-primary enabled:cursor-pointer enabled:hover:border-primary/60 enabled:hover:shadow-lg motion-safe:transition motion-safe:duration-200 motion-safe:enabled:hover:-translate-y-1 motion-safe:enabled:active:scale-95";

function WorkspaceSelection() {
  const t = useTranslations("workspaces");
  const roleName = (role: string) =>
    role === "ADMIN" || role === "MANAGER" || role === "SALES_REP" ? t(role) : role;
  const getApiError = useApiError();
  const client = useQueryClient();
  const params = useSearchParams();
  const destination = workspaceDestination(params.get("next"));
  const switchFrom = params.get("switch");
  const inFlight = useRef(false);
  const request = useRef<{ name: string; id: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: workspacesKey,
    queryFn: ({ signal }) => authService.workspaces({ signal }),
    staleTime: 0,
  });
  const state = list.data;
  const showFilter = (state?.workspaces.length ?? 0) > 3;
  const query = showFilter ? filter.trim().toLowerCase() : "";
  const workspaces = state?.workspaces.filter(({ name, slug }) =>
    name.toLowerCase().includes(query) || slug.toLowerCase().includes(query)
  ) ?? [];
  const disabled = Boolean(busy || list.isError);

  useEffect(() => {
    const saved = consumeSignInReturn();
    if (saved) {
      const path = saved.startsWith("/invite?") ? saved : workspaceSelectionPath(saved);
      void finishAccountChange(() => client.clear(), path);
    }
    const unwatch = watchWorkspaceChange(() => {
      void client.invalidateQueries({ queryKey: workspacesKey });
    });
    const unregisterRestore = reloadRestoredWorkspace();
    return () => {
      unwatch();
      unregisterRestore();
    };
  }, [client]);

  async function selectWorkspace(tenantId: string) {
    if (!state || inFlight.current) return;
    inFlight.current = true;
    setBusy(tenantId);
    setError(null);
    try {
      await authService.selectWorkspace(state.context, tenantId);
      const start = "/pipeline";
      await finishAccountChange(() => client.clear(), (switchFrom ? null : destination) ?? start);
      return;
    } catch (cause) {
      setError(getApiError(cause, t("selectError")));
      if (isAxiosError(cause) && cause.response?.data?.code === WORKSPACE_CONTEXT_ERROR) void list.refetch();
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function createWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!state?.canCreate || !trimmed || inFlight.current) return;
    inFlight.current = true;
    setBusy("create");
    setError(null);
    try {
      if (request.current?.name !== trimmed) request.current = { name: trimmed, id: crypto.randomUUID() };
      await client.cancelQueries({ queryKey: workspacesKey });
      const result = await authService.createWorkspace(state.context, trimmed, request.current.id);
      client.setQueryData(workspacesKey, result);
      request.current = null;
      setCreating(false);
      setName("");
      setFilter("");
    } catch (cause) {
      setError(getApiError(cause, t("createError")));
      if (isAxiosError(cause) && cause.response?.data?.code === WORKSPACE_CONTEXT_ERROR) void list.refetch();
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  return (
    <section className="flex min-h-svh flex-col justify-center bg-muted px-4 py-20">
      <div className="mx-auto w-full max-w-4xl space-y-9">
        <div className="flex flex-col items-center gap-5 text-center">
          <BrandLogo size="large" />
          <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-foreground">{t("title")}</h1>
        </div>

        <div className="space-y-4 text-center">
          {params.get("changed") === "1" && (
            <p role="status" className="text-sm text-muted-foreground">{t("changed")}</p>
          )}
          {list.isPending && (
            <div role="status" className="flex justify-center p-4">
              <Loader2 aria-label={t("loading")} className="size-5 animate-spin text-muted-foreground" />
            </div>
          )}
          {list.isError && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-destructive">{getApiError(list.error, t("loadError"))}</p>
              <Button type="button" variant="outline" onClick={() => void list.refetch()} disabled={list.isFetching}>
                {t("retry")}
              </Button>
            </div>
          )}
          {!creating && error && <p role="alert" className="text-sm text-destructive">{error}</p>}

          {state && (
            <>
              {showFilter && (
                <Input
                  type="search"
                  aria-label={t("search")}
                  placeholder={t("search")}
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  disabled={disabled}
                  className="h-11"
                />
              )}
              {query && !workspaces.length && (
                <p role="status" className="text-sm text-muted-foreground">{t("noResults")}</p>
              )}
              <ul className="flex flex-wrap justify-center gap-4 sm:gap-5">
                {workspaces.map((workspace) => (
                  <li key={workspace.id} className="w-[calc(50%-0.5rem)] max-w-48 sm:w-48">
                    <button
                      type="button"
                      className={`${tile} border-border bg-card text-card-foreground disabled:opacity-65 aria-busy:border-primary`}
                      aria-current={workspace.id === state.activeTenantId ? "true" : undefined}
                      aria-busy={busy === workspace.id}
                      disabled={disabled || workspace.status !== "ACTIVE"}
                      onClick={() => void selectWorkspace(workspace.id)}
                    >
                      <span className="line-clamp-3 text-base font-semibold leading-snug tracking-tight sm:text-lg">
                        {workspace.name}
                      </span>
                      {workspace.role && (
                        <span className="line-clamp-2 text-sm text-muted-foreground">{roleName(workspace.role)}</span>
                      )}
                      {workspace.status !== "ACTIVE" && (
                        <span className="text-xs text-muted-foreground">{t(workspace.status)}</span>
                      )}
                    </button>
                  </li>
                ))}
                {state.canCreate && (
                  <li className="w-[calc(50%-0.5rem)] max-w-48 sm:w-48">
                    <button
                      type="button"
                      className={`${tile} border-dashed border-primary/45 bg-primary/5 font-medium text-primary enabled:hover:bg-primary/10`}
                      disabled={disabled}
                      onClick={() => {
                        setError(null);
                        setCreating(true);
                      }}
                    >
                      {t("add")}
                    </button>
                  </li>
                )}
              </ul>
              {!state.canCreate && !state.workspaces.length && (
                <p className="text-sm text-muted-foreground">{t("askAdmin")}</p>
              )}
            </>
          )}
        </div>
      </div>

      <Dialog open={creating} onOpenChange={(open) => {
        if (!inFlight.current) {
          setCreating(open);
          setError(null);
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("add")}</DialogTitle>
            <DialogDescription>{t("createHint")}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={createWorkspace}>
            <div className="space-y-1.5">
              <Label htmlFor="workspace-name">{t("name")}</Label>
              <Input id="workspace-name" value={name} required maxLength={100} autoComplete="organization"
                disabled={Boolean(busy)} onChange={(event) => setName(event.target.value)} />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => {
                setCreating(false);
                setError(null);
              }}>{t("cancel")}</Button>
              <Button type="submit" disabled={!name.trim() || disabled || !state?.canCreate}>
                {busy === "create" && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
                {t("create")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export default function WorkspacesPage() {
  return <Suspense><WorkspaceSelection /></Suspense>;
}
