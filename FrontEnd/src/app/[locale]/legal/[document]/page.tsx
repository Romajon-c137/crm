import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { BrandLogo } from "@/components/BrandLogo";
import { documents, supportEmail } from "@/lib/public-documents";

type Props = { params: Promise<{ locale: string; document: string }> };
export const dynamicParams = false;

export function generateStaticParams() {
  return documents.map(document => ({ document }));
}

async function getDocument({ params }: Props) {
  const { locale, document } = await params;
  const key = documents.find(item => item === document);
  if (!key) notFound();
  const t = await getTranslations({ locale, namespace: "legal" });
  return { t, key, locale };
}

export async function generateMetadata(props: Props) {
  const { t, key, locale } = await getDocument(props);
  const path = (lang: string) => `/${lang}/legal/${key}`;
  const title = t(`${key}.title`);
  return {
    title: { absolute: `${title} — Deer CRM` },
    description: t(`${key}.summary`),
    robots: { index: true, follow: true },
    alternates: { canonical: path(locale), languages: { ru: path("ru"), en: path("en") } },
    openGraph: { title, description: t(`${key}.summary`), url: path(locale) },
  };
}

export default async function LegalDocument(props: Props) {
  const { t, key, locale } = await getDocument(props);
  const sections = t.raw(`${key}.sections`) as [string, string][];
  const other = locale === "ru" ? "en" : "ru";
  const subject = key === "data-deletion" ? t("deleteSubject") : "Deer CRM";
  return (
    <main className="mx-auto max-w-3xl px-5 py-7 sm:py-12">
      <header className="flex items-center justify-between border-b pb-6">
        <Link href="/" aria-label={t("back")}><BrandLogo /></Link>
        <a className="text-sm font-medium text-primary hover:underline" href={`/${other}/legal/${key}`} lang={other}>
          {other === "en" ? "English" : "Русский"}
        </a>
      </header>
      <article className="py-9">
        <p className="text-sm text-muted-foreground">{t("updated")}</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">{t(`${key}.title`)}</h1>
        <p className="mt-4 leading-7 text-muted-foreground">{t(`${key}.summary`)}</p>
        <aside className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl bg-muted p-5 text-sm">
          <span className="font-semibold">{t("support")}</span>
          <a className="break-all text-primary underline underline-offset-4" href={`mailto:${supportEmail}?subject=${encodeURIComponent(subject)}`}>{supportEmail}</a>
          {key !== "data-deletion" && <Link className="text-primary underline underline-offset-4" href="/legal/data-deletion">{t("data-deletion.title")}</Link>}
        </aside>
        {sections.map(([title, text]) => (
          <section className="mt-8" key={title}>
            <h2 className="text-xl font-semibold">{title}</h2>
            <p className="mt-2 leading-7">{text}</p>
          </section>
        ))}
      </article>
      <nav className="flex flex-wrap gap-4 border-t pt-6 text-sm text-primary underline underline-offset-4">
        <Link href="/">{t("back")}</Link>
        {documents.filter(doc => doc !== key).map(doc => (
          <Link key={doc} href={`/legal/${doc}`}>{t(`${doc}.title`)}</Link>
        ))}
      </nav>
    </main>
  );
}
