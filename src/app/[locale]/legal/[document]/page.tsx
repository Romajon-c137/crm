import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { BrandLogo } from "@/components/BrandLogo";

const documents = ["privacy", "terms", "cookies"] as const;
type Props = { params: Promise<{ locale: string; document: string }> };

// Only the explicitly listed draft routes should exist during development.
export const dynamicParams = false;

export function generateStaticParams() {
  if (process.env.NODE_ENV !== "development") return [];
  return documents.map((document) => ({ document }));
}

async function getDocument({ params }: Props) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { locale, document } = await params;
  const key = documents.find((item) => item === document);
  if (!key) notFound();
  const t = await getTranslations({ locale, namespace: "legal" });
  return { t, key, locale };
}

export async function generateMetadata(props: Props) {
  const { t, key, locale } = await getDocument(props);
  return {
    title: t(`${key}.title`),
    robots: { index: false, follow: false },
    alternates: { canonical: `/${locale}/legal/${key}` },
  };
}

export default async function LegalDocument(props: Props) {
  const { t, key } = await getDocument(props);
  const sections = t.raw(`${key}.sections`) as [string, string][];
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 sm:py-16">
      <Link href="/" aria-label={t("back")}><BrandLogo /></Link>
      <p className="mt-10 text-sm text-muted-foreground">{t("draft")}</p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">{t(`${key}.title`)}</h1>
      {sections.map(([title, text]) => (
        <section className="mt-8" key={title}>
          <h2 className="text-xl font-semibold">{title}</h2>
          <p className="mt-2 leading-7">{text}</p>
        </section>
      ))}
      <nav className="mt-10 flex flex-wrap gap-4 border-t pt-6 text-sm text-primary underline">
        <Link href="/">{t("back")}</Link>
        {documents.filter((doc) => doc !== key).map((doc) => (
          <Link key={doc} href={`/legal/${doc}`}>{t(`${doc}.title`)}</Link>
        ))}
      </nav>
    </main>
  );
}
