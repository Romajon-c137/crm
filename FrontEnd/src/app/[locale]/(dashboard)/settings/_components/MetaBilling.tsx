"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Wallet } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { axiosInstance } from "@/lib/api";
import { budgetLevel, freeReplies, messageCost, parseBudget } from "./MetaBilling.model";

const categories = ["service", "utility", "authentication", "marketing"] as const;
type Category = (typeof categories)[number];
type Stats = { sent: number; delivered: number; today: number; cost: number; unknown: number };
type Billing = {
  month: string;
  currentMonth: string;
  budget: number | null;
  rates: Record<Category, number>;
  freeTier: number;
  usdToKgs: number;
  totals: Stats;
  numbers: (Stats & { id: string; label: string; freeRemaining: number })[];
  managers: (Stats & { label: string | null })[];
};
const billingUrl = "https://business.facebook.com/billing_hub";
const pricingUrl = "https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing";

export function MetaPaymentLink() {
  const t = useTranslations("settings.metaBilling");
  return (
    <a className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline" href={billingUrl} target="_blank" rel="noopener noreferrer">
      {t("openBilling")} <ArrowUpRight className="size-4" aria-hidden="true" />
    </a>
  );
}

export function MetaBillingTabs({ tenantId, children, templates }: { tenantId: string; templates: React.ReactNode; children: React.ReactNode }) {
  const t = useTranslations("settings.metaBilling");
  const params = useSearchParams();
  const view = params.get("view");
  const router = useRouter();
  const tab = view === "templates" || view === "report" || view === "pricing" ? view : "connection";
  function selectTab(next: string) {
    if (next === tab) return;
    const query = new URLSearchParams(params.toString());
    query.set("view", next);
    router.push("/settings?" + query.toString(), { scroll: false });
  }
  const [month, setMonth] = useState("");
  const queryKey = ["meta-whatsapp-billing", tenantId] as const;
  const billing = useQuery({
    queryKey: [...queryKey, tab === "pricing" ? "" : month],
    enabled: tab === "report" || tab === "pricing",
    queryFn: async ({ signal, queryKey: key }) =>
      (await axiosInstance.get<Billing>("meta-whatsapp/billing", { params: { month: key[2] || undefined }, signal })).data,
    retry: false,
  });
  const content = (render: (data: Billing) => React.ReactNode) => {
    if (billing.isPending) return (
      <div role="status" aria-label={t("loading")} className="grid grid-cols-2 gap-3">
        <Skeleton className="h-20" /><Skeleton className="h-20" />
      </div>
    );
    if (billing.isError) return (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm text-destructive">{t("failed")}</p>
        <Button size="sm" variant="outline" onClick={() => void billing.refetch()}>{t("retry")}</Button>
      </div>
    );
    return render(billing.data);
  };
  return (
    <Tabs value={tab} onValueChange={selectTab} className="@container min-w-0 flex-col gap-4">
      <TabsList variant="line" className="w-full max-w-full justify-start overflow-x-auto border-b [&_[data-slot=tabs-trigger]]:after:bottom-0">
        <TabsTrigger value="connection">{t("connection")}</TabsTrigger>
        <TabsTrigger value="templates">{t("templates")}</TabsTrigger>
        <TabsTrigger value="report">{t("report")}</TabsTrigger>
        <TabsTrigger value="pricing">{t("pricing")}</TabsTrigger>
      </TabsList>
      <TabsContent value="connection" className="space-y-4">{children}</TabsContent>
      <TabsContent value="templates" className="min-w-0">{templates}</TabsContent>
      <TabsContent value="report" className="min-w-0 space-y-4">
        <label className="block text-sm font-medium">
          {t("period")}
          <Input type="month" className="mt-1.5 w-fit max-w-full" value={month || billing.data?.currentMonth || ""} max={billing.data?.currentMonth}
            onChange={event => setMonth(event.target.value)} />
        </label>
        {content(data => <MetaReport data={data} tenantId={tenantId} />)}
      </TabsContent>
      <TabsContent value="pricing" className="min-w-0">
        {content(data => <MetaPricing data={data} />)}
      </TabsContent>
    </Tabs>
  );
}

function useAmount() {
  const format = useFormatter();
  return (value: number) => format.number(value, { style: "currency", currency: "KGS", maximumFractionDigits: 2 });
}

function MetaReport({ data, tenantId }: { data: Billing; tenantId: string }) {
  const t = useTranslations("settings.metaBilling");
  const ui = useTranslations("channelMeta");
  const amount = useAmount();
  const format = useFormatter();
  const { totals, month, currentMonth, budget } = data;
  const current = month === currentMonth;
  const level = current ? budgetLevel(totals.cost, budget) : null;
  const metrics = [
    { label: t("cost"), value: amount(totals.cost), accent: true },
    { label: t("today"), value: current ? amount(totals.today) : "—", hint: current ? undefined : ui("todayUnavailable") },
    { label: t("sent"), value: format.number(totals.sent) },
    { label: t("delivered"), value: format.number(totals.delivered) },
  ];
  const columns = [t("sent"), t("delivered"), t("freeRemaining"), t("cost")];
  return (
    <>
      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        {metrics.map(({ label, value, accent, hint }) => (
          <div className="rounded-lg border bg-card p-3" key={label}>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className={"mt-1 break-words text-lg font-semibold tabular-nums " + (accent ? "text-primary" : "")}>{value}</p>
            {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
          </div>
        ))}
      </div>
      {totals.unknown > 0 && <p role="status" className="text-sm text-muted-foreground">{t("unknown", { count: totals.unknown })}</p>}
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle role="heading" aria-level={3} className="flex items-center gap-2"><Wallet className="size-4" aria-hidden="true" />{t("budget")}</CardTitle>
          <MetaBudget tenantId={tenantId} budget={budget} />
        </CardHeader>
        <CardContent className="space-y-2">
          {budget !== null ? (
            current ? (
              <>
                <p className="text-sm tabular-nums">{t("forecast", { total: amount(totals.cost), budget: amount(budget) })}</p>
                <progress className="h-2 w-full accent-primary" aria-label={t("budget")} max={budget} value={totals.cost} />
                <p className="text-xs text-muted-foreground">{totals.cost > budget ? ui("overBudget", { amount: amount(totals.cost - budget) }) : ui("budgetRemaining", { amount: amount(budget - totals.cost) })}</p>
              </>
            ) : <p className="text-sm tabular-nums">{amount(budget)}</p>
          ) : <p className="text-sm text-muted-foreground">{t("noBudget")}</p>}
          {level && <p role="status" className="rounded-md bg-amber-500/10 p-2 text-sm">{t(level)}</p>}
          <p className="text-xs text-muted-foreground">{ui("budgetNotice")}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle role="heading" aria-level={3}>{t("byNumber")}</CardTitle></CardHeader>
        <CardContent>
          {data.numbers.length ? (
            <ul className="divide-y">
              {data.numbers.map(number => (
                <li key={number.id} className="grid gap-2 py-3 first:pt-0 @2xl:grid-cols-[minmax(8rem,1fr)_3fr] @2xl:items-start">
                  <p className="break-words text-sm font-medium tabular-nums">{number.label}</p>
                  <dl className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
                    {[format.number(number.sent), format.number(number.delivered), format.number(number.freeRemaining), amount(number.cost)].map((value, index) => (
                      <div key={columns[index]}>
                        <dt className="text-xs text-muted-foreground">{columns[index]}</dt>
                        <dd className="break-words text-sm tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">{t("noData")}</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle role="heading" aria-level={3}>{t("byManager")}</CardTitle></CardHeader>
        <CardContent>
          {data.managers.length ? (
            <ul className="divide-y">
              {data.managers.map((manager, index) => (
                <li key={index} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm first:pt-0 last:pb-0">
                  <div className="min-w-0 break-words">
                    <p className="font-medium">{manager.label ?? t("unattributed")}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">{t("managerRow", { sent: manager.sent, delivered: manager.delivered })}</p>
                  </div>
                  <span className="tabular-nums">{amount(manager.cost)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">{t("noData")}</p>}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">{t("reportNote", { month })}</p>
      <MetaPaymentLink />
    </>
  );
}

function MetaBudget({ tenantId, budget }: { tenantId: string; budget: number | null }) {
  const t = useTranslations("settings.metaBilling");
  const ui = useTranslations("channelMeta");
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const parsed = parseBudget(value);
  const save = useMutation({
    mutationFn: (budget: number | null) => axiosInstance.put("meta-whatsapp/budget", { budget }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["meta-whatsapp-billing", tenantId] });
      setOpen(false);
    },
  });
  return (
    <div>
      <Dialog open={open} onOpenChange={next => {
        if (save.isPending) return;
        if (next) {
          setValue(String(budget ?? ""));
          save.reset();
        }
        setOpen(next);
      }}>
        <DialogTrigger asChild>
          <Button size="sm" variant="outline">{ui(budget === null ? "setBudget" : "editBudget")}</Button>
        </DialogTrigger>
        <DialogContent showCloseButton={!save.isPending}>
          <DialogHeader>
            <DialogTitle>{t("budget")}</DialogTitle>
            <DialogDescription>{ui("budgetNotice")}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={event => {
            event.preventDefault();
            if (parsed != null && parsed !== budget && !save.isPending) save.mutate(parsed);
          }}>
            <div className="space-y-2">
              <Label htmlFor="meta-budget">{ui("amount")}</Label>
              <Input id="meta-budget" inputMode="numeric" autoComplete="off" maxLength={12} value={value} disabled={save.isPending}
                onChange={event => { setValue(event.target.value); save.reset(); }}
                aria-invalid={parsed === undefined} aria-describedby={parsed === undefined ? "meta-budget-error" : undefined} />
              {parsed === undefined && <p id="meta-budget-error" className="text-xs text-destructive">{t("invalidBudget")}</p>}
            </div>
            {save.isError && <p role="alert" className="text-sm text-destructive">{t("budgetFailed")}</p>}
            <DialogFooter>
              {budget !== null && <Button variant="ghost" className="text-destructive" type="button" disabled={save.isPending} onClick={() => save.mutate(null)}>{ui("removeBudget")}</Button>}
              <Button type="submit" disabled={parsed == null || parsed === budget || save.isPending}>{t("save")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {save.isSuccess && <span className="sr-only" role="status">{t("budgetSaved")}</span>}
    </div>
  );
}

function MetaPricing({ data }: { data: Billing }) {
  const t = useTranslations("settings.metaBilling");
  const format = useFormatter();
  const amount = useAmount();
  const [category, setCategory] = useState<Category>("service");
  const [count, setCount] = useState("1000");
  const [numberId, setNumberId] = useState("");
  const number = data.numbers.find(item => item.id === numberId) ?? data.numbers[0];
  const countInput = parseBudget(count);
  const quantity = countInput && countInput <= 1_000_000 ? countInput : 0;
  const free = freeReplies(category, data.freeTier, number?.freeRemaining);
  const estimate = messageCost(quantity, data.rates[category], data.usdToKgs, free);
  const level = quantity && budgetLevel(data.totals.cost + estimate, data.budget);
  return (
    <div className="grid items-start gap-4 @2xl:grid-cols-2">
      <Card>
        <CardHeader><CardTitle role="heading" aria-level={3}>{t("ratesTitle")}</CardTitle></CardHeader>
        <CardContent>
          <ul className="mt-2 divide-y text-sm">
            {categories.map(key => (
              <li key={key} className="flex items-center justify-between gap-2 py-2">
                <span>{t(key)}</span>
                <strong className="whitespace-nowrap tabular-nums">{format.number(data.rates[key] * data.usdToKgs, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {t("som")}</strong>
              </li>
            ))}
          </ul>
          <p className="my-2 text-xs text-muted-foreground">{t("ratesHint", { count: data.freeTier })}</p>
          <a className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline" href={pricingUrl} target="_blank" rel="noopener noreferrer">{t("officialRates")} <ArrowUpRight className="size-4" aria-hidden="true" /></a>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle role="heading" aria-level={3}>{t("calculator")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-3">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="meta-price-category">{t("kind")}</Label>
              <Select value={category} onValueChange={value => {
                const next = categories.find(key => key === value);
                if (next) setCategory(next);
              }}>
                <SelectTrigger id="meta-price-category" className="max-w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{categories.map(key => <SelectItem key={key} value={key}>{t(key)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <label className="grid gap-1 text-xs font-medium">{t("quantity")}
              <Input className="w-32" inputMode="numeric" value={count} maxLength={7}
                aria-invalid={!quantity} onChange={event => setCount(event.target.value)} />
            </label>
          </div>
          {category === "service" && data.numbers.length > 0 && (
            <div className="space-y-1">
              <Label htmlFor="meta-price-number">{t("number")}</Label>
              <Select value={number?.id} onValueChange={setNumberId}>
                <SelectTrigger id="meta-price-number" className="max-w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{data.numbers.map(item => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          {quantity > 0 ? (
            <div className="rounded-lg bg-primary/5 p-4" aria-live="polite">
              <p className="text-xs text-muted-foreground">{t("estimate")}</p>
              <p className="text-2xl font-semibold tabular-nums text-primary">{format.number(estimate, { maximumFractionDigits: 2 })} {t("som")}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("breakdown", { free: Math.min(quantity, free), paid: Math.max(0, quantity - free) })}
              </p>
              {data.budget !== null && <p className="mt-1 text-xs tabular-nums">{t("forecast", { total: amount(data.totals.cost + estimate), budget: amount(data.budget) })}</p>}
              {level && <p className="mt-1 text-xs font-medium" role="status">{t(level === "near" ? "forecastNear" : "forecastReached")}</p>}
            </div>
          ) : <p role="status" className="text-xs text-muted-foreground">{t("invalidQuantity")}</p>}
          <p className="text-xs text-muted-foreground">{t("estimateNote", { rate: format.number(data.usdToKgs, { maximumFractionDigits: 4 }) })}</p>
        </CardContent>
      </Card>
    </div>
  );
}
