const crmRoute = /^\/(?:dashboard|calls|campaigns|activities|audit-logs|chat|contacts(?:\/[\w-]+)?|employees\/[\w-]+|pipeline(?:\/(?:board\/)?[\w-]+)?|reports|roles|settings|tasks)\/?$/;

export function workspaceDestination(value: string | null): string | null {
  if (!value || value.length > 2048) return null;
  const pathname = value.split(/[?#]/, 1)[0];
  if (!crmRoute.test(pathname)) return null;
  return pathname.replace(/\/$/, "") + value.slice(pathname.length);
}

export function workspaceSelectionPath(destination: string | null, changed = false) {
  const params = new URLSearchParams();
  const next = workspaceDestination(destination);
  if (next) params.set("next", next);
  if (changed) params.set("changed", "1");
  return params.size ? `/workspaces?${params}` : "/workspaces";
}

export function workspaceRequestScope(method: string, url: string) {
  const path = url.split(/[?#]/, 1)[0].replace(/^\/+|\/+$/g, "");
  if (method.toUpperCase() === "POST" && /^phone\/(preview|verify|code|accept|reset|google)$/.test(path)) return "account";
  if (method.toUpperCase() === "DELETE" && /^auth\/sessions\/[a-f0-9-]{36}$/i.test(path)) return "account";
  switch (`${method.toUpperCase()} ${path}`) {
    case "GET auth/security":
    case "GET auth/workspaces":
    case "POST auth/login":
    case "POST auth/register":
    case "POST auth/logout":
    case "POST auth/refresh-token":
    case "POST auth/forgot-password":
    case "POST auth/reset-password":
    case "POST invitations/accept":
    case "POST invitations/accept-existing":
      return "account";
    case "POST auth/workspaces":
    case "POST auth/workspaces/select":
      return "selection";
    default:
      return method.toUpperCase() === "GET" && /^invitations\/verify\/[^/]+$/.test(path)
        ? "account"
        : "workspace";
  }
}
