import { BRAND } from "@/lib/brand";
import { getRequestConfig } from "next-intl/server";
import { hasLocale } from "next-intl";
import { routing } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested)
    ? requested
    : routing.defaultLocale;

  const template = (await import(`../../messages/${locale}.json`)).default;
  const messages = JSON.parse(JSON.stringify(template).replaceAll("__BRAND__", BRAND));
  return {
    locale,
    messages,
  };
});
