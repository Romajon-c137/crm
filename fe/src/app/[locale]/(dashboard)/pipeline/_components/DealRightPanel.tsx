import { DealAiAnalyzer } from "./DealAiAnalyzer";
import ActivityTimeline, { type TimelineEvent } from "@/components/activities/ActivityTimeline";
import { CreateActivityForContactBodyType } from "@/lib/validations/activities.scheme";
import { useCreateDealActivity, useDealActivities, useUploadActivityAttachment } from "@/hooks/useActivities";
import { useTranslations } from "next-intl";
import { useDealHistory } from "@/hooks/useDeals";
import { Button } from "@/components/ui/button";
import { AuditHistoryMarker } from "@/components/activities/AuditHistoryMarker";
import { DealHistoryEvent } from "./DealHistoryEvent";
import type { DealDetail } from "./types";
import type { AuditHistoryEntry } from "@/lib/audit-history";
import { cn } from "@/lib/utils";

interface DealRightPanelProps {
  deal: DealDetail;
  className?: string;
}

export function DealRightPanel({ deal, className }: DealRightPanelProps) {
  const dealId = deal.id;
  const t = useTranslations("pipeline.card");
  const common = useTranslations("common");
  const pipeline = useTranslations("pipeline");
  const history = useDealHistory(dealId);
  const activities = useDealActivities(dealId);
  const entries = history.data?.pages.flatMap((page) => page.entries) ?? [];
  if (!entries.some((entry) => entry.action === "CREATE")) {
    const creation: AuditHistoryEntry = {
      id: `creation-${dealId}`, action: "CREATE", createdAt: new Date(deal.createdAt).toISOString(),
      changes: {}, user: null,
    };
    entries.push(creation);
  }
  const events: TimelineEvent[] = entries.map((entry) => ({
    id: entry.id,
    date: entry.createdAt,
    marker: <AuditHistoryMarker entry={entry} />,
    content: <DealHistoryEvent entry={entry} />,
  }));

  const retryHistory = () => {
    if (history.isFetchNextPageError) void history.fetchNextPage();
    else if (history.isError) void history.refetch();
    if (activities.isError) void activities.refetch();
  };
  const historyFooter = (
    <>
      {(history.isPending || activities.isPending) && <p className="py-2 text-sm text-muted-foreground">{common("loading")}</p>}
      {(history.isError || activities.isError) && (
        <div role="status" className="flex flex-wrap items-center gap-2 py-2 text-sm text-muted-foreground">
          {t("history.loadError")}
          <Button size="sm" variant="outline" onClick={retryHistory} disabled={history.isFetching || activities.isFetching}>{t("retry")}</Button>
        </div>
      )}
      {history.hasNextPage && !history.isError && (
        <Button type="button" variant="outline" size="sm" className="self-start" disabled={history.isFetching} onClick={() => history.fetchNextPage()}>
          {t("loadMore")}
        </Button>
      )}
    </>
  );
  const createActivity = useCreateDealActivity(dealId);
  const uploadAttachment = useUploadActivityAttachment();

  const handleSubmitActivity = (
    data: CreateActivityForContactBodyType,
    file: File | null,
    reset: () => void,
  ) => {
    createActivity.mutate(data, {
      onSuccess: (created) => {
        reset();
        if (file) {
          uploadAttachment.mutate({ id: created.id, file });
        }
      },
    });
  };

  return (
    <div className={cn("min-w-0 flex-1 flex flex-col overflow-y-auto bg-[#F8F8F7] dark:bg-background max-md:min-w-0", className)}>
      <ActivityTimeline
        activities={activities.data ?? []}
        events={events}
        historyFooter={historyFooter}
        heading={t("timeline")}
        composerLabel={pipeline("detail.addActivity")}
        tools={
          <details>
            <summary className="mx-6 cursor-pointer rounded-md px-2 py-2 text-sm text-primary hover:bg-muted max-md:mx-3">
              {pipeline("ai.cardTitle")}
            </summary>
            <DealAiAnalyzer dealId={dealId} />
          </details>
        }
        onSubmitActivity={handleSubmitActivity}
        isPendingSubmit={createActivity.isPending}
        entityType="deal"
      />
    </div>
  );
}
