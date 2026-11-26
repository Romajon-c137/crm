import { useLocale, useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";
import { usePipelineStages, useStageLabel } from "@/hooks/usePipelineStages";
import { formatCurrency, formatDate } from "@/lib/helper";
import type { AuditHistoryEntry } from "@/lib/audit-history";

const fields = ["title", "stage", "value", "owner", "contact", "closeDate", "deadline", "note", "isPaid", "archivedAt"] as const;
type Field = typeof fields[number];

export function DealHistoryEvent({ entry }: { entry: AuditHistoryEntry }) {
  const t = useTranslations("pipeline.card.history");
  const payment = useTranslations("pipeline.paymentStatus");
  const legacyStage = useTranslations("dealStages");
  const locale = useLocale();
  const { getStage } = usePipelineStages();
  const stageLabel = useStageLabel();

  const formatValue = (field: Field, value: unknown, snapshot?: unknown): string => {
    if (field === "stage" && typeof snapshot === "string") return snapshot;
    if (value === null || value === undefined || value === "") return "—";
    if (field === "stage" && typeof value === "string") {
      const stage = getStage(value);
      if (stage) return stageLabel(stage);
      return legacyStage.has(value) ? legacyStage(value) : t("unknownStage");
    }
    if (field === "isPaid") return payment(value ? "paid" : "unpaid");
    if (field === "value" && Number.isFinite(Number(value))) return formatCurrency(Number(value));
    if ((field === "closeDate" || field === "deadline") && typeof value === "string") {
      return new Date(value).toLocaleDateString(locale, { timeZone: "UTC" });
    }
    return typeof value === "string" || typeof value === "number" ? String(value) : "—";
  };

  const changes: Record<string, { old: unknown; new: unknown } | undefined> = {
    ...entry.changes,
    stage: entry.changes.stageId ?? entry.changes.stage,
    owner: entry.changes.ownerName ?? (entry.changes.ownerId ? { old: t("unknownPerson"), new: t("unknownPerson") } : undefined),
    contact: entry.changes.contactName ?? (entry.changes.contactId ? { old: t("unknownPerson"), new: t("unknownPerson") } : undefined),
  };
  const title = entry.action === "CREATE" ? "created" : entry.action === "DELETE" ? "deleted" : "updated";

  return (
    <>
      <p className="text-sm font-medium">{t(title)}</p>
      <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
        {entry.user && <span>{entry.user.name}</span>}
        <time dateTime={entry.createdAt}>{formatDate(entry.createdAt, locale)}</time>
      </p>
      {entry.action === "UPDATE" && (
        <dl className="mt-2 space-y-2 border-t pt-2 text-xs">
          {fields.map((field) => {
            const change = changes[field];
            if (!change) return null;
            const snapshot = field === "stage" ? entry.changes.stageName : undefined;
            return (
              <div key={field} className="space-y-1">
                <dt className="font-medium">{t(field)}</dt>
                <dd className="flex flex-wrap items-start gap-2 whitespace-pre-wrap break-words">
                  <span className="min-w-0 max-w-full text-muted-foreground">{formatValue(field, change.old, snapshot?.old)}</span>
                  <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 max-w-full font-medium">{formatValue(field, change.new, snapshot?.new)}</span>
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </>
  );
}
