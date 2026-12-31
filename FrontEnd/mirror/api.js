// This module is bundled only into the sandbox. There is no network fallback.
import { journal, line, makeCall } from "./calls.mjs";
import { toast } from "sonner";
import { QueryClient } from "@tanstack/react-query";
import { seed, reply } from "./model";
import defaults from "./defaults.json";
import { unavailable } from "./router";
export const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false },
  },
});
export const API_BASE_URL = "https://demo.invalid";
const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const tenantId = "demo-organization";
const owner = {
  id: "demo-manager",
  name: "Айбек Жапаров",
  email: "aibek@example.test",
  avatarUrl: null,
  role: "ADMIN",
};
const me = {
  ...owner,
  tenantId,
  hasPassword: true,
  tenantName: "Ала-Тоо Демо",
  tenantStatus: "ACTIVE",
  dealCardDeadlineEnabled: false,
  usesPipelineVisibility: false,
  permissions: [{ action: "manage", subject: "all", conditions: null }],
};
const user = { tenantId, ownerId: owner.id };
const baseContact = {
  ...user,
  email: null,
  phone: null,
  company: null,
  position: null,
  address: null,
  city: null,
  bin: null,
  legalAddress: null,
  bankAccount: null,
  bik: null,
  tags: [],
  channel: null,
};
const baseDeal = {
  ...user,
  deadline: null,
  note: null,
  closeDate: null,
  archivedAt: null,
  master: null,
  canEdit: true,
  canMove: true,
  canDelete: true,
};
const message = (text, mine, at = now()) => ({
  id: uuid(),
  messageId: uuid(),
  text,
  sentAt: at,
  direction: mine ? "outbound" : "inbound",
  type: "text",
  status: mine ? "read" : null,
  replyToMessageId: null,
  mediaUrl: null,
  edited: false,
  deleted: false,
});
const task = (title, dealId) => ({
  id: uuid(),
  title,
  dealId,
  createdAt: now(),
  dueDate: null,
  done: false,
  assigneeId: owner.id,
  assignee: owner,
});
function initial() {
  const sample = seed(false),
    stages = structuredClone(defaults["pipeline-stages"]);
  const people = sample.people.map((p, i) => ({
    ...baseContact,
    id: "contact-" + p.id,
    name: p.name,
    city: p.city,
    ky: p.ky,
    phone: "+99600000000" + i,
    createdAt: now(),
    updatedAt: now(),
    messages: p.messages.map((m, j) =>
      message(
        m.text,
        m.mine,
        new Date(Date.now() - (5 - j + i * 8) * 60000).toISOString(),
      ),
    ),
  }));
  const deals = sample.deals.map((d, i) => ({
    ...baseDeal,
    id: "deal-" + d.id,
    number: i + 1,
    contactId: "contact-" + d.contact,
    title: d.title,
    value: d.value,
    stageId: stages[d.stage].id,
    stage: stages[d.stage].legacyKey,
    createdAt: now(),
    updatedAt: now(),
  }));
  return {
    people,
    deals,
    stages,
    tasks: sample.tasks.map((t) => task(t.text, "deal-" + t.deal)),
    history: [],
    activities: [],
    pipelines: [{ id: "demo-pipeline", name: "Основная", isDefault: true }],
    workspace: {
      id: tenantId,
      name: me.tenantName,
      slug: "ala-too-demo",
      plan: "free",
      createdAt: now(),
      website: null,
      address: null,
      industry: null,
      companySize: null,
      timezone: "Asia/Bishkek",
      defaultLocale: "ru",
      callMode: "both",
      logoUrl: null,
    },
  };
}
let db, channel;
export function start(state, port) {
  channel = port;
  try {
    db = JSON.parse(state);
  } catch {
    db = null;
  }
  if (
    !db ||
    !Array.isArray(db.deals) ||
    !Array.isArray(db.people) ||
    !db.stages?.length ||
    !db.workspace
  )
    db = initial();
}
function persist() {
  channel.postMessage({ type: "save", state: JSON.stringify(db) });
}
const person = (id) => db.people.find((p) => p.id === id);
const stage = (id) => db.stages.find((s) => s.id === id);
const deal = (id) => db.deals.find((d) => d.id === id);
const contactView = (p) => ({
  ...p,
  canEdit: true,
  canDelete: true,
  deals: db.deals.filter((d) => d.contactId === p.id),
  activities: db.activities.filter((a) => a.contactId === p.id),
});
const dealView = (d) => ({
  ...d,
  contact: person(d.contactId),
  owner,
  tasks: db.tasks.filter((t) => t.dealId === d.id),
  activities: db.activities.filter((a) => a.dealId === d.id),
  aiSuggestions: [],
});
function record(item, changes, action = "UPDATE") {
  const diff = Object.fromEntries(
    Object.entries(changes).map(([k, v]) => [
      k,
      { old: item[k] ?? null, new: v },
    ]),
  );
  db.history.unshift({
    id: uuid(),
    targetId: item.id,
    action,
    createdAt: now(),
    changes: diff,
    user: owner,
  });
  Object.assign(item, changes, { updatedAt: now() });
}
const summary = (rows) =>
  rows.map((row) => ({
    row,
    version: uuid().replaceAll("-", "").slice(0, 22),
  }));
const matches = (text, q) =>
  !q || String(text).toLowerCase().includes(q.toLowerCase());
function chat(path, b, method) {
  if (path === "wazzup/read-positions") return {};
  if (path === "wazzup/chats") return { url: "local" };
  if (path === "wazzup/oauth/config") return { enabled: false };
  if (path === "wazzup/oauth/channels") return [];
  if (path === "wazzup/settings") return { connection: null };
  if (path === "wazzup/status") return { connected: true, provider: "wazzup" };
  if (path === "wazzup/channels") return { channels: [] };
  if (path === "wazzup/routing") return { connection: null };
  if (path === "wazzup/clients/sync")
    return summary(
      db.deals.map((d) => {
        const p = person(d.contactId);
        return {
          id: p.id,
          name: p.name,
          dealId: d.id,
          ownerId: d.ownerId || owner.id,
          phone: p.phone,
          lastMessage: p.messages.at(-1),
          unreadCount: 0,
        };
      }),
    );
  if (path === "wazzup/messages/read") return {};
  const p = person(b.kind === "contact" ? b.id : deal(b.id)?.contactId);
  if (!p) return;
  if (path === "wazzup/messages/sync")
    return {
      key: p.id,
      rows: summary(
        b.beforeId
          ? []
          : p.messages
              .filter((m) => matches(m.text, b.search))
              .slice()
              .reverse(),
      ),
      hasMore: false,
    };
  if (path === "wazzup/messages" && method === "post") {
    const m = message(b.text, true);
    m.replyToMessageId = b.replyToMessageId || null;
    p.messages.push(m);
    persist();
    const answer = reply(p);
    setTimeout(() => {
      p.messages.push(message(answer, false));
      persist();
      for (const name of ["wazzup-messages", "wazzup-clients"])
        client.invalidateQueries({ queryKey: [name] });
    }, 1300);
    return m;
  }
  if (path === "wazzup/messages") {
    const m = p.messages.find((x) => x.messageId === b.messageId);
    if (!m) return;
    if (method === "delete") m.deleted = true;
    else Object.assign(m, { text: b.text, edited: true });
    persist();
    return m;
  }
}
function report() {
  const r = structuredClone(defaults["reports/overview"]);
  const won = db.deals.filter((d) => stage(d.stageId)?.kind === "WON");
  const revenue = won.reduce((n, d) => n + Number(d.value), 0);
  r.kpis.totalRevenue.value = revenue;
  r.kpis.closedDeals.value = won.length;
  r.kpis.avgDealSize.value = revenue / Math.max(won.length, 1);
  r.kpis.winRate.value = (100 * won.length) / Math.max(db.deals.length, 1);
  r.topDeals = won.map((d) => ({
    id: d.id,
    name: d.title,
    company: person(d.contactId).name,
    owner,
    value: d.value,
    closedAt: d.updatedAt,
    stage: d.stage,
    stageId: d.stageId,
    stageName: stage(d.stageId).name,
  }));
  r.revenueByMonth[new Date().getMonth()].actual = revenue;
  return r;
}
export function simulateCall(number) {
  const digits = (value) => value?.replace(/\D/g, "").slice(-9);
  const contact = db.people.find(
    (p) => p.phone && digits(p.phone) === digits(number),
  );
  if (!contact) return unavailable();
  const call = makeCall(
    db,
    owner,
    contact,
    "outbound",
    Date.now() - 20000,
    16,
    uuid(),
  );
  db.calls = [call, ...(db.calls || [])].slice(0, 100);
  persist();
  void client.invalidateQueries({ queryKey: ["telephony", "journal"] });
  toast.success(
    document.documentElement.lang === "ru"
      ? "Демо · Звонок добавлен в журнал без набора номера"
      : "Demo · Call logged without dialing",
  );
}
const sampleTime = Date.now();
function read(path, b) {
  if (path === "deal-fields") return [];
  if (path === "deal-fields/creation") {
    const standard = db.creationFields ?? [];
    return b.stageId ? {standard, fields: []} : standard;
  }
  if (path === "meta-whatsapp/settings") return { appId: null, configId: null, connections: [] };
  const [, id, part] = path.split("/");
  if (path.endsWith("/history"))
    return {
      entries: db.history.filter((h) => h.targetId === id),
      nextCursor: null,
    };
  if (path.startsWith("wazzup/")) return chat(path, b, "get");
  if (path === "telegram/inbox" || path === "meta-whatsapp/inbox") return {limited: false, messages: []};
  switch (path) {
    case "auth/me":
      return me;
    case "auth/workspaces":
      return {
        context: "demo",
        activeTenantId: tenantId,
        workspaces: [{ ...db.workspace, status: "ACTIVE" }],
      };
    case "tenants/me":
      return db.workspace;
    case "users":
      return [owner];
    case "pipelines":
      return db.pipelines;
    case "pipeline-stages":
      return db.stages.map((s) => ({
        ...s,
        dealCount: db.deals.filter((d) => d.stageId === s.id).length,
      }));
    case "deals/board":
      return db.stages.map((s) => ({
        stage: s,
        deals: db.deals
          .filter(
            (d) =>
              d.stageId === s.id &&
              (b.includeArchived || !d.archivedAt) &&
              matches(d.title + " " + person(d.contactId).name, b.search),
          )
          .map(dealView),
      }));
    case "contacts":
      return {
        data: db.people
          .filter((p) =>
            matches([p.name, p.phone, p.city, p.company].join(" "), b.search),
          )
          .map(contactView),
        pagination: { nextCursor: null, hasNextPage: false },
      };
    case "tasks/mine": {
      const rows = db.tasks
        .filter((t) => !t.assigneeId || t.assigneeId === owner.id)
        .map((t) => ({ ...t, deal: dealView(deal(t.dealId)) }));
      return { data: rows, total: rows.length, page: 1, limit: 20 };
    }
    case "activities":
      return {
        data: db.activities,
        total: db.activities.length,
        page: 1,
        limit: 20,
      };
    case "chat/channels":
      return { data: [] };
    case "ai/settings":
      return { configured: false, provider: null, keyLast4: null };
    case "reports/team-performance":
      return [
        {
          userId: owner.id,
          name: owner.name,
          actual: report().kpis.totalRevenue.value,
          target: 1000000,
          winRate: report().kpis.winRate.value,
          activities: db.activities.length,
          avgDaysToClose: 0,
        },
      ];
    case "reports/activities":
      return { trend: [], statusDistribution: [] };
    case "reports/pipeline-analysis":
      return {
        conversionFunnel: db.stages.map((s) => {
          const rows = db.deals.filter((d) => d.stageId === s.id);
          return {
            stage: s.name,
            stageId: s.id,
            legacyKey: s.legacyKey,
            stageKey: s.legacyKey,
            count: rows.length,
            value: rows.reduce((n, d) => n + d.value, 0),
            percentage: (100 * rows.length) / Math.max(db.deals.length, 1),
            color: "#2754AE",
          };
        }),
        bottlenecks: [],
        averageWinVelocity: "—",
        weightedForecast: report().forecastData,
      };
    case "reports/overview":
      return report();
    case "audit-logs":
      return { data: [], pagination: { nextCursor: null, hasNextPage: false } };
    case "workspace/push/key":
      return { publicKey: null };
  }
  if (path.startsWith("deals/")) return part ? [] : dealView(deal(id));
  if (path.startsWith("contacts/")) return contactView(person(id));
  if (path === "telephony/connections") return [line()];
  if (path === "telephony/journal") return journal(db, owner, b, sampleTime);
  if (path === "telephony/connections/demo-line/extensions")
    return {
      members: [owner],
      channels: [{ extension: "101", userId: owner.id }],
    };
  if (path.startsWith("telephony/")) return [];
  return defaults[path] ?? [];
}
function change(path, b, method) {
  if (path === "deal-fields/creation" && method === "put") {
    db.creationFields = Object.values(b);
    return db.creationFields;
  }
  const [group, id, part, sub] = path.split("/");
  const del = method === "delete";
  if (group === "wazzup") return chat(path, b, method);
  if (path === "tenants/me") {
    Object.assign(db.workspace, b);
    return db.workspace;
  }
  if (group === "contacts") {
    if (!id) {
      const p = {
        ...baseContact,
        ...b,
        id: uuid(),
        messages: [],
        createdAt: now(),
        updatedAt: now(),
      };
      db.people.unshift(p);
      return p;
    }
    const p = person(id);
    if (!p) return;
    if (del) {
      if (db.deals.some((d) => d.contactId === id)) return;
      db.people = db.people.filter((c) => c.id !== id);
      return {};
    }
    record(p, b);
    return p;
  }
  if (group === "pipeline-stages" && !id) {
    const s = {
      id: uuid(),
      kind: "OPEN",
      hiddenWhenWorking: false,
      legacyKey: null,
      order: db.stages.length,
      probability: 0,
      color: "blue",
      ...b,
    };
    db.stages.push(s);
    return s;
  }
  if (group === "pipeline-stages" && id === "reorder") {
    db.stages = b.stageIds
      .map(stage)
      .filter(Boolean)
      .map((s, order) => ({ ...s, order }));
    return db.stages;
  }
  if (group === "pipeline-stages" && del && stage(b.targetStageId)) {
    db.deals
      .filter((d) => d.stageId === id)
      .forEach((d) => (d.stageId = b.targetStageId));
    db.stages = db.stages.filter((s) => s.id !== id);
    return {};
  }
  if (group === "pipeline-stages" && stage(id) && !del) {
    Object.assign(stage(id), b);
    return stage(id);
  }
  if (group === "pipelines" && id && !del) {
    const item = db.pipelines.find((p) => p.id === id);
    if (item) {
      Object.assign(item, b);
      return item;
    }
  }
  if (group === "activities" && !id) {
    const a = {
      ...b,
      id: uuid(),
      createdAt: now(),
      date: b.date || now(),
      user: owner,
    };
    db.activities.unshift(a);
    return a;
  }
  if (group !== "deals") return;
  if (!id) {
    const s =
      stage(b.stageId) ||
      db.stages.find((s) => s.legacyKey === b.stage) ||
      db.stages[0];
    if (!person(b.contactId)) return;
    const d = {
      ...baseDeal,
      ...b,
      id: uuid(),
      number: Math.max(0, ...db.deals.map((d) => d.number)) + 1,
      createdAt: now(),
      updatedAt: now(),
      stageId: s.id,
      stage: s.legacyKey,
    };
    db.deals.unshift(d);
    return dealView(d);
  }
  if (["archive", "unarchive"].includes(id)) {
    const rows = db.deals.filter((d) => b.dealIds.includes(d.id));
    rows.forEach((d) =>
      record(d, { archivedAt: id === "archive" ? now() : null }),
    );
    return { updated: rows.length };
  }
  const d = deal(id);
  if (!d) return;
  if (part === "tasks") {
    if (del) {
      db.tasks = db.tasks.filter((t) => t.id !== sub);
      return {};
    }
    if (!sub || sub === "bulk") {
      const rows = (b.tasks || [b]).map((x) => ({
        ...task(x.title, id),
        ...x,
      }));
      db.tasks.unshift(...rows);
      return sub ? rows : rows[0];
    }
    const t = db.tasks.find((t) => t.id === sub);
    if (t) {
      Object.assign(t, b);
      return t;
    }
    return;
  }
  if (del && !part) {
    db.tasks = db.tasks.filter((t) => t.dealId !== id);
    db.deals = db.deals.filter((item) => item.id !== id);
    return {};
  }
  if (part && !["stage", "card", "deadline"].includes(part)) return;
  if (b.stageId && stage(b.stageId)) b.stage = stage(b.stageId).legacyKey;
  if (b.contactId && !person(b.contactId)) return;
  record(d, b);
  return dealView(d);
}
async function request(method, url, body = {}, config = {}) {
  const path = url.split("?")[0].replace(/^\//, "").replace(/^inbox\//, "wazzup/");
  const params = {
    ...Object.fromEntries(new URLSearchParams(url.split("?")[1])),
    ...config?.params,
    ...body,
  };
  const result =
    method === "get" ? read(path, params) : change(path, params, method);
  if (result === undefined) {
    unavailable();
    // Dashboard mutation handlers may also report this rejection via Sonner.
    const existing = new Set(toast.getToasts().map((item) => item.id));
    setTimeout(() => {
      for (const item of toast.getToasts())
        if (item.type === "error" && !existing.has(item.id))
          toast.dismiss(item.id);
    }, 0);
    throw new Error(document.documentElement.lang === "en" ? "Open your CRM to continue" : "Чтобы продолжить, откройте свою CRM");
  }
  if (method !== "get" && !path.startsWith("wazzup/")) {
    persist();
    setTimeout(() => client.invalidateQueries(), 0);
  }
  return { data: structuredClone(result), status: 200 };
}
export const axiosInstance = {
  get: (url, config) => request("get", url, {}, config),
  post: (url, body, config) => request("post", url, body, config),
  patch: (url, body, config) => request("patch", url, body, config),
  put: (url, body, config) => request("put", url, body, config),
  delete: (url, config) => request("delete", url, config?.data, config),
};
