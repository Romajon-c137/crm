"use client";
import { useState, type ReactNode } from "react";
import { useTranslations, useLocale, useNow } from "next-intl";
import { Phone, Mail, Users, FileText, Clock, Paperclip, X } from "lucide-react";
import {
  ActivityType,
  ActivityItem,
  CreateActivityForContactBodyType
} from "@/lib/validations/activities.scheme";
import LogActivityForm from "./LogActivityForm";
import { formatDate, getInitials } from "@/lib/helper";
import { useRelativeTime } from "@/lib/format";
import { useDeleteActivityAttachment } from "@/hooks/useActivities";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmployeeAvatarImage } from "@/components/employee-avatar-image";
import { cn } from "@/lib/utils";

export type ActivityTab = ActivityType;

export type TimelineEvent = { id: string; date: string | Date; marker: ReactNode; content: ReactNode };

interface ActivityTimelineProps {
  activities: ActivityItem[];
  events?: TimelineEvent[];
  historyFooter?: ReactNode;
  heading?: string;
  composerLabel?: string;
  tools?: ReactNode;
  onSubmitActivity?: (
    data: CreateActivityForContactBodyType,
    file: File | null,
    reset: () => void,
  ) => void;
  isPendingSubmit?: boolean;
  entityType?: "contact" | "deal";
  className?: string;
}

const TYPE_CONFIG: Record<
  ActivityType,
  { iconBg: string; iconColor: string; icon: typeof Phone }
> = {
  [ActivityType.MEETING]: {
    iconBg: "#FEF3E2",
    iconColor: "#854F0B",
    icon: Users,
  },
  [ActivityType.EMAIL]: {
    iconBg: "#EEEDFE",
    iconColor: "#534AB7",
    icon: Mail,
  },
  [ActivityType.CALL]: {
    iconBg: "#E8F5E0",
    iconColor: "#3B6D11",
    icon: Phone,
  },
  [ActivityType.NOTE]: {
    iconBg: "#F1EFE8",
    iconColor: "#9B9B96",
    icon: FileText,
  },
};

export default function ActivityTimeline({
  activities,
  events,
  historyFooter,
  heading,
  composerLabel,
  tools,
  onSubmitActivity,
  isPendingSubmit,
  entityType = "contact",
  className,
}: ActivityTimelineProps) {
  const t = useTranslations("activities.timeline");
  const tType = useTranslations("activities.types");
  const tAttachment = useTranslations("activities.attachment");
  const locale = useLocale();
  const showActor = events !== undefined;
  const relativeTime = useRelativeTime();
  const now = useNow({ updateInterval: 60_000 });
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const deleteAttachment = useDeleteActivityAttachment();

  const toggleExpand = (id: string) =>
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));

  const entries = activities.map((activity) => ({ kind: "activity" as const, activity, date: activity.date }));
  const timeline = events
    ? [...entries, ...events.map((event) => ({ kind: "event" as const, event, date: event.date }))]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    : entries;

  const composer = onSubmitActivity && <LogActivityForm
    onSubmit={onSubmitActivity}
    isPending={isPendingSubmit}
    entityType={entityType}
  />;

  return (
    <div className={cn("flex-1 flex flex-col overflow-y-auto bg-[#F8F8F7] dark:bg-background max-md:min-w-0", className)}>
      {heading && <h2 className="px-6 pt-5 text-base font-semibold max-md:px-3">{heading}</h2>}
      {composerLabel ? (
        <details className="mt-2">
          <summary className="mx-6 cursor-pointer rounded-md px-2 py-2 text-sm text-primary hover:bg-muted max-md:mx-3">
            {composerLabel}
          </summary>
          {composer}
        </details>
      ) : composer}
      {tools}
      {!heading && (
        <p className="px-6 pt-5 pb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase max-md:px-3">
          {t("history")}
        </p>
      )}

      {/* Timeline items */}
      <div className={cn("px-6 pb-6 flex flex-col gap-0 relative max-md:px-3", heading && "pt-4")}>
        {timeline.map((entry, index) => {
          const hasNext = index < timeline.length - 1;
          const connector = hasNext && <div aria-hidden="true" className="absolute bottom-0 left-4 top-7 w-px bg-border" />;
          if (entry.kind === "event") {
            return (
              <div key={`event-${entry.event.id}`} className="relative flex gap-3">
                {connector}
                <div className="relative z-10 mt-0.5 size-8 shrink-0">{entry.event.marker}</div>
                <div className="mb-3 min-w-0 flex-1 rounded-[10px] border border-border bg-background px-3.5 py-3">
                  {entry.event.content}
                </div>
              </div>
            );
          }
          const item = entry.activity;
          const config = TYPE_CONFIG[item.type];
          const Icon = config.icon;
          const isExpanded = expanded[item.id];
          const note = item.note ?? "";
          const bodyPreview =
            note.length > 100 && !isExpanded
              ? note.slice(0, 100) + "…"
              : note;
          const isFuture = item.date ? new Date(item.date).getTime() > now.getTime() : false;

          return (
            <div key={item.id} className="flex gap-3 relative">
              {connector}
              {showActor && item.user ? (
                <Avatar className="z-10 mt-0.5 size-8 shrink-0 border bg-background">
                  <EmployeeAvatarImage userId={item.user.id} initialUrl={item.user.avatarUrl} />
                  <AvatarFallback className="text-[10px]">{getInitials(item.user.name)}</AvatarFallback>
                </Avatar>
              ) : (
                <div
                  className="z-10 mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-border"
                  style={{ background: config.iconBg }}
                >
                  <Icon size={14} color={config.iconColor} strokeWidth={2} />
                </div>
              )}

              {/* Content card */}
              <div className="flex-1 bg-background rounded-[10px] border border-border px-3.5 py-3 mb-3 max-md:min-w-0">
                {/* Card header */}
                <div className="mb-1.5 flex flex-wrap items-start justify-between gap-x-2">
                  <div>
                    <p
                      className="text-foreground"
                      style={{ fontSize: 13, fontWeight: 500, marginBottom: 2 }}
                    >
                      {item.title || tType(item.type.toLowerCase() as Lowercase<ActivityType>)}
                    </p>
                    <div
                      className="flex items-center gap-1 text-muted-foreground"
                      style={{ fontSize: 11 }}
                    >
                      {showActor && item.user?.name && <span>{item.user.name} ·</span>}
                      <Clock size={10} />
                      {isFuture || showActor ? formatDate(item.date, locale) : relativeTime(item.date)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {item.date && !showActor && (
                      <span
                        className="px-2 py-0.5 rounded-full border"
                        style={{
                          fontSize: 10,
                          fontWeight: 500,
                          color: isFuture ? "#854F0B" : "#3B6D11",
                          background: isFuture ? "#FEF3E2" : "#E8F5E0",
                          borderColor: isFuture ? "#FED7AA" : "#D9F99D",
                        }}
                      >
                        {relativeTime(item.date)}
                      </span>
                    )}
                    <span
                      className="px-2 py-0.5 rounded-full"
                      style={{
                        fontSize: 10,
                        fontWeight: 500,
                        color: config.iconColor,
                        background: config.iconBg,
                      }}
                    >
                      {tType(item.type.toLowerCase() as Lowercase<ActivityType>)}
                    </span>
                  </div>
                </div>

                {/* Body */}
                <p
                  className="text-muted-foreground"
                  style={{
                    fontSize: 12,
                    lineHeight: 1.65,
                    marginBottom: note.length > 100 ? 4 : 0,
                  }}
                >
                  {bodyPreview}
                </p>
                {note.length > 100 && (
                  <button
                    onClick={() => toggleExpand(item.id)}
                    className="text-primary bg-transparent border-0 cursor-pointer p-0 max-md:min-h-10"
                    style={{ fontSize: 11, marginBottom: 0 }}
                  >
                    {isExpanded ? t("collapse") : t("expand")}
                  </button>
                )}

                {/* Attachment */}
                {item.attachmentUrl && (
                  <div className="flex items-center gap-1.5 mt-2 pt-2 border-t border-border">
                    <a
                      href={item.attachmentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 text-primary hover:underline max-md:min-h-10"
                      style={{ fontSize: 11, textDecoration: "none" }}
                    >
                      <Paperclip size={11} />
                      {tAttachment("view")}
                    </a>
                    <button
                      type="button"
                      onClick={() => deleteAttachment.mutate(item.id)}
                      disabled={deleteAttachment.isPending}
                      className="text-muted-foreground hover:text-destructive bg-transparent border-0 cursor-pointer p-0 max-md:size-10 max-md:flex max-md:items-center max-md:justify-center"
                      aria-label={tAttachment("remove")}
                    >
                      <X size={11} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {historyFooter}
      </div>
    </div>
  );
}
