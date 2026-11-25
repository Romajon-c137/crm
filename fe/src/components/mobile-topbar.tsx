"use client";

import { SidebarBurger, WorkspaceBrand } from "@/components/workspace-navigation";

export function MobileTopbar() {
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border bg-background px-2 md:hidden print:hidden">
      <SidebarBurger />
      <WorkspaceBrand />
    </div>
  );
}
