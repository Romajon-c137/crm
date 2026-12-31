"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usersService } from "@/services/users.service";
import { axiosInstance as api } from "@/lib/api";
import { isAxiosError } from "axios";
type Invite = { name: string; role: string; phone: string };
type Row = Invite & {
  id: string;
  status: string;
  link: string | null;
  expiresAt: string;
};
const labels: Record<string, string> = {
  sent: "Отправлено",
  pending: "Не отправлено",
  revoked: "Отозвано",
  accepted: "Принято",
  opened: "Ссылка открыта",
  expired: "Истекло",
};
export function PhoneInvitations({ admin }: { admin: boolean }) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false);
  const [name, setName] = useState(""),
    [phone, setPhone] = useState(""),
    [role, setRole] = useState("");
  const [result, setResult] = useState<{ link: string; sent: boolean }>();
  const roles = useQuery({
    queryKey: ["roles"],
    queryFn: usersService.getRoles,
    enabled: open,
  });
  const options =
    roles.data?.filter(
      (r) => admin || ["MANAGER", "SALES_REP"].includes(r.name),
    ) ?? [];
  const list = useQuery({
    queryKey: ["phone-invites"],
    queryFn: async ({ signal }) =>
      (await api.get<Row[]>("phone/invites", { signal })).data,
    refetchInterval: 30000,
  });
  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Ссылка скопирована");
    } catch {
      window.prompt("Скопируйте ссылку", link);
    }
  }
  async function send({ name, phone, role }: Invite) {
    if (busy) return;
    setBusy(true);
    try {
      const { data } = await api.post(
        "phone/invites",
        { name, phone, role },
        { timeout: 25000 },
      );
      setResult(data);
      setOpen(true);
      await list.refetch();
    } catch (e) {
      const status = isAxiosError(e) ? e.response?.status : 0;
      toast.error(
        status === 409
          ? "Сотрудник уже в компании"
          : status === 429
            ? "Лимит отправок. Повторите позже"
            : "Не удалось пригласить. Проверьте номер и роль.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function revoke(id: string) {
    if (!confirm("Отозвать приглашение?")) return;
    try {
      await api.delete("phone/invites/" + id);
      await list.refetch();
    } catch {
      toast.error("Не удалось отозвать приглашение");
    }
  }
  return (
    <section className="rounded-xl border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <strong>Приглашения по телефону</strong>
        <Button
          onClick={() => {
            setName("");
            setRole("");
            setPhone("");
            setResult(undefined);
            setOpen(true);
          }}
        >
          <UserPlus />
          Добавить сотрудника
        </Button>
      </div>
      {list.isError && (
        <Button variant="outline" onClick={() => list.refetch()}>
          Обновить список
        </Button>
      )}
      {!!list.data?.length && (
        <details>
          <summary className="cursor-pointer text-sm">
            Все приглашения · {list.data.length}
          </summary>
          {list.data.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center gap-2 py-3 border-b text-sm"
            >
              <div className="mr-auto">
                <b>{r.name}</b>
                <p className="text-muted-foreground">
                  +{r.phone} · {r.role}
                </p>
              </div>
              <span>{labels[r.status]}</span>
              {r.link && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => copy(r.link!)}
                  >
                    <Copy />
                    Ссылка
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => revoke(r.id)}
                  >
                    Отозвать
                  </Button>
                </>
              )}
              {r.status !== "accepted" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        "Создать новую ссылку и отправить в WhatsApp? Старая перестанет работать.",
                      )
                    )
                      void send(r);
                  }}
                >
                  Отправить снова
                </Button>
              )}
            </div>
          ))}
        </details>
      )}
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
      >
        <DialogContent aria-describedby={undefined} className="sm:max-w-md">
          <DialogTitle>
            {result ? "Приглашение создано" : "Добавить сотрудника"}
          </DialogTitle>
          {result ? (
            <>
              <p>
                {result.sent
                  ? "Приглашение отправлено в WhatsApp."
                  : "WhatsApp не принял сообщение. Скопируйте ссылку и отправьте лично."}
              </p>
              <Input
                readOnly
                value={result.link}
                onFocus={(e) => e.target.select()}
              />
              <Button onClick={() => copy(result.link)}>
                <Copy />
                Копировать ссылку
              </Button>
            </>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void send({ name, phone, role });
              }}
            >
              <label className="block">
                Имя
                <Input
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="block">
                Номер WhatsApp
                <Input
                  type="tel"
                  placeholder="+996 555 000 000"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </label>
              <label className="block">
                Роль
                <select
                  required
                  value={role}
                  className="w-full rounded-lg border p-2 bg-background"
                  onChange={(e) => setRole(e.target.value)}
                >
                  <option value="">Выберите роль</option>
                  {options.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-sm text-muted-foreground">
                Одноразовая ссылка придёт в WhatsApp и будет действовать 72
                часа.
              </p>
              <Button className="w-full" disabled={busy}>
                {busy ? "Отправляем…" : "Пригласить"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
