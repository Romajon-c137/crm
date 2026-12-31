"use client";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import type { Target } from "./useImport";
import { Download } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { useText } from "@/components/wa-calls/phone";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { type Job, useImport } from "./useImport";
import { Transfer, useMilestone } from "./Transfer";

function Progress({
  job,
  close,
  reconnecting,
}: {
  job: Job;
  close: () => void;
  reconnecting: boolean;
}) {
  const t = useText();
  const stage = useMilestone(job);
  const done = stage === "done";
  const failed = stage === "failed";
  const saving = stage === "saving";
  const total = saving ? job.fetched : job.total;
  const value = saving ? job.processed : job.scanned;
  const title = {
    listing: t("Ищем чаты в WhatsApp", "Finding WhatsApp chats"),
    reading: t(
      "Загружаем переписку из WhatsApp",
      "Downloading WhatsApp history",
    ),
    saving: t("Добавляем сообщения в Deer CRM", "Adding messages to Deer CRM"),
    done: t("Импорт завершён", "Import complete"),
    failed: t("Импорт прерван", "Import interrupted"),
  }[stage];
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <Transfer stage={stage} />
        <DialogTitle className="text-center" aria-live="polite">
          {title}
        </DialogTitle>
        <DialogDescription className="text-center">
          {failed
            ? t(
                "Проверьте подключение WhatsApp и повторите импорт. Уже добавленные сообщения сохранятся.",
                "Check WhatsApp and retry. Messages already added will be kept.",
              )
            : done
              ? job.fetched
                ? t(
                    "Переписка доступна в разделе «Чаты».",
                    "History is available in Chats.",
                  )
                : t(
                    "Доступных сообщений до подключения номера нет.",
                    "No earlier messages were available.",
                  )
              : reconnecting
                ? t(
                    "Восстанавливаем связь с сервером…",
                    "Reconnecting to the server…",
                  )
                : stage === "listing"
                  ? t(
                      "Ищем личные диалоги на подключённом номере.",
                      "Looking for personal conversations on this number.",
                    )
                  : saving
                    ? t(
                        "Связываем чаты с контактами и пропускаем дубли.",
                        "Linking chats to contacts and skipping duplicates.",
                      )
                    : t(
                        "Получаем доступные сообщения до подключения номера.",
                        "Retrieving messages from before the number was connected.",
                      )}
        </DialogDescription>
        <div
          className="grid gap-2 rounded-xl bg-muted p-4 text-sm tabular-nums"
          role="status"
        >
          {!done && !failed && stage !== "listing" && total > 0 && (
            <progress
              className="w-full accent-primary"
              aria-label={title}
              max={total}
              value={value}
            />
          )}
          <div className="flex justify-between gap-2">
            {stage === "reading"
              ? t("Проверено чатов", "Chats checked")
              : stage === "listing"
                ? t("Найдено чатов", "Chats found")
                : t("Чатов с историей", "Chats with history")}
            <strong>
              {stage === "reading"
                ? job.scanned + " / " + job.total
                : stage === "listing"
                  ? job.total
                  : job.chats}
            </strong>
          </div>
          {stage !== "listing" && (
            <div className="flex justify-between gap-2">
              {saving
                ? t("Обработано сообщений", "Messages processed")
                : t("Получено сообщений", "Messages fetched")}
              <strong>
                {saving ? job.processed + " / " + job.fetched : job.fetched}
              </strong>
            </div>
          )}
          {(saving || done || failed) && (
            <div className="flex justify-between gap-2">
              {t("Добавлено в CRM", "Added to CRM")}
              <strong>{job.added}</strong>
            </div>
          )}
          {done && job.processed > job.added && (
            <div className="flex justify-between gap-2">
              {t("Уже в CRM", "Already in CRM")}
              <strong>{job.processed - job.added}</strong>
            </div>
          )}
          {!!job.skipped && (
            <div className="flex justify-between gap-2">
              {t("Пропущено записей", "Skipped records")}
              <strong>{job.skipped}</strong>
            </div>
          )}
        </div>
        {(done || failed) && (
          <Button onClick={close}>
            {failed ? t("Закрыть", "Close") : t("Всё готово", "All done")}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ChatImport({ tenantId, target, menu }: {tenantId: string} & (
  | { target: Target; menu: (item: React.ReactNode) => React.ReactNode }
  | { target?: undefined; menu?: undefined }
)) {
  const t = useText();
  const {
    job,
    line,
    open,
    close,
    start,
    starting,
    pending,
    error,
    reconnecting,
  } = useImport(tenantId, target);
  if (target) {
    const label = t(
      "Импортировать историю этого чата",
      "Import this chat’s history",
    );
    return (
      <>
        {menu(
        <DropdownMenuItem
          disabled={starting || pending || open}
          onSelect={() => {
            if (!line?.ready || reconnecting)
              return toast.error(
                t(
                  "Проверьте подключение основного номера AstraCalls.",
                  "Check the primary AstraCalls number.",
                ),
              );
            void start();
          }}
        >
          <Download />{label}
        </DropdownMenuItem>
        )}
        {open && job && (
          <Progress
            key={job.id}
            job={job}
            close={close}
            reconnecting={reconnecting}
          />
        )}
      </>
    );
  }
  return (
    <Card>
      <CardContent className="grid gap-2 md:gap-4">
        <div className="flex items-center gap-3">
          <img width="44" height="44" src="/channels/whatsapp.svg" alt="" />
          <div>
            <strong>WhatsApp · AstraCalls</strong>
            <p className="text-sm text-muted-foreground">
              {pending
                ? t("Проверяем подключение…", "Checking connection…")
                : line?.phone ||
                  t("Основной номер не выбран", "No primary number selected")}
            </p>
          </div>
        </div>
        <p className="text-sm">
          {t(
            "Загрузите историю для существующих чатов CRM. Для одного клиента нажмите «Импортировать историю этого чата» в шапке диалога. Повторный импорт пропустит дубли.",
            "Import history for existing CRM chats. For a single customer, use the import button in the chat header. Duplicate messages are skipped.",
          )}
        </p>
        <p className="text-sm text-muted-foreground">
          {t(
            "Группы и файлы вложений не переносятся. Новые сделки не создаются.",
            "Groups and attachment files are excluded. No deals are created.",
          )}
        </p>
        {job?.channelId === line?.channelId && job?.phase === "done" && (
          <p className="text-sm">
            {t(
              "Последний импорт · добавлено сообщений",
              "Last import · messages added",
            )}{" "}
            {job.added}
          </p>
        )}
        {job?.phase === "failed" && (
          <p role="alert">
            {t(
              "Предыдущий импорт прерван. Можно повторить.",
              "Previous import interrupted. You can try again.",
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t(
              "Не удалось связаться с сервером. Проверьте подключение.",
              "Server unavailable. Check your connection.",
            )}
          </p>
        )}
        {!pending && !line?.ready ? (
          <Button asChild variant="outline">
            <Link href="/settings?tab=whatsapp-calls">
              {t(
                "Настроить основной номер WhatsApp",
                "Set up primary WhatsApp number",
              )}
            </Link>
          </Button>
        ) : (
          <Button
            className="md:justify-self-start"
            disabled={pending || starting || open || reconnecting}
            onClick={() => void start()}
          >
            <Download />
            {starting
              ? t("Запускаем…", "Starting…")
              : t("Начать импорт", "Start import")}
          </Button>
        )}
        {open && job && (
          <Progress
            key={job.id}
            job={job}
            close={close}
            reconnecting={reconnecting}
          />
        )}
      </CardContent>
    </Card>
  );
}
