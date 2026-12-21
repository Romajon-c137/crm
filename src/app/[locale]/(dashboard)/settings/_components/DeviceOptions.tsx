"use client";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectItem,
  SelectContent,
} from "@/components/ui/select";
import { useEffect, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { tasksService } from "@/services/tasks.service";
import { useMe } from "@/hooks/useAuth";
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}
function useDevice() {
  const { data: me } = useMe(),
    key = "deer.device." + me?.tenantId + "." + me?.id;
  const read = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key),
    () => null,
  );
  const [theme, minutes] = (read ?? "light:0").split(":");
  function save(a: string, b: string) {
    localStorage.setItem(key, a + ":" + b);
    window.dispatchEvent(new Event("storage"));
  }
  return { key, theme, minutes, save, me };
}
export function DeviceOptions({ reminders = false }: { reminders?: boolean }) {
  const { theme, minutes, save } = useDevice(),
    t = useTranslations("workspaceOptions");
  const label = t(reminders ? "remind" : "theme");
  return (
    <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <span>{label}</span>
      <Select
        value={reminders ? minutes : theme}
        onValueChange={(x) => (reminders ? save(theme, x) : save(x, minutes))}
      >
        <SelectTrigger
          aria-label={label}
          size="sm"
          className="w-full sm:w-48 border-border bg-background text-sm"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {reminders
            ? [0, 5, 15, 30, 60].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n ? n + " " + t("minutes") : t("off")}
                </SelectItem>
              ))
            : ["light", "dark"].map((x) => (
                <SelectItem value={x} key={x}>
                  {t(x)}
                </SelectItem>
              ))}
        </SelectContent>
      </Select>
    </div>
  );
}
export function DeviceEffects() {
  const { key, theme, minutes, me } = useDevice();
  useEffect(() => {
    document.documentElement.dataset.crmTheme = theme;
    return () => {
      delete document.documentElement.dataset.crmTheme;
    };
  }, [theme]);
  const { data, dataUpdatedAt } = useQuery({
    queryKey: ["deadline", key, minutes],
    enabled: !!me && Number(minutes) > 0,
    refetchInterval: 60000,
    queryFn: async () => {
      const now = Date.now(),
        result = [];
      for (let page = 1; ; page++) {
        const tasks = await tasksService.getMine({
          page,
          limit: 100,
          sort: "dueDate_asc",
        });
        for (const task of tasks.data) {
          if (!task.dueDate) return result;
          const delta = task.dueDate.getTime() - now;
          if (delta > Number(minutes) * 60000) return result;
          if (delta >= -60000 && !task.done) result.push(task);
        }
        if (!tasks.data.length || page * 100 >= tasks.total) return result;
      }
    },
  });
  useEffect(() => {
    for (const task of data ?? []) {
      const id = key + "." + task.id + "." + task.dueDate?.getTime();
      if (!sessionStorage.getItem(id)) {
        sessionStorage.setItem(id, "1");
        toast(task.title, {
          description:
            task.deal.title + " · " + task.dueDate?.toLocaleTimeString(),
          duration: 12000,
        });
      }
    }
  }, [data, dataUpdatedAt, key]);
  return null;
}
