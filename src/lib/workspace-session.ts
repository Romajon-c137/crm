import { stripLocale } from "@/i18n/pathname";
import { workspaceDestination } from "@/lib/workspace-routing";

export { watchWorkspaceChange, announceWorkspaceChange } from "./workspace-events";

export const WORKSPACE_CONTEXT_HEADER = "X-Workspace-Context";
export const WORKSPACE_CONTEXT_ERROR = "AUTH_WORKSPACE_CONTEXT";
export const WORKSPACE_CONTEXT_QUERY = "workspaceContext";

const SIGN_IN_RETURN = "crm-sign-in-return";

let pinned: { context: string; controller: AbortController } | undefined;

export function pinWorkspaceContext(context: string) {
  pinned ??= { context, controller: new AbortController() };
  return pinned.context === context && !pinned.controller.signal.aborted;
}

export function activeWorkspaceContext() {
  if (!pinned || pinned.controller.signal.aborted) return undefined;
  return { context: pinned.context, signal: pinned.controller.signal };
}

export function stopWorkspaceContext(reason: "changed" | "login" | "navigation" = "changed") {
  pinned?.controller.abort(reason);
}

export function reloadRestoredWorkspace(onHide?: () => void) {
  const hide = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    document.documentElement.hidden = true;
    onHide?.();
  };
  const restore = (event: PageTransitionEvent) => {
    if (event.persisted) window.location.reload();
  };
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", restore);
  return () => {
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", restore);
  };
}

export function currentCrmDestination() {
  const { pathname, search, hash } = window.location;
  return workspaceDestination(stripLocale(pathname).pathname + search + hash);
}

export function currentLocalePath(path: string) {
  return `/${stripLocale(window.location.pathname).locale}${path}`;
}

export function rememberSignInReturn(destination: string | null) {
  try {
    if (destination) window.sessionStorage.setItem(SIGN_IN_RETURN, destination);
    else window.sessionStorage.removeItem(SIGN_IN_RETURN);
  } catch { /* The user can reopen the original link. */ }
}

export function consumeSignInReturn() {
  try {
    const destination = window.sessionStorage.getItem(SIGN_IN_RETURN);
    window.sessionStorage.removeItem(SIGN_IN_RETURN);
    if (destination?.startsWith("/invite?token=")) {
      const token = new URLSearchParams(destination.split("?")[1]).get("token");
      if (token) return `/invite?token=${encodeURIComponent(token)}`;
    }
    if (destination === "/workspaces") return destination;
    return workspaceDestination(destination);
  } catch {
    return null;
  }
}
