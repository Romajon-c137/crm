"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { Eye, EyeOff, Loader2, ArrowLeft } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { LoginBodySchema, LoginBodyType } from "@/lib/validations/auth.schema";
import { useLogin } from "@/hooks/useAuth";
import { API_BASE_URL } from "@/lib/api";
import { workspaceDestination } from "@/lib/workspace-routing";
import { rememberSignInReturn } from "@/lib/workspace-session";

import { BrandLogo } from "@/components/BrandLogo";

function GoogleLinkForm({ attempt }: { attempt: string }) {
  const t = useTranslations("auth.login");
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [hasError, setHasError] = useState(false);

  async function confirmLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || isPending) return;

    setIsPending(true);
    setHasError(false);
    setPassword("");
    try {
      const response = await fetch(`${API_BASE_URL}/auth/google/link`, {
        method: "POST",
        credentials: "include",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, attempt }),
      });
      if (response.ok) {
        window.location.assign("/workspaces");
        return;
      }
    } catch {
      // A failed request requires a new user action.
    }
    setHasError(true);
    setIsPending(false);
  }

  return (
    <form onSubmit={confirmLink} className="w-full space-y-4">
      <p className="text-sm text-muted-foreground">{t("googleLinkDescription")}</p>
      <div className="space-y-1.5">
        <Label htmlFor="google-link-password">{t("googleLinkPassword")}</Label>
        <Input
          id="google-link-password"
          type="password"
          autoComplete="current-password"
          className="h-11"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={isPending}
          required
        />
      </div>
      {hasError && (
        <p role="alert" className="text-sm text-destructive">
          {t("googleLinkError")}
        </p>
      )}
      <Button className="h-11 w-full" disabled={isPending || !password}>
        {isPending && <Loader2 className="size-4 animate-spin" />}
        {isPending ? t("googleLinkSubmitting") : t("googleLinkSubmit")}
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="h-11 w-full"
        disabled={isPending}
        onClick={() => router.replace("/login")}
      >
        {t("googleLinkCancel")}
      </Button>
    </form>
  );
}

const Login = () => {
  const ru = useLocale() === "ru";
  const t = useTranslations("auth.login");
  const tc = useTranslations("auth.shared");
  const tv = useTranslations("auth.validation");
  const linkGoogle = useSearchParams().get("linkGoogle");
  const { mutate: login, isPending } = useLogin();
  const [showPassword, setShowPassword] = useState(false);
  const [passwordMode, setPasswordMode] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginBodyType>({
    defaultValues: { email: "", password: "" },
    resolver: zodResolver(LoginBodySchema),
  });

  function onSubmit(values: LoginBodyType) {
    login(values);
  }
  const handleGoogleLogin = () => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("invitation") !== "1") {
      rememberSignInReturn(
        workspaceDestination(params.get("next")) ?? "/workspaces",
      );
    }
    window.location.href = `${API_BASE_URL}/auth/google`;
  };

  return (
    <div className="flex min-h-svh flex-col items-center bg-[#F8F8F7] px-5 dark:bg-background">
      <section className="my-auto flex w-full max-w-[352px] flex-col items-center gap-8 py-20">
        <h1 className="sr-only">{t("titleDefault")}</h1>
        <div className="my-2">
          <BrandLogo size="large" />
        </div>
        {linkGoogle ? (
          <GoogleLinkForm key={linkGoogle} attempt={linkGoogle} />
        ) : passwordMode ? (
          <div className="w-full">
            <Button
              type="button"
              variant="ghost"
              disabled={isPending}
              className="mb-4 -ml-3"
              onClick={() => {
                setPasswordMode(false);
                setShowPassword(false);
              }}
            >
              <ArrowLeft />
              {t("chooseAnother")}
            </Button>
            <form
              onSubmit={handleSubmit(onSubmit)}
              noValidate
              className="space-y-4"
            >
              {/* Email */}
              <div className="space-y-1.5">
                <Label
                  htmlFor="email"
                  className="text-muted-foreground"
                  style={{ fontSize: 12, fontWeight: 500 }}
                >
                  {ru ? "Телефон или Email" : "Phone or email"}
                </Label>
                <Input
                  id="email"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  className="h-11"
                  aria-invalid={!!errors.email}
                  {...register("email")}
                />
                {errors.email?.message && (
                  <p className="text-destructive" style={{ fontSize: 12 }}>
                    {tv(errors.email.message)}
                  </p>
                )}
              </div>

              {/* Password */}
              <div className="space-y-1.5">
                <Label
                  htmlFor="password"
                  className="text-muted-foreground"
                  style={{ fontSize: 12, fontWeight: 500 }}
                >
                  {tc("passwordLabel")}
                </Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    className="h-11 pr-10"
                    aria-invalid={!!errors.password}
                    {...register("password")}
                  />
                  <button
                    type="button"
                    aria-label={
                      showPassword ? t("hidePassword") : t("showPassword")
                    }
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors bg-transparent border-0 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
                {errors.password?.message && (
                  <p className="text-destructive" style={{ fontSize: 12 }}>
                    {tv(errors.password.message)}
                  </p>
                )}
                <Link
                  href="/recover"
                  className="block text-right pt-1 text-primary hover:underline underline-offset-2 transition-colors"
                  style={{ fontSize: 12, fontWeight: 400 }}
                >
                  {t("forgotPassword")}
                </Link>
              </div>

              {/* Submit */}
              <Button
                className="w-full h-11 hover:bg-primary/90 transition-colors cursor-pointer"
                disabled={isPending}
              >
                {isPending && <Loader2 className="size-4 animate-spin" />}
                {isPending ? t("submitting") : t("submit")}
              </Button>
            </form>
          </div>
        ) : (
          <div className="grid w-full gap-3">
            <Button
              type="button"
              variant="outline"
              className="h-12 rounded-xl bg-card shadow-sm"
              onClick={handleGoogleLogin}
            >
              <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#EA4335"
                  d="M5.266 9.765A7.077 7.077 0 0 1 12 4.909c1.69 0 3.218.6 4.418 1.582l3.51-3.51C17.642 1.091 14.982 0 12 0 7.354 0 3.307 2.68 1.34 6.582l3.926 3.183z"
                />
                <path
                  fill="#4285F4"
                  d="M23.49 12.275c0-.825-.075-1.613-.21-2.383H12v4.567h6.46c-.28 1.48-1.11 2.73-2.37 3.573l3.68 2.855c2.15-1.98 3.72-4.88 3.72-8.612z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.266 14.235A7.098 7.098 0 0 1 4.91 12c0-.79.13-1.556.356-2.235L1.34 6.582A11.968 11.968 0 0 0 0 12c0 1.92.45 3.737 1.25 5.373l4.016-3.138z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.97-1.075 7.96-2.925l-3.68-2.855c-1.025.688-2.337 1.1-4.28 1.1-3.275 0-6.046-2.212-7.034-5.182L.95 17.275C2.918 21.32 7.127 24 12 24z"
                />
              </svg>
              {t("googleSignIn")}
            </Button>
            <Button
              type="button"
              className="h-12 rounded-xl"
              onClick={() => setPasswordMode(true)}
            >
              {t("passwordSignIn")}
            </Button>
            <Link
              href="/register"
              className="mt-2 text-center text-sm font-medium text-primary hover:underline underline-offset-4"
            >
              {t("registerLink")}
            </Link>
          </div>
        )}
      </section>
      {process.env.NODE_ENV === "development" && (
      <footer className="flex flex-wrap justify-center gap-x-5 gap-y-2 pb-7 text-xs text-muted-foreground">
        <Link
          className="hover:underline"
          target="_blank"
          rel="noopener"
          href="/legal/privacy"
        >
          {t("privacyLink")}
        </Link>
        <Link
          className="hover:underline"
          target="_blank"
          rel="noopener"
          href="/legal/terms"
        >
          {t("termsLink")}
        </Link>
      </footer>
      )}
    </div>
  );
};

export default function LoginPage() {
  return <Suspense><Login /></Suspense>;
}
