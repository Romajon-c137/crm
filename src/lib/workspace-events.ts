const WORKSPACE_CHANGE = "crm-workspace-change";

function openWorkspaceChannel() {
  try {
    return typeof BroadcastChannel === "function" ? new BroadcastChannel(WORKSPACE_CHANGE) : null;
  } catch {
    // Some browser policies expose the API but deny access to it.
    return null;
  }
}

export function watchWorkspaceChange(listener: () => void) {
  const channel = openWorkspaceChannel();
  const onStorage = (event: StorageEvent) => {
    if (event.key === WORKSPACE_CHANGE) listener();
  };
  window.addEventListener("storage", onStorage);
  channel?.addEventListener("message", listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    channel?.close();
  };
}

export function announceWorkspaceChange() {
  const channel = openWorkspaceChannel();
  if (channel) {
    try {
      channel.postMessage(null);
      return;
    } catch {
      // Fall back to a storage event if the channel is no longer usable.
    } finally {
      channel.close();
    }
  }
  try {
    window.localStorage.setItem(WORKSPACE_CHANGE, Date.now().toString());
  } catch { /* The dashboard also checks the server on focus and at intervals. */ }
}
