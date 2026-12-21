import { useLocale, useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";
import { formatDate } from "@/lib/helper";
import type { AuditHistoryEntry } from "@/lib/audit-history";

export function ContactHistoryEvent({ entry, names }: { entry: AuditHistoryEntry; names: ReadonlyMap<string, string> }) {
  const locale = useLocale();
  const t = useTranslations("contacts.detail");
  const form = useTranslations("contacts.form");
  const channels = useTranslations("contacts.channels");
  const label = entry.action === "CREATE" ? "created" : entry.action === "DELETE" ? "deleted" : "updated";
  const changes = Object.entries(entry.changes ?? {}).flatMap(([key, change]) => {
    const field = `${key}Label`;
    if (key === "ownerId") return [{ key, label: t("owner"), ...change }];
    if (!form.has(field)) return [];
    return [{ key, label: form(field), ...change }];
  });
  const display = (key: string, value: unknown): string => {
    if (Array.isArray(value)) return value.join(", ") || "—";
    if (typeof value !== "string" || !value) return "—";
    if (key === "ownerId") return names.get(value) ?? t("ownerUnavailable");
    if (key === "channel" && channels.has(value)) return channels(value);
    return value;
  };

  return (
    <>
      <p className="text-sm font-medium">{t(label)}</p>
      <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
        {entry.user && <span>{entry.user.name}</span>}
        <time dateTime={entry.createdAt}>{formatDate(entry.createdAt, locale)}</time>
      </p>
      {entry.action === "UPDATE" && changes.length > 0 && (
        <dl className="mt-2 space-y-2 border-t pt-2 text-xs">
          {changes.map(({ key, label, old, new: value }) => (
            <div key={key} className="space-y-1">
              <dt className="font-medium">{label}</dt>
              <dd className="flex flex-wrap items-start gap-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
                <span className="min-w-0 max-w-full text-muted-foreground">{display(key, old)}</span>
                <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 max-w-full font-medium">{display(key, value)}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}
