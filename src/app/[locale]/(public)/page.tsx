"use client";

import "@fontsource-variable/manrope";
import Image from "next/image";
import { Accordion, Tabs } from "radix-ui";
import { motion, MotionConfig } from "framer-motion";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Story from "./Story";
import s from "./studio.module.css";
import device from "./demo/Device.module.css";
import { BRAND } from "@/lib/brand";
import { useState, useEffect, useRef } from "react";

import dynamic from "next/dynamic";
import { BrandLogo } from "@/components/BrandLogo";
import { Link } from "@/i18n/navigation";
import { useLocale, useTranslations } from "next-intl";
import { CookieSettings } from "./CookieSettings";
import { useQuery } from "@tanstack/react-query";
import { authService } from "@/services/auth.service";
import {
  ArrowRight,
  ArrowUpRight,
  History,
  MessagesSquare,
  Moon,
  ShieldCheck,
  Sun,
  Plus,
  Phone,
  Play,
  Menu,
  X,
} from "lucide-react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";

const views = ["pipeline", "contacts", "tasks", "calls", "reports"];
const Demo = dynamic(() => import("./demo/Demo"), { ssr: false });

function DemoSection({ destination }: { destination: string }) {
  const anchor = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setReady(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px" },
    );
    if (anchor.current) observer.observe(anchor.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const el = anchor.current;
    if (!el) return;
    gsap.registerPlugin(ScrollTrigger);
    const target = el.querySelector<HTMLElement>("#ai-demo");
    if (!target) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const draw = () => {
      const rect = el.getBoundingClientRect();
      const view = target.clientHeight;
      const progress = Math.max(
        0,
        Math.min(1, -rect.top / Math.max(1, rect.height - view)),
      );
      const zoom = reduce.matches
        ? Number(progress >= 0.5)
        : progress > 0.995
          ? 1
          : progress * progress * (3 - 2 * progress);
      el.style.setProperty("--rest", String(1 - zoom));
      el.style.setProperty("--rim", String(Math.min(1, (1 - zoom) * 2)));
      el.toggleAttribute("data-open", zoom >= 0.995);
      el.toggleAttribute("data-zooming", zoom >= 0.2);
      el.toggleAttribute(
        "data-focus",
        rect.top < 92 && rect.bottom > view * 0.68,
      );
    };
    const trigger = ScrollTrigger.create({
      trigger: el,
      start: "top bottom",
      end: "bottom top",
      onUpdate: draw,
      onRefresh: draw,
    });
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    reduce.addEventListener("change", draw);
    draw();
    return () => {
      trigger.kill();
      observer.disconnect();
      reduce.removeEventListener("change", draw);
    };
  }, []);
  return (
    <div ref={anchor} className={device.track} data-device="">
      <div id="ai-demo" className={device.target} aria-hidden="true" />
      {ready && <Demo destination={destination} />}
    </div>
  );
}

export default function LandingPage() {
  const t = useTranslations("showcase");
  const legal = useTranslations("legal");
  const { data: account } = useQuery({
    queryKey: ["auth", "workspaces", "landing"],
    queryFn: ({ signal }) =>
      authService.workspaces({ signal, redirectOnUnauthorized: false }),
    staleTime: 0,
  });
  const workspaceHome = account?.workspaces.some(
    (workspace) =>
      workspace.id === account.activeTenantId && workspace.status === "ACTIVE",
  )
    ? "/pipeline"
    : "/workspaces";
  const [theme, setTheme] = useState("light");

  const locale = useLocale();
  const l = useTranslations("studio");
  const root = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);
  const tabs = l.raw("tabs") as string[][];
  const destination = account ? workspaceHome : "/register";
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const media = gsap.matchMedia();
    media.add(
      "(prefers-reduced-motion: no-preference)",
      () => {
        gsap.from("[data-intro]", {
          y: 24,
          opacity: 0,
          duration: 0.68,
          stagger: 0.085,
          ease: "power3.out",
          clearProps: "all",
        });
        gsap.from("[data-glass]", {
          clipPath: "inset(0 0 100% 0)",
          scale: 0.96,
          opacity: 0,
          duration: 1.22,
          ease: "power2.out",
        });
        gsap.from("[data-orbit]", {
          rotation: -110,
          scale: 0.7,
          opacity: 0,
          duration: 1.4,
          stagger: 0.08,
          ease: "power3.out",
        });
        gsap.to("[data-orbit]", {
          rotation: 75,
          scrollTrigger: {
            trigger: "[data-hero]",
            start: "top top",
            end: "bottom top",
            scrub: 0.7,
          },
        });
        gsap.to("[data-glass]", {
          yPercent: 7,
          ease: "none",
          scrollTrigger: {
            trigger: "[data-hero]",
            start: "top top",
            end: "bottom top",
            scrub: 0.45,
          },
        });
        gsap.utils.toArray<HTMLElement>("[data-rise]").forEach((el) => {
          gsap.from(el, {
            y: 32,
            opacity: 0.25,
            duration: 0.7,
            ease: "power2.out",
            scrollTrigger: { trigger: el, start: "top 94%", once: true },
          });
        });
      },
      root,
    );
    return () => media.revert();
  }, []);
  const action = (
    <Link className={s.primary} href={destination}>
      {account ? t("open") : t("create")}
      <ArrowUpRight size={19} />
    </Link>
  );
  const demo = (
    <a className={s.secondary} href="#ai-demo">
      <Play size={15} fill="currentColor" />
      {l("demo")}
    </a>
  );
  const links = (
    <>
      <a href="#features">{l("product")}</a>
      <a href="#journey">{t("nav")}</a>
      <a href="#roles-matrix">{l("team")}</a>
      <a href="#faq">FAQ</a>
    </>
  );
  return (
    <MotionConfig reducedMotion="user">
      <div className={s.site} data-landing-theme={theme} ref={root}>
        <header data-site-bar="" className={s.bar}>
          <Link href="/" className={s.brand}>
            <Image alt="" src="/logo.svg" width={34} height={34} />
            {BRAND} CRM
          </Link>
          <nav>{links}</nav>
          <div className={s.tools}>
            <button
              aria-label={t("theme")}
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            >
              {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <LanguageSwitcher className="w-auto border-none bg-transparent shadow-none" />
            <Link className={s.login} href={account ? workspaceHome : "/login"}>
              {account ? t("open") : t("login")}
              <ArrowUpRight size={16} />
            </Link>
            <button
              className={s.menu}
              aria-expanded={menu}
              aria-label={t("nav")}
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
          {menu && (
            <nav className={s.fly} onClick={() => setMenu(false)}>
              {links}
            </nav>
          )}
        </header>
        <main>
          <div className={s.sky}>
            <section className={s.hero} data-hero="">
              <div className={s.copy}>
                <div data-intro="" className={s.label}>
                  <i />
                  {l("eyebrow")}
                </div>
                <h1 data-intro="">
                  {t("title")}
                  <br />
                  <em>{t("accent")}</em>
                </h1>
                <p data-intro="">{l("intro")}</p>
                <div data-intro="" className={s.actions}>
                  {action}
                  {demo}
                </div>
              </div>
              <div className={s.art} aria-hidden="true">
                <div data-orbit="" className={s.orbit} />
                <div data-orbit="" className={s.orbit} />
                <Image
                  data-glass=""
                  alt=""
                  src="/stag.webp"
                  width={1254}
                  height={1254}
                  unoptimized
                  priority
                />
              </div>
            </section>
            <div className={s.wrap}>
              <div className={s.demoTitle}>
                <span>
                  <i />
                  {l("live")}
                </span>
                <small>{l("hint")}</small>
              </div>
            </div>
            <DemoSection destination={destination} />
          </div>
          <section className={s.block} id="journey">
            <h2 data-rise="">{l("journey")}</h2>
            <Story copy={l.raw("steps")} />
          </section>
          <section className={s.product} id="features">
            <div className={s.wrap}>
              <h2 data-rise="">
                {l("product")} <em>Deer CRM</em>
              </h2>
              <Tabs.Root defaultValue="pipeline">
                <Tabs.List className={s.tabs} aria-label={l("product")}>
                  {views.map((id, i) => (
                    <Tabs.Trigger key={id} value={id}>
                      {tabs[i][0]}
                    </Tabs.Trigger>
                  ))}
                </Tabs.List>
                {views.map((id, i) => (
                  <Tabs.Content value={id} key={id}>
                    <motion.div
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.35 }}
                    >
                      <p>{tabs[i][1]}</p>
                      <picture>
                        <source
                          media="(max-width: 760px)"
                          srcSet={`/showcase/${locale}-${id}-mobile.png`}
                        />
                        <Image
                          unoptimized
                          width={1440}
                          height={900}
                          alt={tabs[i][0]}
                          src={`/showcase/${locale}-${id}.png`}
                        />
                      </picture>
                    </motion.div>
                  </Tabs.Content>
                ))}
              </Tabs.Root>
            </div>
          </section>
          <section id="roles-matrix" className={s.block}>
            <div className={s.split} data-rise="">
              <div>
                <div className={s.label}>{l("channels")}</div>
                <h2>{l("links")}</h2>
                <p>{l("connect")}</p>
              </div>
              <div className={s.network}>
                <span>
                  <MessagesSquare color="#139b68" />
                  WhatsApp
                </span>
                <Image alt="Deer CRM" src="/logo.svg" width={92} height={92} />
                <span>
                  <Phone color="#4474ff" />
                  {l("call")}
                </span>
              </div>
            </div>
            <div className={s.access} data-rise="">
              <h2>{l("security")}</h2>
              <article>
                <ShieldCheck />
                <h3>{t("access")}</h3>
                <p>{t("accessText")}</p>
              </article>
              <article id="audit-logs">
                <History />
                <h3>{t("history")}</h3>
                <p>{t("historyText")}</p>
              </article>
            </div>
          </section>
          <section id="faq" className={s.faq}>
            <h2 data-rise="">{l("questions")}</h2>
            <Accordion.Root type="single" collapsible>
              {(legal.raw("faq") as string[][]).map(([q, a]) => (
                <Accordion.Item value={q} key={q}>
                  <Accordion.Header>
                    <Accordion.Trigger>
                      {q}
                      <Plus size={22} />
                    </Accordion.Trigger>
                  </Accordion.Header>
                  <Accordion.Content className={s.answer}>
                    <p>{a}</p>
                  </Accordion.Content>
                </Accordion.Item>
              ))}
            </Accordion.Root>
          </section>
          <section className={s.final}>
            <Image
              alt=""
              src="/stag.webp"
              width={440}
              height={440}
              unoptimized
            />
            <div data-rise="">
              <h2>{l("final")}</h2>
              <div className={s.actions}>
                {action}
                {demo}
              </div>
            </div>
          </section>
        </main>
        <footer className={s.footer}>
          <BrandLogo size="landing" />
          <nav>{links}</nav>
          <a href="mailto:sales.nstore@gmail.com">
            {t("contact")} <ArrowRight size={17} />
          </a>
          {process.env.NODE_ENV === "development" && (
            <nav>
              {(["privacy", "terms", "cookies"] as const).map((doc) => (
                <Link key={doc} href={`/legal/${doc}`}>
                  {legal(`${doc}.title`)}
                </Link>
              ))}
            </nav>
          )}
          {process.env.NEXT_PUBLIC_VERCEL_ANALYTICS === "true" && (
            <CookieSettings />
          )}
        </footer>
      </div>
    </MotionConfig>
  );
}
