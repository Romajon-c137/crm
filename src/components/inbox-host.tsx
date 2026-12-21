"use client";

import { createContext, useContext, useLayoutEffect, useState, useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { WazzupFrame } from "@/components/WazzupFrame";
import { Button } from "@/components/ui/button";
import { axiosInstance } from "@/lib/api";
import { useMe } from "@/hooks/useAuth";

type Owner = { tenantId: string; userId: string };
const InboxContext = createContext<(owner: Owner | null) => void>(() => {});

// Keep the same browsing context alive between dashboard routes. Reusing only
// the URL would still reload Wazzup and may reuse a single-use sign-in link.
export function InboxHost({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  const [state, setState] = useState<{ owner: Owner; active: boolean }>();
  const [show] = useState(() => (owner: Owner | null) => {
    setState(old => owner ? { owner, active: true } : old && { ...old, active: false });
  });
  useEffect(() => {
    if (!state || state.active) return;
    const timeout = window.setTimeout(() => setState(undefined), 15 * 60_000);
    return () => window.clearTimeout(timeout);
  }, [state]);
  const sameUser = state && me?.tenantId === state.owner.tenantId && me?.id === state.owner.userId;
  return <InboxContext.Provider value={show}>
    {children}
    {state && sameUser && me?.role === "ADMIN" && (
      <div className={state.active ? "flex min-h-0 flex-1 flex-col max-md:pb-[var(--nav-clearance)]" : "hidden"} aria-hidden={!state.active}>
        <AllConversations key={state.owner.tenantId + ":" + state.owner.userId} {...state.owner} active={state.active} />
      </div>
    )}
  </InboxContext.Provider>;
}

export function InboxSlot({ tenantId, userId }: Owner) {
  const show = useContext(InboxContext);
  useLayoutEffect(() => {
    show({ tenantId, userId });
    return () => show(null);
  }, [show, tenantId, userId]);
  return null;
}

function AllConversations({ tenantId, userId, active }: Owner & { active: boolean }) {
  const t = useTranslations("chat.clients");
  const session = useQuery({
    queryKey: ["wazzup-inbox", tenantId, userId],
    queryFn: async ({ signal }) => (await axiosInstance.post<{ url: string }>("wazzup/chats", undefined, { signal })).data,
    enabled: active,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

  if (session.data) {
    return <WazzupFrame className="h-full min-h-0 w-full flex-1 border-0" url={session.data.url} />;
  }

  return (
    <div className="m-auto flex flex-col items-center gap-3 p-4 text-center text-muted-foreground">
      <p role={session.isError ? "alert" : "status"}>{t(session.isError ? "error" : "loading")}</p>
      {session.isError && <Button size="sm" variant="outline" onClick={() => void session.refetch()}>{t("retry")}</Button>}
    </div>
  );
}

