"use client";
import { disableWorkspacePush, forgetWorkspacePush } from "@/lib/workspace-push";
import {
  ForgotPasswordBodyType,
  LoginBodyType,
  RegisterBodyType,
  ResetPasswordBodyType,
} from "@/lib/validations/auth.schema";
import { authService } from "@/services/auth.service";
import { ApiError } from "@/types/error.type";
import { useApiError } from "@/hooks/useApiError";
import { clearChatSnapshots } from "@/lib/wazzup-cache";
import {
  announceWorkspaceChange,
  consumeSignInReturn,
  currentLocalePath,
  stopWorkspaceContext,
} from "@/lib/workspace-session";
import { workspaceSelectionPath } from "@/lib/workspace-routing";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useRouter as useLocaleRouter } from "@/i18n/navigation";
import { Locale } from "@/i18n/routing";
import { toast } from "sonner";

export const useLogin = () => {
  const client = useQueryClient();
  const t = useTranslations("auth.toasts");
  const getApiError = useApiError();

  return useMutation({
    mutationFn: (data: LoginBodyType) => {
      return authService.login(data);
    },

    onSuccess: async () => {
      try {
        sessionStorage.removeItem("deer:review-welcome");
      } catch {
        // Storage restrictions must never block sign-in.
      }
      const params = new URLSearchParams(window.location.search);
      const saved = consumeSignInReturn();
      const invite = saved && params.get("invitation") === "1" && saved.startsWith("/invite?") ? saved : null;
      await finishAccountChange(() => client.clear(), invite ?? workspaceSelectionPath(params.get("next")));
    },

    onError: (error: ApiError) => {
      toast.error(getApiError(error, t("loginError")));
    },
  });
};

export const useLogout = () => {
  const client = useQueryClient();
  const t = useTranslations("auth.toasts");
  const getApiError = useApiError();

  return useMutation({
    mutationFn: async () => {
      await disableWorkspacePush().catch(() => undefined);
      return authService.logout();
    },
    onSuccess: () => {
      consumeSignInReturn();
      return finishAccountChange(() => client.clear(), "/login");
    },
    onError: (error: unknown) => {
      toast.error(getApiError(error, t("logoutError")));
    },
  });
};

export const useRegister = () => {
  const client = useQueryClient();
  const t = useTranslations("auth.toasts");
  const getApiError = useApiError();
  return useMutation({
    mutationFn: (data: RegisterBodyType) => {
      return authService.register(data);
    },
    onSuccess: () => {
      consumeSignInReturn();
      return finishAccountChange(() => client.clear(), "/workspaces");
    },
    onError: (error: ApiError) => {
      toast.error(getApiError(error, t("registerError")));
    },
  });
};

export async function finishAccountChange(clearQueries: () => void, path: string) {
  stopWorkspaceContext("navigation");
  clearQueries();
  clearChatSnapshots();
  announceWorkspaceChange();
  await forgetWorkspacePush().catch(() => undefined);
  window.location.replace(currentLocalePath(path));
}

export const useForgotPassword = () => {
  const locale = useLocale() as Locale;
  const t = useTranslations("auth.toasts");
  const getApiError = useApiError();
  return useMutation({
    // Письмо уходит на языке текущего интерфейса.
    mutationFn: (data: ForgotPasswordBodyType) => {
      return authService.forgotPassword({ ...data, locale });
    },
    onError: (error: ApiError) => {
      toast.error(getApiError(error, t("forgotPasswordError")));
    },
  });
};

// Ошибки обрабатывает страница: для AUTH_PASSWORD_RESET_TOKEN_INVALID
// она показывает отдельное состояние со ссылкой на новый запрос.
export const useResetPassword = () => {
  const router = useLocaleRouter();
  const t = useTranslations("auth.toasts");
  return useMutation<{ message: string }, ApiError, ResetPasswordBodyType>({
    mutationFn: (data: ResetPasswordBodyType) => {
      return authService.resetPassword(data);
    },
    onSuccess: () => {
      toast.success(t("resetPasswordSuccess"));
      router.replace("/login");
    },
  });
};

export const useMe = () => {
  return useQuery({
    queryKey: ["auth", "me"],
    queryFn: authService.me,
    staleTime: 5 * 60 * 1000, // 5 mins
  });
};
