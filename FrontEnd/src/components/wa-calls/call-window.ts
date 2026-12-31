import { useCallback, useEffect, useRef, useState } from "react";

type DocumentPiP = {
  requestWindow: (options: { width: number; height: number }) => Promise<Window>;
};
type Surface = { window: Window; root: HTMLElement; close: () => void };
const pipApi = () =>
  typeof window !== "undefined" &&
  !window.matchMedia("(max-width: 767px), (hover: none) and (pointer: coarse)").matches
    ? (window as Window & { documentPictureInPicture?: DocumentPiP }).documentPictureInPicture
    : undefined;

// Only the view moves into the browser's always-on-top document. The opener
// continues to own the call, audio, WebRTC and recording throughout.
export function useCallWindow(active: boolean, video: boolean) {
  const [surface, setSurface] = useState<Surface>();
  const current = useRef<Surface | undefined>(undefined);
  const pending = useRef(false);
  const epoch = useRef(0);
  const enabled = useRef(active);
  enabled.current = active;
  const close = useCallback(() => {
    ++epoch.current;
    const previous = current.current;
    current.current = undefined;
    previous?.close();
    setSurface(undefined);
  }, []);
  const open = useCallback(async (): Promise<boolean> => {
    const api = pipApi();
    if (!api || !enabled.current) return false;
    if (current.current && !current.current.window.closed) return true;
    if (pending.current) return true;
    pending.current = true;
    const token = epoch.current;
    let win: Window | undefined;
    try {
      // Called synchronously in the user gesture or Chrome's Media Session
      // event; do not put a network/animation await before requestWindow.
      win = await api.requestWindow({ width: video ? 525 : 375, height: video ? 465 : 340 });
      if (epoch.current !== token || !enabled.current || win.closed) {
        win.close();
        return false;
      }
      const doc = win.document;
      doc.documentElement.lang = document.documentElement.lang;
      doc.title = "Deer CRM · WhatsApp";
      const base = doc.createElement("base");
      base.href = document.baseURI;
      doc.head.append(base);
      for (const node of document.head.querySelectorAll('link[rel="stylesheet"], style'))
        doc.head.append(doc.importNode(node, true));
      if (!doc.head.querySelector('link[href*="theme.css"]')) {
        const theme = doc.createElement("link");
        theme.rel = "stylesheet";
        theme.href = new URL("/theme.css", window.location.origin).href;
        doc.head.append(theme);
      }
      const syncTheme = () => {
        const source = document.documentElement;
        doc.documentElement.className = source.className;
        doc.documentElement.style.cssText = source.style.cssText;
        for (const attr of [...doc.documentElement.attributes])
          if (attr.name.startsWith("data-") && !source.hasAttribute(attr.name))
            doc.documentElement.removeAttribute(attr.name);
        for (const attr of [...source.attributes])
          if (attr.name.startsWith("data-")) doc.documentElement.setAttribute(attr.name, attr.value);
      };
      syncTheme();
      const observer = new MutationObserver(syncTheme);
      observer.observe(document.documentElement, { attributes: true });
      doc.body.style.margin = "0";
      doc.body.style.background = "#0d1016";
      const root = doc.createElement("div");
      doc.body.append(root);
      const child = win;
      const previous: Surface = {
        root,
        window: child,
        close() {
          observer.disconnect();
          child.removeEventListener("pagehide", gone);
          if (!child.closed) child.close();
        },
      };
      function gone() {
        observer.disconnect();
        if (current.current === previous) {
          current.current = undefined;
          setSurface(undefined);
        }
      }
      child.addEventListener("pagehide", gone, { once: true });
      current.current = previous;
      setSurface(previous);
      return true;
    } catch {
      win?.close();
      return false;
    } finally {
      pending.current = false;
    }
  }, [video]);

  useEffect(() => {
    if (!active) {
      close();
      return;
    }
    if (!pipApi() || !navigator.mediaSession) return;
    const action = "enterpictureinpicture" as MediaSessionAction;
    try {
      navigator.mediaSession.setActionHandler(action, () => { void open(); });
    } catch {
      // Manual PiP is still available on browsers without Automatic PiP.
      return;
    }
    return () => {
      try { navigator.mediaSession.setActionHandler(action, null); } catch {}
    };
  }, [active, close, open]);
  useEffect(() => () => { ++epoch.current; current.current?.close(); }, []);
  return { surface, open, close };
}
