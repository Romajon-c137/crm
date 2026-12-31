import { ReviewerWelcome } from "@/components/reviewer-welcome";
import {WorkspaceMenuGate} from "@/components/workspace-menu-gate";
import {DeviceEffects} from "./settings/_components/DeviceOptions";
import {IPhoneInstall} from "@/components/iphone-install";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ClientCallProvider } from "@/components/client-call-provider";
import { ChatSocketProvider } from "@/hooks/useChatSocket";
import { MobileWorkspaceNavigation } from "@/components/mobile-workspace-navigation";
import { MobileTopbar } from "@/components/mobile-topbar";
import { DesktopOnlyRouteGate } from "@/components/desktop-only";
import { TenantStatusGate } from "@/components/tenant-status-gate";

export default async function Layout({ children }: { children: React.ReactNode }) {
  return (
    <TenantStatusGate>
      <ChatSocketProvider>
        <DeviceEffects />
        <ReviewerWelcome />
        <ClientCallProvider>
        <div className="min-h-svh">
          <SidebarProvider
            open={true}
            style={{ "--sidebar-width": "80px" } as React.CSSProperties}
          >
            <div className="hidden md:block print:hidden">
              <AppSidebar />
            </div>
            <main className="flex flex-1 min-w-0 flex-col h-dvh">
              <MobileTopbar /><IPhoneInstall/>
              {/* Страницы с корнем h-screen (contacts, roles, audit-logs) на
                  телефоне занимают остаток под полосой, а не 100vh. */}
              <div className="flex min-h-0 min-w-0 flex-1 flex-col max-md:[&>.h-screen]:h-full">
                <WorkspaceMenuGate><DesktopOnlyRouteGate>{children}</DesktopOnlyRouteGate></WorkspaceMenuGate>
              </div>
              <MobileWorkspaceNavigation />
            </main>
          </SidebarProvider>
        </div>
        </ClientCallProvider>
      </ChatSocketProvider>
    </TenantStatusGate>
  );
}
