"use client";
import { createElement as h, useState, useEffect, useEffectEvent, useRef } from "react";
import { useTranslations } from "next-intl";
import { axiosInstance } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
export function DeerTemplates({ connections }) {
  const tr = useTranslations("metaTemplates");
  const [selected, select] = useState(""),
    id = connections.find((c) => c.id === selected)?.id || connections[0]?.id;
  return h(
    Card,
    {},
    h(
      "div",
      { className: "dt" },
      h(
        "style",
        {},
        `
.dt{padding:0 22px;font-size:14px;line-height:1.5;min-width:0;overflow-wrap:anywhere}
.dt .bar{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin:14px 0}
.dt h3{font-size:16px;font-weight:550;margin-right:auto}
.dt input,.dt textarea,.dt select{font:inherit;border:1px solid var(--border,#d9e4f4);border-radius:9px;padding:9px 12px;max-width:100%;width:100%;margin:5px 0;background:var(--background,white);color:inherit;font-weight:400}
.dt input:focus,.dt textarea:focus,.dt select:focus{outline:2px solid #b9cbef;border-color:#2855ae}
.dt label{display:block;margin:12px 0;font-weight:500}.dt small{color:var(--muted-foreground,#59718e);font-size:13px;font-weight:400}
.dt .cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:24px}
.dt .preview{background:#eaf2ee;border-radius:14px;padding:20px;align-self:start;position:sticky;top:16px;color:#253737}
.dt .bubble{background:white;padding:15px;border-radius:0 14px 14px;box-shadow:0 1px 3px #14382b22;white-space:pre-wrap;margin:14px 0}
.dt .reply{text-align:center;color:#2165bc;border-top:1px solid #edf0f4;padding-top:8px;margin-top:9px}
.dt [role=alert]{color:#ae2828;background:#fff3f3;padding:12px;border-radius:9px}
.dt table{border-collapse:collapse;width:100%;text-align:left;min-width:670px}
.dt td,.dt th{padding:14px 12px;vertical-align:top;border-bottom:1px solid var(--border,#d9e4f4)}
.dt th{background:var(--muted,#f5f8fc);font-size:13px;font-weight:500;color:var(--muted-foreground,#59718e)}
.dt td:first-child{width:42%;max-width:320px}.dt summary{cursor:pointer;font-weight:500}.dt details p{white-space:pre-wrap;margin-top:8px}
.dt .badge{display:inline-block;padding:3px 9px;border-radius:14px;font-size:12px;white-space:nowrap;color:#345682;background:#edf3ff}
.dt .APPROVED{background:#e4f7ee;color:#147449}.dt .REJECTED,.dt .DISABLED{background:#ffeded;color:#ac2626}.dt .PENDING{background:#fff5da;color:#855600}
.dt .filters>*{flex:1 1 175px;min-width:0}.dt .filters input{flex-grow:2}
@media(max-width:600px){.dt{padding:0 12px}.dt .bar{gap:6px}}
`,
      ),
      id
        ? h(DeerEditor, { id, connections, select, key: id })
        : tr("connect"),
    ),
  );
}
function DeerTable({ list, status }) {
  const tr = useTranslations("metaTemplates");
  const [search, query] = useState(""),
    [filter, choose] = useState("");
  const rows = list.rows.filter(
    (t) =>
      (!filter || t.status === filter) &&
      [t.name, ...(t.components || []).map((v) => v.text)]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  return h(
    "div",
    {},
    h(
      "div",
      { className: "bar filters" },
      h("input", {
        type: "search",
        placeholder: tr("search"),
        "aria-label": tr("searchLabel"),
        value: search,
        onChange: (e) => query(e.target.value),
      }),
      h(
        "select",
        {
          "aria-label": tr("status"),
          value: filter,
          onChange: (e) => choose(e.target.value),
        },
        h("option", { value: "" }, tr("all")),
        Array.from(new Set(list.rows.map((t) => t.status))).map((v) =>
          h("option", { key: v, value: v }, status(v)),
        ),
      ),
    ),
    h(
      "div",
      { style: { overflowX: "auto", borderRadius: 10 } },
      h(
        "table",
        { "aria-label": tr("table") },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            ...[tr("nameText"), tr("category"), tr("language"), tr("metaStatus")].map(
              (v) => h("th", { scope: "col", key: v }, v),
            ),
          ),
        ),
        h(
          "tbody",
          {},
          rows.length
            ? rows.map((t) =>
                h(
                  "tr",
                  { key: t.id },
                  h(
                    "td",
                    {},
                    h(
                      "details",
                      {},
                      h("summary", {}, t.name),
                      ...(t.components || []).map((v, k) =>
                        h(
                          "p",
                          { key: k },
                          v.text ||
                            v.buttons?.map((b) => b.text).join(" · ") ||
                            v.format ||
                            v.type,
                        ),
                      ),
                    ),
                  ),
                  h(
                    "td",
                    {},
                    {
                      UTILITY: tr("utility"),
                      MARKETING: tr("marketing"),
                      AUTHENTICATION: tr("auth"),
                    }[t.category] || t.category,
                  ),
                  h(
                    "td",
                    {},
                    {
                      ru: tr("ru"),
                      en_US: tr("en"),
                      uz: tr("uz"),
                      kk: tr("kk"),
                    }[t.language] || t.language,
                  ),
                  h(
                    "td",
                    {},
                    h(
                      "span",
                      { className: "badge " + t.status },
                      status(t.status),
                    ),
                    t.status === "REJECTED" && h("p", {}, t.rejected_reason),
                  ),
                ),
              )
            : h(
                "tr",
                {},
                h(
                  "td",
                  { colSpan: 4, style: { textAlign: "center", padding: 32 } },
                  list.rows.length
                    ? tr("noResults")
                    : tr("empty"),
                ),
              ),
        ),
      ),
    ),
    h(
      "small",
      {},
      tr("count", { shown: rows.length, total: list.rows.length }) +
        (list.truncated ? tr("truncated") : ""),
    ),
  );
}
function DeerEditor({ id, connections, select }) {
  const tr = useTranslations("metaTemplates");
  const key = "deer.wa.draft.v1." + id;
  const empty = {
    name: "",
    language: "ru",
    category: "UTILITY",
    body: "",
    header: "",
    footer: "",
    buttons: [],
    samples: [],
  };
  const [f, set] = useState(empty),
    [editing, edit] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [note, info] = useState(""),
    [list, update] = useState(null),
    ref = useRef(null),
    lock = useRef(false);
  const patch = (v) => {
    set({ ...f, ...v });
    fail("");
    info("");
  };
  const vars = f.body.match(/{{\d+}}/g) || [],
    samples = vars.map((_, j) => (f.samples[j] || "").trim());
  const status = (v) =>
    ({
      APPROVED: tr("approved"),
      PENDING: tr("pending"),
      REJECTED: tr("rejected"),
      PAUSED: tr("paused"),
      DISABLED: tr("disabled"),
    })[v] || v;
  const api = async (action) =>
    (
      await axiosInstance.post("meta-whatsapp/templates", {
        connectionId: id,
        action,
        form:
          action === "create"
            ? {
                ...f,
                samples,
                body: f.body.trim(),
                header: f.header.trim(),
                footer: f.footer.trim(),
                buttons: f.buttons.map((v) => v.trim()),
              }
            : undefined,
      })
    ).data;
  async function run(create = false) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    fail("");
    info("");
    try {
      if (create) {
        const result = await api("create");
        info(
          tr("submitted", { name: f.name, status: status(result.status) || "" }),
        );
        try {
          localStorage.removeItem(key);
        } catch {}
        set(empty);
        edit(false);
        update(null);
      }
      update(await api("list"));
    } catch (e) {
      const m = e.response?.data?.message;
      fail(
        Array.isArray(m)
          ? m.join(" ")
          : typeof m === "string"
            ? m
            : tr("error"),
      );
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  const initialLoad = useEffectEvent(() => run());
  useEffect(() => {
    try {
      const draft = JSON.parse(localStorage.getItem(key));
      if (
        draft &&
        typeof draft.body === "string" &&
        Array.isArray(draft.buttons) &&
        Array.isArray(draft.samples)
      )
        set(draft);
    } catch {}
    initialLoad();
  }, [key]);
  const button = (text, onClick, primary = false, disabled = false) =>
    h(
      Button,
      {
        type: "button",
        onClick,
        disabled: busy || disabled,
        variant: primary ? "default" : "outline",
      },
      text,
    );
  const field = (label, k, max, placeholder) =>
    h(
      "label",
      {},
      label,
      h("input", {
        value: f[k],
        maxLength: max,
        placeholder,
        onChange: (e) => patch({ [k]: e.target.value }),
      }),
      h("small", {}, f[k].length + " / " + max),
    );
  const choice = (label, k, values) =>
    h(
      "label",
      {},
      label,
      h(
        "select",
        { value: f[k], onChange: (e) => patch({ [k]: e.target.value }) },
        Object.entries(values).map(([value, name]) =>
          h("option", { key: value, value }, name),
        ),
      ),
    );
  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify(f));
      info(tr("saved"));
    } catch {
      fail(tr("saveFailed"));
    }
  };
  const insert = () => {
    const el = ref.current,
      a = el.selectionStart,
      v = "{{" + (vars.length + 1) + "}}",
      body = f.body.slice(0, a) + v + f.body.slice(el.selectionEnd);
    if (body.length <= 1024) {
      patch({ body });
      el.focus();
      requestAnimationFrame(() =>
        el.setSelectionRange(a + v.length, a + v.length),
      );
    }
  };
  return h(
    "div",
    {},
    h(
      "div",
      { className: "bar" },
      h("h3", {}, editing ? tr("createTitle") : tr("title")),
      button(
        editing
          ? tr("back")
          : f.name || f.body
            ? tr("resume")
            : tr("create"),
        () => {
          edit(!editing);
          fail("");
          info("");
        },
        !editing,
      ),
      !editing && button(tr("refresh"), () => run()),
      busy && tr("loading"),
    ),
    h(
      "select",
      {
        "aria-label": tr("account"),
        value: id,
        disabled: busy || editing || connections.length === 1,
        onChange: (e) => select(e.target.value),
      },
      connections.map((c) =>
        h(
          "option",
          { key: c.id, value: c.id },
          [c.verifiedName, c.displayPhone].filter(Boolean).join(" · "),
        ),
      ),
    ),
    !editing && list && h(DeerTable, { list, status }),
    editing &&
      h(
        "fieldset",
        { disabled: busy },
        h(
          "div",
          { className: "cols" },
          h(
            "div",
            {},
            field(
              tr("name"),
              "name",
              512,
              "order_ready",
            ),
            choice(tr("textLanguage"), "language", {
              ru: tr("ru"),
              en_US: tr("en"),
              uz: tr("uz"),
              kk: tr("kk"),
            }),
            choice(tr("category"), "category", {
              UTILITY: tr("utilityLabel"),
              MARKETING: tr("marketing"),
            }),
            h(
              "small",
              {},
              f.category === "UTILITY"
                ? tr("utilityHint")
                : tr("marketingHint"),
            ),
            field(tr("header"), "header", 60, tr("headerExample")),
            h(
              "label",
              {},
              tr("body"),
              h("textarea", {
                ref,
                rows: 5,
                maxLength: 1024,
                value: f.body,
                placeholder:
                  tr("bodyExample", { customer: "{{1}}", order: "{{2}}" }),
                onChange: (e) => patch({ body: e.target.value }),
              }),
              h("small", {}, f.body.length + " / 1024"),
            ),
            button(tr("variable"), insert),
            vars.map((v, j) =>
              h(
                "label",
                { key: j },
                tr("sample", { variable: v }),
                h("input", {
                  value: f.samples[j] || "",
                  maxLength: 100,
                  onChange: (e) => {
                    const samples = [...f.samples];
                    samples[j] = e.target.value;
                    patch({ samples });
                  },
                }),
              ),
            ),
            field(tr("footer"), "footer", 60, tr("company")),
            f.buttons.map((v, j) =>
              h(
                "div",
                { className: "bar", key: j },
                h("input", {
                  "aria-label": tr("reply", { number: j + 1 }),
                  placeholder: tr("button"),
                  maxLength: 25,
                  value: v,
                  onChange: (e) =>
                    patch({
                      buttons: f.buttons.map((x, k) =>
                        j === k ? e.target.value : x,
                      ),
                    }),
                }),
                button(tr("remove"), () =>
                  patch({ buttons: f.buttons.filter((_, k) => k !== j) }),
                ),
              ),
            ),
            f.buttons.length < 3 &&
              button(tr("addReply"), () =>
                patch({ buttons: [...f.buttons, ""] }),
              ),
          ),
          h(
            "aside",
            { className: "preview" },
            h("strong", {}, tr("preview")),
            h(
              "div",
              { className: "bubble" },
              h("strong", {}, f.header),
              h(
                "p",
                {},
                f.body.replace(/{{(\d+)}}/g, (v, j) => samples[j - 1] || v) ||
                  tr("previewEmpty"),
              ),
              h("small", {}, f.footer),
              f.buttons.map((v, j) =>
                h("div", { className: "reply", key: j }, v),
              ),
            ),
            h(
              "small",
              {},
              tr("privacy"),
            ),
          ),
        ),
        h(
          "div",
          { className: "bar" },
          button(
            tr("submit"),
            () => run(true),
            true,
            !f.name.trim() ||
              !f.body.trim() ||
              samples.includes("") ||
              f.buttons.some((v) => !v.trim()),
          ),
          button(tr("save"), save),
        ),
      ),
    note && h("p", { role: "status" }, note),
    error && h("p", { role: "alert" }, error),
  );
}
