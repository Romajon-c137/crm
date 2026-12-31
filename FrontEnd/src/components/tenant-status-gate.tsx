"use client";

import { useEffect, useState, type ReactNode } from "react";
import { isAxiosError } from "axios";
import { useTranslations } from "next-intl";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMe } from "@/hooks/useAuth";
import { chatKeys } from "@/hooks/useChat";
import { contactKeys } from "@/hooks/useContacts";
import { dealKeys } from "@/hooks/useDeals";
import { pipelineListKey } from "@/hooks/usePipelines";
import { usersListQuery } from "@/hooks/useUsers";
import { clearChatSnapshots } from "@/lib/wazzup-cache";
import { workspaceSelectionPath } from "@/lib/workspace-routing";
import {
  activeWorkspaceContext,
  currentCrmDestination,
  currentLocalePath,
  pinWorkspaceContext,
  reloadRestoredWorkspace,
  stopWorkspaceContext,
  watchWorkspaceChange,
} from "@/lib/workspace-session";
import { forgetWorkspacePush } from "@/lib/workspace-push";
import { authService } from "@/services/auth.service";
import { chatService } from "@/services/chat.service";
import { contactsService } from "@/services/contacts.service";
import { dealsService } from "@/services/deals.service";
import { pipelinesService } from "@/services/pipelines.service";

export function TenantStatusGate({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const bootstrap = useQuery({
    queryKey: ["auth", "workspaces", "dashboard"],
    queryFn: async ({ signal }) => {
      const list = await authService.workspaces({ signal });
      if (signal.aborted) return list;
      const active = list.workspaces.some(({ id, status }) => id === list.activeTenantId && status === "ACTIVE");
      if (active) {
        if (!pinWorkspaceContext(list.context)) stopWorkspaceContext();
      } else if (activeWorkspaceContext()) {
        stopWorkspaceContext();
      } else {
        window.location.replace(currentLocalePath(workspaceSelectionPath(currentCrmDestination())));
      }
      return list;
    },
    staleTime: 0,
    refetchInterval: 30_000,
  });
  const signal = activeWorkspaceContext()?.signal;

  useEffect(() => {
    if (!signal) return;
    const onAbort = () => {
      document.documentElement.hidden = true;
      void client.cancelQueries();
      client.clear();
      clearChatSnapshots();
      if (signal.reason !== "changed") return;
      void forgetWorkspacePush().catch(() => undefined);
      window.location.replace(currentLocalePath(workspaceSelectionPath(currentCrmDestination(), true)));
    };
    const unwatch = watchWorkspaceChange(() => stopWorkspaceContext());
    signal.addEventListener("abort", onAbort, { once: true });
    return () => {
      unwatch();
      signal.removeEventListener("abort", onAbort);
    };
  }, [client, signal]);

  useEffect(() => reloadRestoredWorkspace(() => stopWorkspaceContext("navigation")), []);

  if (!bootstrap.data && bootstrap.isError && !isUnauthorized(bootstrap.error)) {
    return <GateError retry={() => void bootstrap.refetch()} />;
  }
  if (!bootstrap.isFetchedAfterMount || !signal || !bootstrap.data) return <GateSpinner />;

  return <WorkspaceEntryGate>{children}</WorkspaceEntryGate>;
}

function isUnauthorized(error: unknown) {
  return isAxiosError(error) && error.response?.status === 401;
}

async function canOpenDestination(client: QueryClient, destination: string) {
  const url = new URL(destination, window.location.origin);
  const [, area, id, boardId] = url.pathname.split("/");
  const dealId = area === "pipeline" && id !== "board" ? id : area === "chat" ? url.searchParams.get("deal") : null;
  const channelId = area === "chat" ? url.searchParams.get("channel") : null;

  try {
    if (dealId) {
      if (!/^[\w-]+$/.test(dealId)) return false;
      await client.fetchQuery({ queryKey: dealKeys.detail(dealId), queryFn: () => dealsService.getById(dealId) });
    }
    if (area === "contacts" && id) {
      await client.fetchQuery({ queryKey: contactKeys.detail(id), queryFn: () => contactsService.getById(id) });
    }
    if (area === "employees" && id) {
      const staff = await client.fetchQuery(usersListQuery);
      return staff.some((employee) => employee.id === id);
    }
    if (area === "pipeline" && id === "board" && boardId) {
      const pipelines = await client.fetchQuery({ queryKey: pipelineListKey, queryFn: pipelinesService.list });
      return pipelines.some((pipeline) => pipeline.id === boardId);
    }
    if (channelId) {
      const channels = await client.fetchQuery({ queryKey: chatKeys.channels(), queryFn: chatService.getChannels });
      return channels.data.some((channel) => channel.id === channelId);
    }
    return true;
  } catch (error) {
    if (isAxiosError(error) && [400, 403, 404].includes(error.response?.status ?? 0)) return false;
    throw error;
  }
}

function WorkspaceEntryGate({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const me = useMe();
  const [destination] = useState(currentCrmDestination);
  const entry = useQuery({
    queryKey: ["auth", "workspace-destination", destination],
    enabled: Boolean(destination && me.data?.tenantStatus === "ACTIVE"),
    queryFn: async () => {
      const allowed = await canOpenDestination(client, destination!);
      if (!allowed) {
        window.location.replace(currentLocalePath("/pipeline"));
      }
      return allowed;
    },
  });
  useEffect(() => {
    if (me.data && me.data.tenantStatus !== "ACTIVE") stopWorkspaceContext();
  }, [me.data]);

  if (me.isError && !me.data && !isUnauthorized(me.error)) return <GateError retry={() => void me.refetch()} />;
  if (entry.isError && !isUnauthorized(entry.error)) return <GateError retry={() => void entry.refetch()} />;
  if (me.data?.tenantStatus !== "ACTIVE" || (destination && !entry.data)) return <GateSpinner />;
  return <>{children}</>;
}

export function GateSpinner() {
  const t = useTranslations("common");
  return (
    <div role="status" className="flex min-h-svh items-center justify-center bg-[#F8F8F7] dark:bg-background">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
      <span className="sr-only">{t("loading")}</span>
    </div>
  );
}

function GateError({ retry }: { retry: () => void }) {
  const t = useTranslations("workspaces");
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
      <p role="alert" className="text-sm text-muted-foreground">{t("loadError")}</p>
      <Button variant="outline" onClick={retry}>{t("retry")}</Button>
    </div>
  );
}
