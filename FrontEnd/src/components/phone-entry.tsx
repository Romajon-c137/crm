"use client";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@/i18n/navigation";
import { axiosInstance as api, API_BASE_URL } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { isAxiosError } from "axios";
import { ShieldCheck } from "lucide-react";
import { finishAccountChange } from "@/hooks/useAuth";

type Preview = { name: string; role: string; company: string; phone: string };
export function PhoneEntry({ recovery = false }: { recovery?: boolean }) {
  const [token, setToken] = useState<string>();
  const [phone, setPhone] = useState("");
  const [name, setName] = useState<string>();
  const [code, setCode] = useState("");
  const [ticket, setTicket] = useState("");
  const [existing, setExisting] = useState(false);
  const [sent, setSent] = useState(false);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [email, setEmail] = useState("");
  const [byEmail, setByEmail] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => setToken(location.hash.slice(1)), []);
  useEffect(() => {
    if (left) {
      const id = setTimeout(() => setLeft((n) => n - 1), 1000);
      return () => clearTimeout(id);
    }
  }, [left]);
  const preview = useQuery({
    queryKey: ["phone-preview", token],
    enabled: !!token && !recovery,
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
    queryFn: async () =>
      (await api.post<Preview>("phone/preview", { token })).data,
  });
  const person = (name ?? preview.data?.name ?? "").trim();
  const account = existing || byEmail;
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      const status = isAxiosError(e) ? e.response?.status : 0;
      const message = isAxiosError(e) ? e.response?.data?.message : "";
      setError(
        status === 429
          ? "Слишком много попыток. Повторите позже."
          : status === 503
            ? "WhatsApp сейчас недоступен. Попробуйте позже."
            : message === "WRONG_PASSWORD"
              ? "Проверьте пароль существующего аккаунта."
              : message === "ALREADY_MEMBER"
                ? "Вы уже в этой компании. Войдите в CRM."
                : status === 409
                  ? "Номер или почта уже связаны с другим аккаунтом. Войдите в существующий аккаунт."
                  : !sent
                    ? "Проверьте номер или срок приглашения."
                    : ticket
                      ? "Не удалось принять приглашение. Проверьте пароль и срок действия ссылки."
                      : "Код неверный или устарел. Запросите новый код.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    await api.post(
      "phone/code",
      recovery ? { kind: "reset", phone } : { kind: "invite", token },
      { timeout: 22000 },
    );
    setSent(true);
    setLeft(60);
    setCode("");
  }
  async function submit() {
    if (!sent) return send();
    if (!ticket && !recovery) {
      const { data } = await api.post("phone/verify", { token, code });
      setTicket(data.ticket);
      setExisting(data.existing);
      setCode("");
      return;
    }
    if (!account && password !== repeat) {
      setError("Пароли не совпадают");
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setError("Слишком длинный пароль");
      return;
    }
    if (recovery) {
      await api.post("phone/reset", { phone, code, password });
      setDone(true);
      return;
    }
    const { data } = await api.post("phone/accept", {
      ticket,
      name: person,
      password,
      email: byEmail ? email : undefined,
    });
    await finishAccountChange(() => {}, data.path.replace(/^\/ru/, ""));
  }
  const unavailable = !recovery && (preview.isError || token === "");
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/40 px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm space-y-5">
        <ShieldCheck className="text-primary size-9" />
        <h1 className="text-xl font-semibold">
          {done
            ? "Пароль изменён"
            : recovery
              ? "Восстановление пароля"
              : unavailable
                ? "Ссылка недействительна"
                : (preview.data?.company ?? "Приглашение в CRM")}
        </h1>
        {unavailable ? (
          <p>Попросите администратора отправить новую ссылку.</p>
        ) : done ? null : !recovery && !preview.data ? (
          <p>Проверяем приглашение…</p>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run(submit);
            }}
          >
            {recovery ? (
              <label className="block text-sm">
                Номер телефона
                <Input
                  type="tel"
                  autoComplete="tel"
                  placeholder="+996 555 000 000"
                  required
                  readOnly={sent}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </label>
            ) : (
              <div className="rounded-xl bg-muted p-3 text-sm">
                <strong>{preview.data?.name}</strong> · {preview.data?.role}
                <p>{preview.data?.phone}</p>
              </div>
            )}
            {!sent && (
              <p className="text-sm text-muted-foreground">
                Подтвердите номер с помощью кода из WhatsApp.
              </p>
            )}
            {sent && !ticket && (
              <>
                <label className="block text-sm">
                  Код из WhatsApp · 5 минут
                  <Input
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    className="text-center tracking-[.5em] h-12 text-lg mt-1"
                    required
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  />
                </label>
                <Button
                  type="button"
                  variant="link"
                  disabled={busy || left > 0}
                  onClick={() => run(send)}
                >
                  Отправить повторно {left || ""}
                </Button>
              </>
            )}
            {ticket && (
              <label className="block text-sm">
                Ваше имя
                <Input
                  required
                  minLength={2}
                  maxLength={80}
                  value={name ?? preview.data?.name ?? ""}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            {ticket && !existing && (
              <label className="flex gap-2 items-center text-sm">
                <input
                  type="checkbox"
                  checked={byEmail}
                  onChange={(e) => setByEmail(e.target.checked)}
                />
                У меня уже есть аккаунт с почтой
              </label>
            )}
            {byEmail && (
              <Input
                type="email"
                placeholder="Email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
            {(ticket || (recovery && sent)) && (
              <>
                <label className="block text-sm">
                  {account
                    ? "Пароль существующего аккаунта"
                    : "Новый пароль · от 8 символов"}
                  <Input
                    type="password"
                    autoComplete={account ? "current-password" : "new-password"}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                {!account && (
                  <label className="block text-sm">
                    Повторите пароль
                    <Input
                      type="password"
                      autoComplete="new-password"
                      required
                      value={repeat}
                      onChange={(e) => setRepeat(e.target.value)}
                    />
                  </label>
                )}
              </>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button className="w-full h-11" disabled={busy}>
              {busy
                ? "Подождите…"
                : !sent
                  ? "Получить код в WhatsApp"
                  : recovery
                    ? "Изменить пароль"
                    : !ticket
                      ? "Подтвердить номер"
                      : "Принять приглашение"}
            </Button>
            {ticket && (
              <Button
                className="w-full h-11"
                variant="outline"
                disabled={busy || person.length < 2}
                type="button"
                onClick={() =>
                  run(async () => {
                    await api.post("phone/google", { name: person, ticket });
                    location.assign(API_BASE_URL + "/phone/google");
                  })
                }
              >
                Продолжить с Google
              </Button>
            )}
          </form>
        )}
        <div className="flex justify-between text-sm text-primary">
          <Link href="/login">Войти в CRM</Link>
          {recovery && <Link href="/forgot-password">Через Email</Link>}
        </div>
      </div>
    </main>
  );
}
