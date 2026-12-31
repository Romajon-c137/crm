"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { toast } from "sonner";
import { axiosInstance } from "@/lib/api";
import { useMe } from "@/hooks/useAuth";
import type { Company, Marketing } from "@/hooks/useCompany";
import { Button } from "@/components/ui/button";

type Options = {
  company: Company;
  marketing: Marketing;
  ai: { calls: boolean; meetings: boolean; instructions: string };
  team: {
    teams: { name: string; leader: string; members: string[] }[];
    phone: string;
    wazzup: string; telegram?: string;
  };
  automation: { rules: { event: string; title: string; hours: number }[] };
  limits: { seats: number; contacts: number; deals: number };
  payments: {
    items: {
      date: string;
      amount: number;
      reference: string;
      currency: string;
    }[];
  };
};
type Section = keyof Options;
type Response = {
  rows: { section: Section; value: Options[Section]; version: number }[];
  staff: { id: string; name: string; email: string }[];
  stages: { id: string; name: string; pipeline: { name: string } }[];
  usage: Options["limits"];
};
const defaults: Options = {
  company: { currency: "KGS", start: 9, end: 18, days: [1, 2, 3, 4, 5] },
  marketing: {
    start: 0,
    end: 24,
    days: [1, 2, 3, 4, 5, 6, 7],
    min: 60,
    max: 120,
    templates: [],
  },
  ai: { calls: false, meetings: false, instructions: "" },
  team: { teams: [], phone: "", wazzup: "" },
  automation: { rules: [] },
  limits: { seats: 0, contacts: 0, deals: 0 },
  payments: { items: [] },
};
const url = "workspace-settings";
const row = "grid gap-3 sm:grid-cols-2 [&+&]:border-t [&+&]:pt-4";
export function WorkspaceOptions({ section }: { section: Section }) {
  const t = useTranslations("workspaceOptions"),
    client = useQueryClient(),
    { data: me } = useMe();
  const queryKey = [url, me?.tenantId];
  const { data, isError } = useQuery({
    queryKey,
    queryFn: async () => (await axiosInstance.get<Response>(url)).data,
  });
  const [draft, set] = useState<{ values: Options; version: number }>();
  const save = useMutation({
    mutationFn: async () =>
      axiosInstance.put(url, {
        section,
        version: draft?.version,
        value: draft?.values[section],
      }),
    onSuccess: async () => {
      await Promise.all(
        [queryKey, ["company-hours"], ["campaigns", "options"]].map(
          (queryKey) => client.invalidateQueries({ queryKey }),
        ),
      );
      set(undefined);
      toast.success(t("saved"));
    },
    onError: async (e) => {
      if (isAxiosError(e) && e.response?.status === 409) {
        await client.invalidateQueries({ queryKey });
        set(undefined);
        toast.error(t("conflict"));
      } else toast.error(t("error"));
    },
  });
  if (!data) return <p>{isError ? t("error") : "…"}</p>;
  const values: Options = draft?.values ?? {
    ...defaults,
    ...Object.fromEntries(data.rows.map((r) => [r.section, r.value])),
  };
  function change(fn: (v: Options) => void) {
    const next = structuredClone(values);
    if (section === "team") {
      const active = new Set(data?.staff.map((s) => s.id));
      for (const g of next.team.teams) {
        g.members = g.members.filter((id) => active.has(id));
        if (!active.has(g.leader)) g.leader = "";
      }
    }
    fn(next);
    set({
      values: next,
      version:
        draft?.version ??
        data?.rows.find((r) => r.section === section)?.version ??
        0,
    });
  }
  const { team, ai, automation, company, marketing, limits, payments } = values;
  const schedule = section === "company" ? "company" : "marketing",
    h = values[schedule];
  const num = (
    key: string,
    v: number,
    min: number,
    max: number,
    update: (v: number) => void,
    step = 1,
  ) => (
    <label>
      {t(key)}
      <input
        required
        type="number"
        min={min}
        max={max}
        step={step}
        value={Number.isNaN(v) ? "" : v}
        onChange={(e) => update(e.target.valueAsNumber)}
      />
    </label>
  );
  const currency = (value: string, update: (v: string) => void) => (
    <label>
      {t("currency")}
      <select value={value} onChange={(e) => update(e.target.value)}>
        {["KGS", "USD", "EUR", "RUB", "KZT", "UZS"].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
  const action = (fn: (o: Options) => void, label = "remove") => (
    <Button
      type="button"
      className={label === "remove" ? "w-fit text-destructive" : "w-fit"}
      variant={label === "remove" ? "ghost" : "outline"}
      onClick={() => change(fn)}
    >
      {t(label)}
    </Button>
  );
  const text = (
    key: string,
    v: string,
    update: (v: string) => void,
    maxLength = 100,
  ) => (
    <label>
      {t(key)}
      <input
        required
        maxLength={maxLength}
        value={v}
        onChange={(e) => update(e.target.value)}
      />
    </label>
  );
  return (
    <form
      className="settings-panel space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (draft && !save.isPending) save.mutate();
      }}
    >
      <fieldset
        disabled={save.isPending}
        className="grid min-w-0 gap-4 [&_label]:grid [&_label]:gap-2 [&_input:not([type=checkbox])]:min-w-0 [&_input:not([type=checkbox])]:w-full [&_input]:rounded-lg [&_input]:border [&_input]:bg-background [&_input]:p-2 [&_select]:w-full [&_select]:rounded-lg [&_select]:border [&_select]:bg-background [&_select]:p-2 [&_textarea]:rounded-lg [&_textarea]:border [&_textarea]:p-3 [&_p]:text-muted-foreground"
      >
        {section === "company" && (
          <>
            <p>{t("display")}</p>
            {currency(company.currency, (x) =>
              change((v) => (v.company.currency = x)),
            )}
          </>
        )}
        {(section === "company" || section === "marketing") && (
          <>
            {section === "marketing" && (
              <>
                <p>{t("window")}</p>
                {action((v) => {
                  const { start, end, days } = v.company;
                  Object.assign(v.marketing, { start, end, days });
                }, "copy")}
              </>
            )}
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <Button
                  type="button"
                  key={d}
                  aria-pressed={h.days.includes(d)}
                  variant={h.days.includes(d) ? "default" : "outline"}
                  onClick={() =>
                    change(
                      (v) =>
                        (v[schedule].days = h.days.includes(d)
                          ? h.days.filter((x) => x !== d)
                          : [...h.days, d].sort()),
                    )
                  }
                >
                  {t("days." + d)}
                </Button>
              ))}
            </div>
            <div className={row}>
              {num("start", h.start, 0, 23, (x) =>
                change((v) => (v[schedule].start = x)),
              )}
              {num("end", h.end, h.start + 1, 24, (x) =>
                change((v) => (v[schedule].end = x)),
              )}
            </div>
          </>
        )}
        {section === "marketing" && (
          <>
            <div className={row}>
              {num("min", marketing.min, 10, 86400, (x) =>
                change((v) => (v.marketing.min = x)),
              )}
              {num("max", marketing.max, marketing.min, 86400, (x) =>
                change((v) => (v.marketing.max = x)),
              )}
            </div>
            {marketing.templates.map((a, i) => (
              <div className={row} key={i}>
                {text("name", a.name, (x) =>
                  change((v) => (v.marketing.templates[i].name = x)),
                )}
                <label>
                  {t("text")}
                  <textarea
                    required
                    maxLength={4096}
                    value={a.text}
                    onChange={(e) =>
                      change(
                        (v) => (v.marketing.templates[i].text = e.target.value),
                      )
                    }
                  />
                </label>
                {action((v) => v.marketing.templates.splice(i, 1))}
              </div>
            ))}
            {marketing.templates.length < 20 &&
              action(
                (v) => v.marketing.templates.push({ name: "", text: "" }),
                "add",
              )}
          </>
        )}
        {section === "ai" && (
          <>
            <p>{t("aiNote")}</p>
            {(["calls", "meetings"] as const).map((k) => (
              <label className="grid-cols-[auto_1fr]" key={k}>
                <input
                  type="checkbox"
                  checked={ai[k]}
                  onChange={() => change((v) => (v.ai[k] = !ai[k]))}
                />
                {t(k)}
              </label>
            ))}
            <label>
              {t("instructions")}
              <textarea
                rows={6}
                maxLength={1500}
                value={ai.instructions}
                onChange={(e) =>
                  change((v) => (v.ai.instructions = e.target.value))
                }
              />
            </label>
          </>
        )}
        {section === "automation" && (
          <>
            {!automation.rules.length && <p>{t("empty")}</p>}
            {automation.rules.map((a, i) => (
              <div className={row} key={i}>
                <label>
                  {t("event")}
                  <select
                    required
                    value={
                      a.event === "new" ||
                      data.stages.some((s) => s.id === a.event)
                        ? a.event
                        : ""
                    }
                    onChange={(e) =>
                      change(
                        (v) => (v.automation.rules[i].event = e.target.value),
                      )
                    }
                  >
                    <option value="" disabled>
                      —
                    </option>
                    <option value="new">{t("new")}</option>
                    {data.stages.map((s) => (
                      <option value={s.id} key={s.id}>
                        {s.pipeline.name} · {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                {text(
                  "title",
                  a.title,
                  (x) => change((v) => (v.automation.rules[i].title = x)),
                  150,
                )}
                {num("hours", a.hours, 1, 8760, (x) =>
                  change((v) => (v.automation.rules[i].hours = x)),
                )}
                {action((v) => v.automation.rules.splice(i, 1))}
              </div>
            ))}
            {automation.rules.length < 20 &&
              action(
                (v) =>
                  v.automation.rules.push({
                    title: "",
                    event: "new",
                    hours: 24,
                  }),
                "add",
              )}
          </>
        )}
        {section === "team" && (
          <>
            <p>{t("distribution")}</p>
            {team.teams.map((a, i) => {
              const staff = data.staff.filter(
                (s) =>
                  !team.teams.some(
                    (b, j) => i !== j && b.members.includes(s.id),
                  ),
              );
              return (
                <div key={i} className={row}>
                  {text("name", a.name, (x) =>
                    change((v) => {
                      v.team.teams[i].name = x;
                      for (const k of ["phone", "wazzup", "telegram"] as const)
                        if (a.name && team[k] === a.name) v.team[k] = x;
                    }),
                  )}
                  <label>
                    {t("leader")}
                    <select
                      required
                      value={
                        staff.some((s) => s.id === a.leader) ? a.leader : ""
                      }
                      onChange={(e) =>
                        change((v) => {
                          const g = v.team.teams[i];
                          g.leader = e.target.value;
                          g.members = Array.from(
                            new Set([...g.members, g.leader]),
                          );
                        })
                      }
                    >
                      <option value="">—</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name || s.email}
                        </option>
                      ))}
                    </select>
                  </label>
                  {staff.map((s) => (
                    <label key={s.id} className="grid-cols-[auto_1fr]">
                      <input
                        type="checkbox"
                        disabled={a.leader === s.id}
                        checked={a.members.includes(s.id)}
                        onChange={(e) =>
                          change(
                            (v) =>
                              (v.team.teams[i].members = e.target.checked
                                ? [...a.members, s.id]
                                : a.members.filter((id) => id !== s.id)),
                          )
                        }
                      />
                      {s.name || s.email}
                    </label>
                  ))}
                  {action((v) => {
                    v.team.teams.splice(i, 1);
                    for (const k of ["phone", "wazzup", "telegram"] as const)
                      if (team[k] === a.name) v.team[k] = "";
                  })}
                </div>
              );
            })}
            {action(
              (v) => v.team.teams.push({ name: "", leader: "", members: [] }),
              "add",
            )}
            {(["phone", "wazzup", "telegram"] as const).map((k) => (
              <label key={k}>
                {k === "phone" ? t("phone") : k==="telegram" ? "Telegram" : "WhatsApp"}
                <select
                  value={team[k] ?? ""}
                  onChange={(e) => change((v) => (v.team[k] = e.target.value))}
                >
                  <option value="">{t("default")}</option>
                  {team.teams.map(
                    (a, i) => a.name && <option key={i}>{a.name}</option>,
                  )}
                </select>
              </label>
            ))}
          </>
        )}
        {section === "limits" && (
          <>
            <p>{t("warn")}</p>
            {(["seats", "contacts", "deals"] as const).map((k) => (
              <div key={k} className={row}>
                {num(k, limits[k], 0, 1e8, (x) =>
                  change((v) => (v.limits[k] = x)),
                )}
                <div className="self-center">
                  {data.usage[k]} / {limits[k] || "∞"}{" "}
                  {limits[k] > 0 && data.usage[k] >= limits[k] && (
                    <strong className="text-destructive">{t("reached")}</strong>
                  )}
                </div>
              </div>
            ))}
          </>
        )}
        {section === "payments" && (
          <>
            <p>{t("manual")}</p>
            {payments.items.map((a, i) => (
              <div key={i} className={row}>
                <label>
                  {t("date")}
                  <input
                    required
                    type="date"
                    value={a.date}
                    onChange={(e) =>
                      change((v) => (v.payments.items[i].date = e.target.value))
                    }
                  />
                </label>
                {text("reference", a.reference, (x) =>
                  change((v) => (v.payments.items[i].reference = x)),
                )}
                {num(
                  "amount",
                  a.amount,
                  0.01,
                  1e10,
                  (x) => change((v) => (v.payments.items[i].amount = x)),
                  0.01,
                )}
                {currency(a.currency, (x) =>
                  change((v) => (v.payments.items[i].currency = x)),
                )}
                {action((v) => v.payments.items.splice(i, 1))}
              </div>
            ))}
            {payments.items.length < 250 &&
              action(
                (v) =>
                  v.payments.items.push({
                    date: "",
                    amount: 0,
                    currency: company.currency,
                    reference: "",
                  }),
                "add",
              )}
          </>
        )}
      </fieldset>
      {draft && (
        <div className="settings-actions">
          <Button
            disabled={
              !draft ||
              save.isPending ||
              ((section === "marketing" || section === "company") &&
                !h.days.length)
            }
          >
            {t("save")}
          </Button>
        </div>
      )}
    </form>
  );
}
