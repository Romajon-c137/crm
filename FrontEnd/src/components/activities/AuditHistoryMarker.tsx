import { History, Plus } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmployeeAvatarImage } from "@/components/employee-avatar-image";
import type { AuditHistoryEntry } from "@/lib/audit-history";

export function AuditHistoryMarker({ entry }: { entry: AuditHistoryEntry }) {
  if (entry.user) {
    return (
      <Avatar className="size-8 border bg-background">
        <EmployeeAvatarImage userId={entry.user.id} initialUrl={entry.user.avatarUrl} />
        <AvatarFallback className="text-[10px]" />
      </Avatar>
    );
  }
  const Icon = entry.action === "CREATE" ? Plus : History;
  return (
    <span className="flex size-8 items-center justify-center rounded-full border bg-background text-muted-foreground">
      <Icon className="size-4" aria-hidden="true" />
    </span>
  );
}
