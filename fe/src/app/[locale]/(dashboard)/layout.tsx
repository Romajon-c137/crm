import { cookies } from "next/headers";
import { sidebarPreference } from "@/lib/sidebar-preferences";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ChatSocketProvider } from "@/hooks/useChatSocket";
import { MobileTopbar } from "@/components/mobile-topbar";
import { DesktopOnlyRouteGate } from "@/components/desktop-only";
import { TenantStatusGate } from "@/components/tenant-status-gate";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const preferences = await cookies();
  return (
    <TenantStatusGate>
      <ChatSocketProvider>
        <div className="min-h-svh">
          <SidebarProvider
            defaultOpen={preferences.get(sidebarPreference.desktop)?.value !== "false"}
            defaultOpenMobile={preferences.get(sidebarPreference.mobile)?.value === "true"}
            style={{ "--sidebar-width": "200px", "--sidebar-width-icon": "84px" } as React.CSSProperties}
          >
            <div className="print:hidden">
              <AppSidebar defaultShowMore={preferences.get(sidebarPreference.sections)?.value === "true"} />
            </div>
            <main className="flex flex-1 min-w-0 flex-col h-svh ">
              <MobileTopbar />
              {/* Страницы с корнем h-screen (contacts, roles, audit-logs) на
                  телефоне занимают остаток под полосой, а не 100vh. */}
              <div className="flex min-h-0 min-w-0 flex-1 flex-col max-md:[&>.h-screen]:h-full">
                <DesktopOnlyRouteGate>{children}</DesktopOnlyRouteGate>
              </div>
            </main>
          </SidebarProvider>
        </div>
      </ChatSocketProvider>
    </TenantStatusGate>
  );
}
