"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useApiError } from "@/hooks/useApiError";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { useRouter } from "@/i18n/navigation";
import { Eye, EyeOff, Loader2, AlertCircle, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { invitationsService } from "@/services/invitations.service";
import { authService } from "@/services/auth.service";
import { finishAccountChange } from "@/hooks/useAuth";
import { reloadRestoredWorkspace, rememberSignInReturn } from "@/lib/workspace-session";
import { BrandLogo } from "@/components/BrandLogo";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";

function InviteContent() {
  const t = useTranslations("auth.invite");
  const getApiError = useApiError();
  const router = useRouter();
  const client = useQueryClient();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const verification = useQuery({
    queryKey: ["invitation-verification", token],
    queryFn: ({ signal }) => invitationsService.verify(token!, signal),
    enabled: Boolean(token),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const inviteData = verification.data;
  const account = useQuery({
    queryKey: ["auth", "workspaces", "invitation"],
    queryFn: ({ signal }) => authService.workspaces({ signal, redirectOnUnauthorized: false }),
    enabled: inviteData?.existingAccount === true,
    staleTime: 0,
  });
  const needsSignIn = isAxiosError(account.error) && account.error.response?.status === 401;

  const [form, setForm] = useState({
    name: "",
    password: "",
    confirmPassword: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => reloadRestoredWorkspace(), []);

  function signInForInvitation() {
    if (!token) return;
    rememberSignInReturn(`/invite?token=${encodeURIComponent(token)}`);
    router.push("/login?invitation=1");
  }

  async function acceptExisting() {
    if (!token || inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      await invitationsService.acceptExisting(token);
      await finishAccountChange(() => client.clear(), "/workspaces");
    } catch (err) {
      setFormError(getApiError(err, t("errorAcceptFailed")));
      setSubmitting(false);
      inFlight.current = false;
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || inFlight.current) return;
    setFormError(null);

    if (!form.name.trim()) {
      setFormError(t("errorNameRequired"));
      return;
    }

    if (form.password.length < 8) {
      setFormError(t("errorPasswordTooShort"));
      return;
    }

    if (form.password !== form.confirmPassword) {
      setFormError(t("errorPasswordMismatch"));
      return;
    }

    inFlight.current = true;
    setSubmitting(true);

    try {
      await invitationsService.accept({
        token,
        name: form.name.trim(),
        password: form.password,
        confirmPassword: form.confirmPassword,
      });

      await finishAccountChange(() => client.clear(), "/workspaces");
    } catch (err) {
      setFormError(getApiError(err, t("errorRegisterFailed")));
      setSubmitting(false);
      inFlight.current = false;
    }
  };

  const getRoleLabel = (role: string) => {
    if (role === "ADMIN") return "Admin";
    if (role === "MANAGER") return "Manager";
    if (role === "SALES_REP") return "Sales Rep";
    return role;
  };

  if (token && verification.isPending) {
    return (
      <div className="flex flex-col items-center justify-center p-8 text-center" style={{ minHeight: 320 }}>
        <Loader2 size={32} className="animate-spin text-[#534AB7] mb-4" />
        <p className="text-[#1A1A18] font-medium" style={{ fontSize: 15 }}>{t("verifying")}</p>
        <p className="text-[#6B6B67] mt-1" style={{ fontSize: 13 }}>{t("verifyingHint")}</p>
      </div>
    );
  }

  if (!inviteData || verification.isError) {
    return (
      <div className="p-6 text-center">
        <div className="size-12 rounded-full flex items-center justify-center mx-auto mb-4" style={{ background: "#FEE2E2" }}>
          <AlertCircle size={22} className="text-[#DC2626]" />
        </div>
        <h2 className="text-[#1A1A18] mb-2" style={{ fontSize: 16, fontWeight: 600 }}>{t("errorTitle")}</h2>
        <p className="text-[#6B6B67] mb-6 max-w-[320px] mx-auto" style={{ fontSize: 13, lineHeight: 1.5 }}>
          {token ? getApiError(verification.error, t("errorInvalidOrExpired")) : t("errorNoToken")}
        </p>
        <Button
          onClick={() => router.push("/login")}
          className="w-full h-10 rounded-[10px] bg-[#534AB7] hover:bg-[#4840A0] text-white"
          style={{ fontSize: 13 }}
        >
          {t("backToLogin")}
        </Button>
      </div>
    );
  }

  return (
    <div>
      {/* Premium Header/Branding inside the form card */}
      <div className="p-6 pb-4 border-b border-[#E8E7E2]" style={{ background: "linear-gradient(180deg, #F9F8FD 0%, #FFFFFF 100%)" }}>
        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full mb-3 w-fit" style={{ background: "#EEEDFE", border: "1px solid #D1CFED" }}>
          <Sparkles size={11} className="text-[#534AB7]" />
          <span className="text-[#534AB7] font-semibold" style={{ fontSize: 10 }}>{t("badge")}</span>
        </div>
        <h2 className="text-[#1A1A18] tracking-tight" style={{ fontSize: 18, fontWeight: 600 }}>
          {t("title", { companyName: inviteData.companyName })}
        </h2>
        <p className="text-[#6B6B67] mt-1" style={{ fontSize: 13, lineHeight: 1.4 }}>
          {t.rich(inviteData.existingAccount ? "invitedAsExisting" : "invitedAs", {
            roleName: getRoleLabel(inviteData.role),
            role: (chunks) => <span className="font-semibold text-[#534AB7]">{chunks}</span>,
          })}
        </p>
      </div>

      {inviteData.existingAccount ? (
        <div className="space-y-4 p-6 text-sm text-[#6B6B67]">
          <p>{t("existingEmail", { email: inviteData.email })}</p>
          {formError && <p role="alert" className="text-destructive">{formError}</p>}
          {account.isPending ? (
            <Loader2 aria-label={t("loading")} className="size-4 animate-spin" />
          ) : account.isError && !needsSignIn ? (
            <Button type="button" variant="outline" onClick={() => void account.refetch()}>{t("retryAccount")}</Button>
          ) : (
            <>
              {!needsSignIn && (
                <Button type="button" className="w-full" disabled={submitting} onClick={() => void acceptExisting()}>
                  {submitting && <Loader2 className="size-4 animate-spin" />}
                  {t("acceptInvitation")}
                </Button>
              )}
              <Button type="button" variant={needsSignIn ? "default" : "outline"} className="w-full"
                disabled={submitting} onClick={signInForInvitation}>
                {t(needsSignIn ? "signInToAccept" : "useAnotherAccount")}
              </Button>
            </>
          )}
        </div>
      ) : <form onSubmit={handleSubmit} className="p-6 space-y-4">
        {formError && (
          <div className="flex items-start gap-2 p-3 rounded-lg text-sm text-[#A32D2D]" style={{ background: "#FEE2E2", border: "1px solid #FECACA" }}>
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span style={{ fontSize: 12 }}>{formError}</span>
          </div>
        )}

        {/* Email - Prefilled & Disabled */}
        <div className="space-y-1.5">
          <Label className="text-[#6B6B67]" style={{ fontSize: 12, fontWeight: 500 }}>{t("emailLabel")}</Label>
          <Input
            type="email"
            value={inviteData.email}
            disabled
            className="bg-[#F8F8F7] text-[#9A9A95] border-[#E8E7E2] select-none"
            style={{ fontSize: 13 }}
          />
        </div>

        {/* Name */}
        <div className="space-y-1.5">
          <Label htmlFor="name" className="text-[#6B6B67]" style={{ fontSize: 12, fontWeight: 500 }}>{t("fullNameLabel")}</Label>
          <Input
            id="name"
            type="text"
            placeholder={t("fullNamePlaceholder")}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="h-10 rounded-[10px] border-[#E8E7E2] text-[#1A1A18] focus-visible:ring-[#534AB7]/30 focus-visible:border-[#534AB7]"
            style={{ fontSize: 13 }}
            required
          />
        </div>

        {/* Password */}
        <div className="space-y-1.5">
          <Label htmlFor="password" className="text-[#6B6B67]" style={{ fontSize: 12, fontWeight: 500 }}>{t("newPasswordLabel")}</Label>
          <div className="relative flex items-center">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              placeholder={t("newPasswordPlaceholder")}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="h-10 pr-10 rounded-[10px] border-[#E8E7E2] text-[#1A1A18] focus-visible:ring-[#534AB7]/30 focus-visible:border-[#534AB7]"
              style={{ fontSize: 13 }}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 text-[#6B6B67] hover:text-[#1A1A18] p-1 bg-transparent border-0 cursor-pointer"
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>

        {/* Confirm Password */}
        <div className="space-y-1.5">
          <Label htmlFor="confirmPassword" className="text-[#6B6B67]" style={{ fontSize: 12, fontWeight: 500 }}>{t("confirmPasswordLabel")}</Label>
          <Input
            id="confirmPassword"
            type="password"
            placeholder={t("confirmPasswordPlaceholder")}
            value={form.confirmPassword}
            onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
            className="h-10 rounded-[10px] border-[#E8E7E2] text-[#1A1A18] focus-visible:ring-[#534AB7]/30 focus-visible:border-[#534AB7]"
            style={{ fontSize: 13 }}
            required
          />
        </div>

        {/* Submit */}
        <Button
          type="submit"
          disabled={submitting}
          className="w-full h-10 rounded-[10px] bg-[#534AB7] hover:bg-[#4840A0] text-white transition-colors cursor-pointer mt-2"
          style={{ fontSize: 13 }}
        >
          {submitting ? (
            <>
              <Loader2 size={14} className="animate-spin mr-2" />
              {t("submitting")}
            </>
          ) : (
            t("submit")
          )}
        </Button>
      </form>}
    </div>
  );
}

export default function InvitePage() {
  const t = useTranslations("auth.invite");
  const tc = useTranslations("auth.shared");
  return (
    <div
      className="relative min-h-svh flex flex-col items-center justify-center px-4 py-16 bg-[#F8F8F7]"
      style={{
        fontFamily: "Inter, system-ui, sans-serif",
      }}
    >
      <div className="absolute right-4 top-4 z-50">
        <LanguageSwitcher className="w-auto min-w-[7.5rem] bg-background/80 backdrop-blur" />
      </div>

      <div className="w-full" style={{ maxWidth: 420 }}>
        {/* Brand Logo Header */}
        <div className="flex flex-col items-center mb-8 text-center">
          <BrandLogo />
        </div>

        {/* Main form card */}
        <div
          className="bg-white border border-[#E8E7E2] rounded-xl overflow-hidden shadow-sm"
          style={{ boxShadow: "0 4px 20px rgba(0,0,0,0.02)" }}
        >
          <Suspense
            fallback={
              <div className="flex flex-col items-center justify-center p-8 text-center" style={{ minHeight: 320 }}>
                <Loader2 size={32} className="animate-spin text-[#534AB7] mb-4" />
                <p style={{ fontSize: 14, color: "#6B6B67" }}>{t("loading")}</p>
              </div>
            }
          >
            <InviteContent />
          </Suspense>
        </div>
      </div>

      <p className="mt-12 text-[#9B9B96]" style={{ fontSize: 12 }}>
        {tc("copyright", { year: "2026" })}
      </p>
    </div>
  );
}
