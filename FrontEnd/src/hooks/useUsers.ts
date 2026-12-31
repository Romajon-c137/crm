"use client";

import { useCallback } from "react";
import type { UserOption } from "@/lib/validations/users.schema";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { usersService } from "@/services/users.service";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useApiError } from "@/hooks/useApiError";

export const userKeys = {
  all: ["users"] as const,
  lists: () => [...userKeys.all, "list"] as const,
};

export const usersListQuery = {
  queryKey: userKeys.lists(),
  queryFn: usersService.getAll,
  staleTime: 30_000,
};

export const useGetUsers = () => useQuery(usersListQuery);

export const useUserAvatarUrl = (userId: string, initialUrl?: string | null) => {
  const select = useCallback((users: UserOption[]) => {
    const user = users.find(({ id }) => id === userId);
    return user?.avatarUrl === undefined ? initialUrl ?? null : user.avatarUrl;
  }, [userId, initialUrl]);

  return useQuery({ ...usersListQuery, select }).data;
};

export const useUpdateUser = () => {
  const queryClient = useQueryClient();
  const t = useTranslations("settings.members.toasts");
  const getApiError = useApiError();

  return useMutation({
    mutationFn: ({ id, name, role }: { id: string; name?: string; role?: string }) =>
      usersService.update(id, { name, role }),
    onSuccess: () => {
      toast.success(t("updateSuccess"));
      queryClient.invalidateQueries({ queryKey: userKeys.lists() });
    },
    onError: (error: unknown) => {
      toast.error(getApiError(error, t("updateError")));
    },
  });
};

export const useDeleteUser = () => {
  const queryClient = useQueryClient();
  const t = useTranslations("settings.members.toasts");
  const getApiError = useApiError();

  return useMutation({
    mutationFn: (id: string) => usersService.delete(id),
    onSuccess: () => {
      toast.success(t("deleteSuccess"));
      queryClient.invalidateQueries({ queryKey: userKeys.lists() });
    },
    onError: (error: unknown) => {
      toast.error(getApiError(error, t("deleteError")));
    },
  });
};
