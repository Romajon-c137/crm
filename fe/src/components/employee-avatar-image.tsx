"use client";

import { AvatarImage } from "@/components/ui/avatar";
import { useUserAvatarUrl } from "@/hooks/useUsers";

export function EmployeeAvatarImage({ userId, initialUrl }: {
  userId: string;
  initialUrl?: string | null;
}) {
  const avatarUrl = useUserAvatarUrl(userId, initialUrl);
  return avatarUrl ? <AvatarImage src={avatarUrl} alt="" /> : null;
}
