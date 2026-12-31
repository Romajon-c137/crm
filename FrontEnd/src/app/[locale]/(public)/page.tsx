"use client";

import { documents } from "@/lib/public-documents";
import { BRAND } from "@/lib/brand";
import { useState, useEffect, useRef } from "react";

import dynamic from "next/dynamic";
import { BrandLogo } from "@/components/BrandLogo";
import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { CookieSettings } from "./CookieSettings";
import { useQuery } from "@tanstack/react-query";
import { authService } from "@/services/auth.service";
import { ArrowRight, History, MessagesSquare, Moon, ShieldCheck, Sun } from "lucide-react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";

const Demo = dynamic(() => import("./demo/Demo"), { ssr: false });

function DemoSection({ destination }: { destination: string }) {
  const anchor = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setReady(true);
        observer.disconnect();
      }
    }, { rootMargin: "240px" });
    if (anchor.current) observer.observe(anchor.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={anchor} id="ai-demo" className="min-h-[620px] scroll-mt-4 rounded-2xl bg-muted">
      {ready && <Demo destination={destination} />}
    </div>
  );
}

export default function LandingPage() {
  const t = useTranslations("showcase");
  const legal = useTranslations("legal");
  const { data: account } = useQuery({
    queryKey: ["auth", "workspaces", "landing"],
    queryFn: ({ signal }) => authService.workspaces({ signal, redirectOnUnauthorized: false }),
    staleTime: 0,
  });
  const workspaceHome = account?.workspaces.some(
    (workspace) => workspace.id === account.activeTenantId && workspace.status === "ACTIVE",
  ) ? "/pipeline" : "/workspaces";
  const [theme, setTheme] = useState("light");

  const action = (
    <Link href={account ? workspaceHome : "/register"}
      className="inline-flex min-h-12 items-center justify-center gap-3 rounded-xl bg-[#2354c5] px-6 font-semibold text-white transition-colors hover:bg-[#193e9a]">
      {account ? t("open") : t("create")} <ArrowRight size={18} />
    </Link>
  );
  return (
    <div data-landing-theme={theme} className="min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-7xl items-center justify-between gap-1 px-3 py-4 sm:px-8">
        <Link href="/" className="flex items-center gap-1 text-sm font-bold tracking-tight sm:gap-2 sm:text-xl">
          <BrandLogo size="landing" />
        </Link>
        <nav className="hidden gap-9 text-sm font-medium lg:flex">
          <a href="#features">{t("nav")}</a><a href="#roles-matrix">{t("team")}</a><a href="#faq">FAQ</a>
        </nav>
        <div className="flex items-center gap-1 sm:gap-4">
          <button type="button" className="grid size-10 place-items-center rounded-full hover:bg-muted" aria-label={t("theme")}
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
            {theme === "light" ? <Moon size={17}/> : <Sun size={17}/>}
          </button>
          <LanguageSwitcher />
          <Link className="rounded-lg border px-2 py-2 text-sm font-semibold hover:bg-muted sm:px-5" href={account ? workspaceHome : "/login"}>
            {account ? t("open") : t("login")}
          </Link>
        </div>
      </header>
      <main>
        <div className="bg-[radial-gradient(ellipse_at_50%_75%,rgba(80,135,255,0.19),transparent_72%)] px-4 pb-12 sm:px-8">
          <section className="mx-auto max-w-5xl pb-12 pt-12 text-center md:pt-20">
            <h1 className="text-balance text-[clamp(2.5rem,6vw,5.7rem)] font-semibold leading-[1.04] tracking-[-0.055em]">
              {t("title")} <span className="text-[#3972e5]">{t("accent")}</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-pretty text-base leading-relaxed text-muted-foreground md:text-xl">{t("lead")}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              {action}
              <a href="#ai-demo" className="inline-flex min-h-12 items-center rounded-xl border bg-card px-6 font-semibold hover:bg-muted">{t("demo")}</a>
            </div>
          </section>
          <section id="features" className="mx-auto max-w-7xl">
            <DemoSection destination={account ? workspaceHome : "/register"} />
          </section>
        </div>
        <section id="roles-matrix" className="mx-auto max-w-6xl px-6 py-16 md:py-24">
          <h2 className="text-3xl font-semibold tracking-tight md:text-5xl">{t("teamTitle")}</h2>
          <div className="mt-10 grid gap-8 md:grid-cols-3">
            {([{key:"chat",Icon:MessagesSquare},{key:"access",Icon:ShieldCheck},{key:"history",Icon:History}] as const).map(({key,Icon}) => (
              <article key={key} id={key === "history" ? "audit-logs" : undefined} className="border-t pt-6">
                <Icon className="mb-5 text-primary"/><h3 className="text-xl font-semibold">{t(key)}</h3>
                <p className="mt-3 leading-relaxed text-muted-foreground">{t(`${key}Text`)}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="mx-auto max-w-3xl px-6 pb-14">
          <h2 className="text-2xl font-semibold tracking-tight">{legal("whatsappTitle")}</h2>
          <p className="mt-3 leading-7 text-muted-foreground">{legal("whatsappInfo")}</p>
          <Link href="/legal/privacy" className="mt-3 inline-block text-primary underline underline-offset-4">{legal("privacy.title")}</Link>
        </section>
        <section id="faq" className="mx-auto max-w-3xl px-6 pb-20">
          <h2 className="mb-8 text-3xl font-semibold tracking-tight">{legal("faqTitle")}</h2>
          {(legal.raw("faq") as [string,string][]).map(([question,answer]) => (
            <details key={question} className="border-b py-5">
              <summary className="cursor-pointer font-medium">{question}</summary>
              <p className="pt-4 leading-relaxed text-muted-foreground">{answer}</p>
            </details>
          ))}
        </section>
        <section className="bg-muted px-5 py-16 text-center">
          <h2 className="mb-7 text-3xl font-semibold tracking-tight md:text-4xl">{t("cta")}</h2>{action}
        </section>
      </main>
      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-10 text-sm">
        <strong>{BRAND} CRM</strong>

        <nav className="mb-4 flex flex-wrap justify-center gap-x-6 gap-y-3 text-sm text-muted-foreground">
          {documents.map((doc) => (
            <Link className="hover:underline" key={doc} href={`/legal/${doc}`}>{legal(`${doc}.title`)}</Link>
              ))}
        </nav>

        {process.env.NEXT_PUBLIC_VERCEL_ANALYTICS === "true" && <CookieSettings />}
      </footer>
    </div>
  );
}
