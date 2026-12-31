"use client";

import {
  Fragment,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  GripVertical,
  RotateCcw,
  Settings2,
} from "lucide-react";
import { toast } from "sonner";
import { useMe } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  fieldSettingsKey,
  dealFieldValuesKey,
  dealFieldsService,
} from "@/services/deal-fields.service";
import type { DealDetail } from "./types";

type Group = "sections" | "fields" | "custom" | "contact";
type Pref = { order: string[]; hidden: string[] };
type Layout = Partial<Record<Group, Pref>>;
type Labels = Record<string, string>;
const empty: Pref = { order: [], hidden: [] };
const event = "deal-layout-change";
function subscribe(update: () => void) {
  window.addEventListener(event, update);
  window.addEventListener("storage", update);
  return () => {
    window.removeEventListener(event, update);
    window.removeEventListener("storage", update);
  };
}
function parse(raw: string | null): Layout {
  try {
    const value = JSON.parse(raw || "{}");
    const clean: Layout = {};
    for (const group of ["sections", "fields", "custom", "contact"] as const) {
      const pref = value[group];
      if (
        pref &&
        [pref.order, pref.hidden].every(
          (a) => Array.isArray(a) && a.every((x) => typeof x === "string"),
        )
      )
        clean[group] = pref;
    }
    return clean;
  } catch {
    return {};
  }
}
export function useDealLayout() {
  const { data: me } = useMe();
  const key = me ? "nstore:deal-layout:v1:" + me.tenantId + ":" + me.id : "";
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return key ? localStorage.getItem(key) : null;
      } catch {
        return null;
      }
    },
    () => null,
  );
  const layout = parse(raw);
  return { layout, key };
}
function ordered(ids: string[], pref: Pref) {
  const allowed = new Set(ids);
  return [...new Set([...pref.order.filter((id) => allowed.has(id)), ...ids])];
}
export function arranged(items: Record<string, ReactNode>, pref: Pref = empty) {
  return ordered(Object.keys(items), pref)
    .filter((id) => !pref.hidden.includes(id))
    .map((id) => <Fragment key={id}>{items[id]}</Fragment>);
}
export function arrangeCustom<T extends { id: string }>(
  items: T[],
  pref: Pref = empty,
) {
  const lookup = new Map(items.map((x) => [x.id, x]));
  return ordered([...lookup.keys()], pref)
    .filter((id) => !pref.hidden.includes(id))
    .map((id) => lookup.get(id)!);
}

function SortRow({
  id,
  label,
  hidden,
  first,
  last,
  move,
  toggle,
  ru,
}: {
  id: string;
  label: string;
  hidden: boolean;
  first: boolean;
  last: boolean;
  move: (delta: number) => void;
  toggle: () => void;
  ru: boolean;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={
        "relative flex items-center rounded-xl border bg-card p-1 " +
        (isDragging ? "z-10 shadow-lg ring-2 ring-primary" : "")
      }
    >
      <button
        type="button"
        className="grid size-10 shrink-0 touch-none cursor-grab place-items-center rounded-lg text-muted-foreground active:cursor-grabbing hover:bg-muted"
        {...attributes}
        {...listeners}
        aria-label={(ru ? "Перетащить " : "Drag ") + label}
      >
        <GripVertical size={18} />
      </button>
      <span
        className={
          "min-w-0 flex-1 break-words text-sm " +
          (hidden ? "text-muted-foreground line-through" : "font-medium")
        }
      >
        {label}
      </span>
      <Button
        size="icon"
        variant="ghost"
        className="size-10"
        disabled={first}
        aria-label={(ru ? "Вверх: " : "Move up: ") + label}
        onClick={() => move(-1)}
      >
        <ArrowUp />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className="size-10"
        disabled={last}
        aria-label={(ru ? "Вниз: " : "Move down: ") + label}
        onClick={() => move(1)}
      >
        <ArrowDown />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className={
          "size-10 " + (hidden ? "text-muted-foreground" : "text-primary")
        }
        aria-label={
          (hidden ? (ru ? "Показать " : "Show ") : ru ? "Скрыть " : "Hide ") +
          label
        }
        onClick={toggle}
      >
        {hidden ? <EyeOff /> : <Eye />}
      </Button>
    </li>
  );
}

export function DealLayoutSettings({
  deal,
  children,
  detailsOnly,
  disabled,
}: {
  deal?: DealDetail;
  children?: ReactNode;
  detailsOnly: boolean;
  disabled: boolean;
}) {
  const { layout, key } = useDealLayout();
  const { data: me } = useMe();
  const ru = useLocale() === "ru";
  const t = useTranslations("pipeline.form"),
    card = useTranslations("pipeline.card"),
    panel = useTranslations("pipeline.leftPanel"),
    common = useTranslations("common"),
    custom = useTranslations("dealFields"),
    detail = useTranslations("pipeline.detail");
  const [open, setOpen] = useState(false);
  const [edited, setDraft] = useState<Layout>();
  const draft = edited ?? layout;
  const [group, setGroup] = useState<Group>("fields");
  const query = useQuery({
    queryKey: [
      ...dealFieldValuesKey,
      deal?.id,
      deal?.stageId,
      me?.id,
      me?.role,
    ],
    enabled: open && !!me && !!deal,
    queryFn: () => dealFieldsService.list(deal!.id),
  });
  const configured = useQuery({
    queryKey: [...fieldSettingsKey, me?.tenantId],
    queryFn: dealFieldsService.settings,
    enabled: !deal && me?.role === "ADMIN",
  });
  const fields = deal
    ? query.data
    : configured.data?.filter((f) => !f.archived);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const groups: Record<Group, string> = {
    sections: ru ? "Разделы" : "Sections",
    fields: ru ? "Основные поля" : "Deal fields",
    custom: ru ? "Доп. поля" : "Custom fields",
    contact: panel("primaryContact"),
  };
  const labels: Record<Group, Labels> = {
    sections: {
      fields: card("details"),
      custom: ru ? "Доп. поля" : "Custom fields",
      contact: panel("primaryContact"),
      ...(!detailsOnly
        ? {
            tasks: panel("tasks"),
            quick: detail("quickActions") + (ru ? " · телефон" : " · mobile"),
          }
        : {}),
    },
    fields: {
      title: t("nameLabel"),
      value: t("valueLabel"),
      closeDate: t("closeDateLabel"),
      stage: t("stageLabel"),
      owner: t("ownerLabel"),
      contact: t("contactLabel"),
      ...(deal?.masterEnabled ? { master: card("participantMaster") } : {}),
      deadline: t("deadline"),
      note: t("noteLabel"),
      createdAt: card("createdAt"),
      updatedAt: card("updatedAt"),
    },
    contact: {
      identity: ru ? "Имя и компания" : "Name and company",
      email: "Email",
      phone: ru ? "Телефон" : "Phone",
      city: ru ? "Город" : "City",
    },
    custom: Object.fromEntries((fields ?? []).map((f) => [f.id, f.name])),
  };
  const pref = draft[group] ?? empty;
  const ids = ordered(Object.keys(labels[group]), pref);
  function change(patch: Partial<Pref>) {
    setDraft({ ...draft, [group]: { ...pref, ...patch } });
  }
  function move(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || to >= ids.length) return;
    const order = arrayMove(ids, from, to);
    const all = [...new Set([...pref.order, ...ids])];
    let i = 0;
    change({ order: all.map((id) => (ids.includes(id) ? order[i++] : id)) });
  }
  function save() {
    try {
      localStorage.setItem(key, JSON.stringify(draft));
      window.dispatchEvent(new Event(event));
      setOpen(false);
      setDraft(undefined);
      toast.success(ru ? "Вид карточки сохранён" : "Card layout saved");
    } catch {
      toast.error(
        ru
          ? "Не удалось сохранить настройки браузера"
          : "Could not save browser preferences",
      );
    }
  }
  const editor = (
    <>
      <div
        className={
          deal
            ? "grid grid-cols-2 gap-1 rounded-xl bg-muted p-1"
            : "settings-tabs"
        }
      >
        {(Object.keys(groups) as Group[])
          .filter((g) => deal || g !== "custom" || me?.role === "ADMIN")
          .map((g) => (
            <button
              type="button"
              key={g}
              aria-pressed={g === group}
              className={
                !deal
                  ? undefined
                  : "min-h-10 rounded-lg px-2 text-sm " +
                    (g === group
                      ? "bg-background font-medium shadow-sm"
                      : "text-muted-foreground")
              }
              onClick={() => setGroup(g)}
            >
              {groups[g]}
            </button>
          ))}
      </div>
      {!deal && group === "custom" && children && (
        <div className="space-y-3 border-b pb-4">
          <h3>{ru ? "Поля компании" : "Workspace fields"}</h3>
          {children}
        </div>
      )}
      <div
        key={group}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1"
      >
        {group !== "sections" && draft.sections?.hidden.includes(group) && (
          <p className="mb-2 text-sm text-amber-700">
            {ru
              ? "Раздел скрыт. Включите его во вкладке «Разделы»."
              : "This section is hidden. Enable it under Sections."}
          </p>
        )}
        {!ids.length && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {(deal ? query : configured).isPending
              ? common("loading")
              : (deal ? query : configured).isError
                ? custom("loadError")
                : ru
                  ? "У этой сделки нет дополнительных полей"
                  : "No custom fields for this deal"}
          </p>
        )}
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (over)
              move(
                ids.indexOf(String(active.id)),
                ids.indexOf(String(over.id)),
              );
          }}
        >
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ul className={deal ? "space-y-1.5" : "settings-sort"}>
              {ids.map((id, index) => (
                <SortRow
                  key={id}
                  id={id}
                  ru={ru}
                  first={!index}
                  last={index === ids.length - 1}
                  label={labels[group][id]}
                  hidden={pref.hidden.includes(id)}
                  move={(delta) => move(index, index + delta)}
                  toggle={() =>
                    change({
                      hidden: pref.hidden.includes(id)
                        ? pref.hidden.filter((x) => x !== id)
                        : [...pref.hidden, id],
                    })
                  }
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
        {!deal && (
          <span className="basis-full text-xs text-muted-foreground">
            {ru
              ? "Порядок и видимость полей сохраняются для вас в этом браузере."
              : "Order and visibility are saved for you in this browser."}
          </span>
        )}
        <Button
          type="button"
          variant="ghost"
          className="mr-auto px-2"
          aria-label={ru ? "Сбросить" : "Reset"}
          onClick={() => setDraft({})}
        >
          <RotateCcw />
          <span className="max-[380px]:hidden">
            {ru ? "Сбросить" : "Reset"}
          </span>
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => (deal ? setOpen(false) : setDraft(undefined))}
        >
          {common("cancel")}
        </Button>
        <Button
          type="button"
          disabled={!key || (!deal && !edited)}
          onClick={save}
        >
          {common("save")}
        </Button>
      </div>
    </>
  );
  if (!deal) {
    const sample: Labels = {
      title: ru ? "Поставка мебели" : "Furniture order",
      value: "125 000",
      closeDate: "24.12.2026",
      stage: ru ? "Переговоры" : "Negotiations",
      owner: ru ? "Анна Ким" : "Anna Kim",
      contact: ru ? "Алексей · Atlas" : "Alex · Atlas",
      identity: ru ? "Алексей · Atlas" : "Alex · Atlas",
      email: "alex@example.com",
      phone: "+996 000 000 000",
      city: ru ? "Бишкек" : "Bishkek",
      deadline: "22.12.2026",
      note: ru ? "Согласовать доставку" : "Confirm delivery",
      createdAt: "18.12.2026",
      updatedAt: "19.12.2026",
    };
    const preview: Record<string, ReactNode> = {};
    for (const section of ["fields", "custom", "contact"] as const) {
      const rows = Object.fromEntries(
        Object.entries(labels[section]).map(([id, label]) => [
          id,
          <div className="grid grid-cols-2 gap-3 py-2.5 text-sm" key={id}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium">
              {sample[id] ??
                configured.data
                  ?.find((f) => f.id === id)
                  ?.options?.find((o) => !o.archived)?.label ??
                "—"}
            </dd>
          </div>,
        ]),
      );
      const list = arranged(rows, draft[section]);
      if (list.length)
        preview[section] = (
          <section key={section} className="p-5">
            <h4 className="mb-2 font-semibold">{labels.sections[section]}</h4>
            <dl className="divide-y">{list}</dl>
          </section>
        );
    }
    preview.tasks = (
      <section className="p-5">
        <h4 className="font-semibold">{panel("tasks")}</h4>
        <p className="mt-3 flex items-center gap-2 text-sm">
          <span className="size-4 rounded border" />
          {ru ? "Отправить предложение" : "Send proposal"}
        </p>
      </section>
    );
    preview.quick = (
      <section className="p-5">
        <h4 className="font-semibold">{labels.sections.quick}</h4>
        <div className="mt-3 flex gap-2 text-sm">
          <span className="rounded-lg bg-secondary px-3 py-2">
            {ru ? "Позвонить" : "Call"}
          </span>
          <span className="rounded-lg bg-secondary px-3 py-2">WhatsApp</span>
        </div>
      </section>
    );
    const cards = arranged(preview, draft.sections);
    return (
      <div className="space-y-6">
        <div className="settings-panel space-y-3">{editor}</div>
        <div className="space-y-3">
          <h3 className="text-lg font-semibold">
            {ru ? "Пример карточки сделки" : "Deal card preview"}
          </h3>
          <div className="divide-y overflow-hidden rounded-xl border bg-card [overflow-wrap:anywhere]">
            {cards.length ? (
              cards
            ) : (
              <p className="p-5 text-sm text-muted-foreground">
                {ru ? "Все разделы скрыты" : "All sections hidden"}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }
  const title = ru ? "Настроить карточку" : "Customize card";
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        id={"layout-" + (deal?.id ?? "settings")}
        disabled={!key || disabled}
        title={
          disabled
            ? ru
              ? "Сначала сохраните изменения сделки"
              : "Save deal changes first"
            : title
        }
        onClick={() => {
          setDraft(layout);
          setGroup("fields");
          setOpen(true);
        }}
      >
        <Settings2 />
        {title}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className="flex max-h-[90dvh] flex-col gap-3 overflow-hidden p-4 sm:max-w-lg sm:p-5"
        >
          <DialogHeader className="text-left">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {ru
                ? "Перетаскивайте строки за точки. Нажмите на глаз, чтобы скрыть или вернуть поле. Только для вас в этом браузере и пространстве."
                : "Drag the handles or use arrows. Use the eye to hide or show items. Only for you in this browser and workspace."}
            </DialogDescription>
          </DialogHeader>
          {editor}
        </DialogContent>
      </Dialog>
    </>
  );
}
