"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export function ChatAvatar({ src, className }: {
  src?: string | null;
  className?: string;
}) {
  return (
    <Avatar className={className ?? "size-10"}>
      {src && <AvatarImage src={src} alt="" referrerPolicy="no-referrer" />}
      <AvatarFallback />
    </Avatar>
  );
}
