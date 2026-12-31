"use client";
import { useEffect, type ReactNode } from "react";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePathname, useRouter } from "@/i18n/navigation";

const sections: Record<string, string> = {
  pipeline: "crm",
  contacts: "crm",
  activities: "crm",
  dashboard: "crm",
  chat: "chat",
  reports: "reports",
  calls: "calls",
  tasks: "tasks",
  campaigns: "campaigns",
  employees: "team",
  roles: "team",
  "audit-logs": "team",
};
export function WorkspaceMenuGate({ children }: { children: ReactNode }) {
  const { data, isPending } = useWorkspace();
  const section = sections[usePathname().split("/")[1]];
  const router = useRouter();
  const blocked = !!section && data?.hiddenMenuItems?.includes(section);
  useEffect(() => {
    if (blocked) router.replace("/settings");
  }, [blocked, router]);
  if (blocked || (section && isPending)) return null;
  return children;
}
