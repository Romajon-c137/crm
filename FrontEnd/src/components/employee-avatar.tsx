import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export function EmployeeAvatar({ avatarUrl, className }: {
  name: string;
  avatarUrl?: string | null;
  className?: string;
}) {
  return (
    <Avatar className={className} aria-hidden="true">
      {avatarUrl && <AvatarImage src={avatarUrl} alt="" />}
      <AvatarFallback className="border-0 bg-muted text-[0.45em] font-semibold text-foreground" />
    </Avatar>
  );
}
