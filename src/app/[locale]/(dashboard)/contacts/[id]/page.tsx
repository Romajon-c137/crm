"use client";

import { useMe } from "@/hooks/useAuth";
import { WazzupChatButton } from "@/components/WazzupChatButton";
import { useState } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ContactInfoPanel } from "../_components/ContactInfoPanel";
import { CreateDealSheet } from "@/app/[locale]/(dashboard)/pipeline/_components/CreateDealSheet";
import ActivityTimeline, { type TimelineEvent } from "@/components/activities/ActivityTimeline";
import { ContactDetailSkeleton } from "../_components/ContactDetailSkeleton";
import { Button } from "@/components/ui/button";
import {
  MobileDetailTabs,
  mobileTabPanelClass,
  type MobileDetailTab,
} from "@/components/mobile-detail-tabs";
import { useContactHistory, useGetContact } from "@/hooks/useContacts";
import { useGetUsers } from "@/hooks/useUsers";
import { useParams } from "next/navigation";
import {
  useContactActivities,
  useCreateContactActivity,
  useUploadActivityAttachment,
} from "@/hooks/useActivities";

import { CreateActivityForContactBodyType } from "@/lib/validations/activities.scheme";

import { AuditHistoryMarker } from "@/components/activities/AuditHistoryMarker";
import { ContactHistoryEvent } from "../_components/ContactHistoryEvent";

export default function ContactDetailPage() {
  const { data: me } = useMe();
  const t = useTranslations("contacts");
  const common = useTranslations("common");
  const [isCreateDealOpen, setIsCreateDealOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileDetailTab>("info");
  // Get contact ID from URL params
  const params = useParams();
  const id = params.id as string;

  const getContactDetail = useGetContact(id);
  const activities = useContactActivities(id);
  const history = useContactHistory(id, getContactDetail.isSuccess);
  const users = useGetUsers();
  const createActivity = useCreateContactActivity(id);
  const uploadAttachment = useUploadActivityAttachment();

  if (getContactDetail.isLoading) {
    return <ContactDetailSkeleton />;
  }

  const contact = getContactDetail.data;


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

  if (!contact || getContactDetail.isError) {
    return <div>{t("detail.notFound")}</div>;
  }
  const entries = history.data?.pages.flatMap((page) => page.entries) ?? [];
  if (!entries.some((entry) => entry.action === "CREATE")) {
    entries.push({ id: `creation-${id}`, action: "CREATE", createdAt: new Date(contact.createdAt).toISOString(), changes: {}, user: null });
  }
  const names = new Map(users.data?.map((user) => [user.id, user.name]));
  const events: TimelineEvent[] = entries.map((entry) => ({
    id: entry.id,
    date: entry.createdAt,
    marker: <AuditHistoryMarker entry={entry} />,
    content: <ContactHistoryEvent entry={entry} names={names} />,
  }));
  const historyFooter = (
    <>
      {(history.isPending || activities.isPending) && <p className="py-2 text-sm text-muted-foreground">{common("loading")}</p>}
      {(history.isError || activities.isError) && (
        <div role="status" className="flex flex-wrap items-center gap-2 py-2 text-sm text-muted-foreground">
          {t("detail.historyError")}
          <Button size="sm" variant="outline" disabled={history.isFetching || activities.isFetching} onClick={() => {
            if (history.isFetchNextPageError) void history.fetchNextPage();
            else if (history.isError) void history.refetch();
            if (activities.isError) void activities.refetch();
          }}>{t("detail.retry")}</Button>
        </div>
      )}
      {history.hasNextPage && !history.isError && (
        <Button size="sm" variant="outline" className="self-start" disabled={history.isFetching} onClick={() => history.fetchNextPage()}>
          {t("detail.loadMore")}
        </Button>
      )}
    </>
  );

  return (
    <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
      {/* Top bar */}
      <header className="h-14 shrink-0 border-b bg-background flex items-center justify-between px-6 gap-3 max-md:h-auto max-md:min-h-14 max-md:px-3 max-md:py-2">
        {/* Left: back + breadcrumb (on phones: back and name) */}
        <div className="flex items-center gap-2.5 max-md:min-w-0">
          <Button
            variant="outline"
            size="icon"
            className="size-7 border-border text-muted-foreground hover:text-foreground max-md:size-10 max-md:shrink-0"
            asChild
          >
            <Link href="/contacts">
              <ArrowLeft size={13} />
            </Link>
          </Button>

          <div
            className="flex items-center gap-1.5 text-muted-foreground max-md:min-w-0"
            style={{ fontSize: 13 }}
          >
            <Link
              href="/contacts"
              className="text-muted-foreground hover:text-foreground transition-colors max-md:hidden"
              style={{ textDecoration: "none", fontSize: 13 }}
            >
              {t("title")}
            </Link>
            <span className="text-muted-foreground/50 max-md:hidden" style={{ fontSize: 11 }}>
              /
            </span>
            <span
              className="text-foreground max-md:truncate"
              style={{ fontSize: 13, fontWeight: 500 }}
            >
              {contact.name}
            </span>
          </div>
        </div>

        {/* Right: action buttons */}
        <div className="flex items-center gap-2 max-md:shrink-0">
          {(me?.role === "ADMIN" || me?.id === contact.ownerId) && <WazzupChatButton key={id} kind="contact" id={id} contact={contact} />}
          <Button
            size="sm"
            className="h-8 gap-1.5 text-xs max-md:size-10 max-md:px-0"
            onClick={() => setIsCreateDealOpen(true)}
            aria-label={t("detail.addDeal")}
          >
            <Plus size={13} />
            <span className="max-md:hidden">{t("detail.addDeal")}</span>
          </Button>
        </div>
      </header>

      <MobileDetailTabs value={mobileTab} onChange={setMobileTab} activityLabel={t("detail.history")} />

      {/* Split content area (on phones one tab at a time) */}
      <div className="flex flex-1 overflow-hidden">
        <ContactInfoPanel
          key={id}
          contact={contact}
          className={mobileTabPanelClass(mobileTab, "info")}
        />
        <ActivityTimeline
          activities={activities.data ?? []}
          events={events}
          historyFooter={historyFooter}
          heading={t("detail.history")}
          composerLabel={t("detail.addActivity")}
          onSubmitActivity={handleSubmitActivity}
          isPendingSubmit={createActivity.isPending}
          entityType="contact"
          className={mobileTabPanelClass(mobileTab, "activity")}
        />
      </div>

      <CreateDealSheet
        open={isCreateDealOpen}
        onOpenChange={setIsCreateDealOpen}
        defaultContact={contact}
      />
    </div>
  );
}
