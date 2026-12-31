import type { MetadataRoute } from "next";
import { routing } from "@/i18n/routing";
import { documents } from "@/lib/public-documents";

export default function sitemap(): MetadataRoute.Sitemap {
  const site = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  return ["", ...documents.map(doc => `/legal/${doc}`)].flatMap(path => {
    const languages = Object.fromEntries(
      routing.locales.map(locale => [locale, new URL(`/${locale}${path}`, site).href]),
    );
    return routing.locales.map(locale => ({
      url: languages[locale],
      alternates: { languages },
    }));
  });
}
