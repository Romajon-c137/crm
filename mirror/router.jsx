import { forwardRef, useSyncExternalStore } from "react";

let path = "/pipeline";
const entries = [];
const listeners = new Set();
const listen = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const current = () => path;
const usePath = () => useSyncExternalStore(listen, current);
export function unavailable() {
  window.dispatchEvent(new Event("demo:upgrade"));
}
export function getPathname(input) {
  const href = input?.href ?? input;
  return typeof href === "string"
    ? href
    : href.pathname + "?" + new URLSearchParams(href.query);
}
function navigate(href, replace = false) {
  let next = getPathname(href).replace(/^\/(ru|en)(?=\/)/, "");
  if (next === "/chat") next += "?deal=list";
  if (
    !/^\/(pipeline|tasks|settings|roles|reports|contacts|audit-logs|chat|calls|activities)([/?]|$)/.test(
      next,
    )
  )
    return unavailable();
  if (next === path) return;
  if (!replace) entries.push(path);
  path = next;
  listeners.forEach((f) => f());
}
const router = {
  push: (href) => navigate(href),
  replace: (href) => navigate(href, true),
  back: () => navigate(entries.pop() || "/pipeline", true),
  prefetch() {},
  refresh() {},
};
export const useRouter = () => router;
export function usePathname() {
  return usePath().split("?")[0];
}
export function useSearchParams() {
  const p = usePath();
  return new URLSearchParams(p.split("?")[1]);
}
export function useParams() {
  const [, section, id, pipelineId] = usePathname().split("/");
  return {
    locale: document.documentElement.lang,
    id: section === "pipeline" && id === "board" ? undefined : id,
    pipelineId,
  };
}
export const redirect = router.replace;
export const Link = forwardRef(function Link(
  { href, onClick, replace, prefetch, scroll, locale, ...props },
  ref,
) {
  return (
    <a
      {...props}
      ref={ref}
      href={"#" + getPathname(href)}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        e.preventDefault();
        navigate(href, replace);
      }}
    />
  );
});
export default Link;
export function setupNavigation() {
  for (const method of ["replaceState", "pushState"])
    window.history[method] = (_, __, url) => {
      if (url == null) return;
      const changed = new URL(url, window.location.href);
      navigate(
        (changed.pathname === "/workspace-demo.html"
          ? path.split("?")[0]
          : changed.pathname) + changed.search,
        method === "replaceState",
      );
    };
  window.open = () => {
    unavailable();
    return null;
  };
  document.addEventListener("click", (event) => {
    const anchor = event.target.closest("a");
    if (!anchor || event.defaultPrevented) return;
    event.preventDefault();
    if (anchor.hash?.startsWith("#/")) navigate(anchor.hash.slice(1));
    else unavailable();
  });
}
