"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { FolderOpen } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useContactFolders } from "@/hooks/useContactFolders";
import { axiosInstance } from "@/lib/api";
import { useMe } from "@/hooks/useAuth";
import type { ExtraRecipient } from "@/services/campaigns.service";
import { flattenContactFolders } from "../../contacts/_components/folder-tree";

type Result = {
  extra: ExtraRecipient[];
  excludedPhones: string[];
  invalid: number;
};
type Props = {
  items: ExtraRecipient[];
  excluded: string[];
  apply: (items: ExtraRecipient[], excluded: string[]) => void;
};
export function FolderAudience(props: Props) {
  const [open, setOpen] = useState(false),
    ru = useLocale() === "ru";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
      >
        <FolderOpen />
        {ru ? "По папкам" : "By folder"}
      </Button>
      {open && <Picker {...props} close={() => setOpen(false)} />}
    </Dialog>
  );
}
function Picker({
  items,
  excluded,
  apply,
  close,
}: Props & { close: () => void }) {
  const locale = useLocale(),
    ru = locale === "ru";
  const { data: me } = useMe(),
    folders = useContactFolders();
  const [all, setAll] = useState(false);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const folderIds = Object.keys(choices).filter(
    (k) => choices[k] === "include",
  );
  const excludeFolderIds = Object.keys(choices).filter(
    (k) => choices[k] === "exclude",
  );
  const enabled = all || folderIds.length + excludeFolderIds.length > 0;
  const params = { all, folderIds, excludeFolderIds };
  const selection = useQuery({
    queryKey: ["folder-audience", me?.tenantId, me?.id, params],
    enabled,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) =>
      (
        await axiosInstance.post<Result>(
          "campaigns/contact-selection",
          params,
          { signal },
        )
      ).data,
  });
  const result = selection.data;
  const blocked = new Set([...excluded, ...(result?.excludedPhones ?? [])]);
  const combined = new Map(items.map((person) => [person.phone, person]));
  for (const person of result?.extra ?? [])
    if (!combined.has(person.phone)) combined.set(person.phone, person);
  const recipients = [...combined.values()].filter(
    (r) => !blocked.has(r.phone),
  );
  const options = folders.data?.folders
    ? [
        {
          id: "none",
          path: ru ? "Без папки" : "Unfiled",
          count: folders.data.unfiled,
        },
        ...flattenContactFolders(folders.data.folders, locale),
      ]
    : [];
  const over = combined.size > 10000 || blocked.size > 10000;
  return (
    <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>
          {ru ? "Получатели из папок" : "Recipients from folders"}
        </DialogTitle>
        <DialogDescription>
          {ru
            ? "Выбор включает вложенные папки. Исключение действует по номеру во всей рассылке. После применения список фиксируется."
            : "Includes subfolders. Exclusions apply to matching numbers across this campaign. Applying saves a snapshot."}
        </DialogDescription>
      </DialogHeader>
      <label className="flex items-center gap-3 text-sm font-medium">
        <input
          type="checkbox"
          checked={all}
          onChange={(e) => setAll(e.target.checked)}
        />
        {ru ? "Все контакты" : "All contacts"} · {folders.data?.total ?? 0}
      </label>
      <div className="min-h-0 divide-y overflow-y-auto border-y">
        {folders.isError && (
          <Button variant="outline" onClick={() => folders.refetch()}>
            {ru ? "Повторить" : "Retry"}
          </Button>
        )}
        {options.map((f) => (
          <label
            key={f.id}
            className="flex items-center justify-between gap-3 py-2 text-sm"
          >
            <span className="min-w-0 break-words">
              {f.path}{" "}
              <span className="text-muted-foreground">· {f.count}</span>
            </span>
            <select
              className="rounded-lg border bg-background p-2"
              value={choices[f.id] ?? ""}
              onChange={(e) =>
                setChoices({ ...choices, [f.id]: e.target.value })
              }
            >
              <option value="">—</option>
              <option value="include">{ru ? "Добавить" : "Include"}</option>
              <option value="exclude">{ru ? "Исключить" : "Exclude"}</option>
            </select>
          </label>
        ))}
      </div>
      <div aria-live="polite" className="text-sm">
        {selection.isFetching ? (
          "…"
        ) : selection.isError || over ? (
          <span className="text-destructive">
            {ru
              ? "Не удалось получить список. Проверьте папки и лимит 10 000 номеров."
              : "Check your folders and the 10,000 number limit."}
          </span>
        ) : (
          result && (
            <>
              {ru ? "Контакты и ручные номера" : "Contacts and manual numbers"}{" "}
              · {recipients.length}{" "}
              {result.invalid > 0 && (
                <span className="text-muted-foreground">
                  {" "}
                  · {ru ? "Без подходящего номера" : "Invalid phone"}{" "}
                  {result.invalid}
                </span>
              )}
            </>
          )
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={close}>
          {ru ? "Отмена" : "Cancel"}
        </Button>
        <Button
          type="button"
          disabled={
            !enabled ||
            !result ||
            selection.isError ||
            selection.isFetching ||
            over
          }
          onClick={() => {
            apply([...combined.values()], [...blocked]);
            close();
          }}
        >
          {ru ? "Применить" : "Apply"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
