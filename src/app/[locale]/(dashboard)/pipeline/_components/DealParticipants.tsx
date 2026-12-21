"use client";

import { HoverCard } from "radix-ui";
import { useTranslations } from "next-intl";
import { EmployeeAvatar } from "@/components/employee-avatar";
import { useGetUsers } from "@/hooks/useUsers";
import { Link } from "@/i18n/navigation";
import { Deal } from "./types";

export function DealParticipants({ owner, master, disabled }: Pick<Deal, "owner" | "master"> & {
  disabled: boolean;
}) {
  const t = useTranslations("pipeline.card");
  const { data: users } = useGetUsers();
  const participants = [{ ...owner, assignment: t("participantOwner") }];

  if (master?.id === owner.id) {
    participants[0].assignment = `${t("participantOwner")} · ${t("participantMaster")}`;
  } else if (master) {
    participants.push({ ...master, assignment: t("participantMaster") });
  }

  return (
    <div className="flex shrink-0 items-center gap-1">
      {participants.map((participant) => {
        const employee = users?.find((user) => user.id === participant.id);
        const avatar = (
          <EmployeeAvatar name={participant.name} avatarUrl={employee?.avatarUrl}
            className="size-6 border-2 border-background text-lg" />
        );
        if (disabled) return <span key={participant.id}>{avatar}</span>;
        const href = `/employees/${encodeURIComponent(participant.id)}`;
        return (
          <HoverCard.Root key={participant.id} openDelay={200} closeDelay={200}>
            <HoverCard.Trigger asChild>
              <Link href={href} prefetch={false}
                aria-label={`${participant.name}, ${participant.assignment}`}
                className="relative rounded-full outline-none hover:z-10 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring"
                onPointerDown={(event) => event.stopPropagation()}
                onTouchStart={(event) => event.stopPropagation()}
                onKeyDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}>
                {avatar}
              </Link>
            </HoverCard.Trigger>
            <HoverCard.Portal>
              <HoverCard.Content align="end" sideOffset={5}
                className="z-50 flex w-60 items-start gap-3 rounded-md border bg-popover p-3 text-popover-foreground shadow-md"
                onPointerDown={(event) => event.stopPropagation()}
                onTouchStart={(event) => event.stopPropagation()}
                onKeyDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}>
                <EmployeeAvatar name={participant.name} avatarUrl={employee?.avatarUrl} className="size-9 text-2xl" />
                <div className="min-w-0">
                  <Link href={href} prefetch={false} className="wrap-anywhere text-sm font-medium hover:underline">
                    {participant.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">{participant.assignment}</p>
                  {employee?.role && (
                    <p className="wrap-anywhere text-xs text-muted-foreground">
                      {t("workspaceRole", { role: employee.role })}
                    </p>
                  )}
                </div>
              </HoverCard.Content>
            </HoverCard.Portal>
          </HoverCard.Root>
        );
      })}
    </div>
  );
}
