import type { MetadataRoute } from "next";
import { routing } from "@/i18n/routing";

export default function sitemap(): MetadataRoute.Sitemap {
  const site = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const languages = Object.fromEntries(
    routing.locales.map((locale) => [locale, new URL(`/${locale}`, site).href]),
  );
  return routing.locales.map((locale) => ({
    url: languages[locale],
    alternates: { languages },
  }));
}
