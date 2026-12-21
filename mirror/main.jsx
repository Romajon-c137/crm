import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { Toaster } from "sonner";
import Layout from "@/app/[locale]/(dashboard)/layout";
import Pipeline from "@/app/[locale]/(dashboard)/pipeline/page";
import Deal from "@/app/[locale]/(dashboard)/pipeline/[id]/page";
import Contacts from "@/app/[locale]/(dashboard)/contacts/page";
import Contact from "@/app/[locale]/(dashboard)/contacts/[id]/page";
import Chat from "@/app/[locale]/(dashboard)/chat/page";
import Tasks from "@/app/[locale]/(dashboard)/tasks/page";
import Settings from "@/app/[locale]/(dashboard)/settings/page";
import Reports from "@/app/[locale]/(dashboard)/reports/page";
import Roles from "@/app/[locale]/(dashboard)/roles/page";
import Audit from "@/app/[locale]/(dashboard)/audit-logs/page";
import Calls from "@/app/[locale]/(dashboard)/calls/page";
import Activities from "@/app/[locale]/(dashboard)/activities/page";
import ru from "../messages/ru.json";
import en from "../messages/en.json";
import { BRAND } from "@/lib/brand";
import { usePathname, setupNavigation } from "./router";
import { start, client } from "./api";

function Page() {
  const [, section, id] = usePathname().split("/");
  const Screen =
    {
      pipeline: id && id !== "board" ? Deal : Pipeline,
      contacts: id ? Contact : Contacts,
      chat: Chat,
      tasks: Tasks,
      settings: Settings,
      reports: Reports,
      roles: Roles,
      "audit-logs": Audit,
      calls: Calls,
      activities: Activities,
    }[section] ?? Pipeline;
  return <Screen />;
}
window.addEventListener("message", function init(event) {
  if (
    parent === window ||
    event.source !== parent ||
    event.data?.type !== "demo" ||
    !event.ports[0]
  )
    return;
  window.removeEventListener("message", init);
  const port = event.ports[0],
    locale = event.data.locale === "en" ? "en" : "ru";
  document.documentElement.lang = locale;
  // Sidebar and install hints are private to this frame. Never inherit account cookies.
  Object.defineProperty(document, "cookie", { value: "", writable: true });
  window.addEventListener("demo:upgrade", () => {
    port.postMessage({ type: "upgrade" });
  });
  setupNavigation();
  start(event.data.state, port);
  const messages = JSON.parse(
    JSON.stringify(locale === "ru" ? ru : en).replaceAll("__BRAND__", BRAND),
  );
  messages.pipeline.toolbar.searchPlaceholder = messages.interactive.demoSearch;
  createRoot(document.getElementById("root")).render(
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
      timeZone="Asia/Bishkek"
    >
      <QueryClientProvider client={client}>
        <Layout>
          <Page />
        </Layout>
        <Toaster position="top-right" richColors />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.querySelector('[role="dialog"]'))
      port.postMessage({ type: "exit" });
  });
  port.postMessage({ type: "ready" });
});
