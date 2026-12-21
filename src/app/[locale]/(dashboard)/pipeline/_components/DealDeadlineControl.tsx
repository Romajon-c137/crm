"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarDays } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useApiError } from "@/hooks/useApiError";
import { dealKeys } from "@/hooks/useDeals";
import { dealsService } from "@/services/deals.service";
import { cn } from "@/lib/utils";

export function DealDeadlineControl({ id, deadline, editable, overdue, disabled, compact = false }: {
  id: string;
  deadline?: string | null;
  editable: boolean;
  overdue: boolean;
  disabled: boolean;
  compact?: boolean;
}) {
  const t = useTranslations("pipeline.form");
  const common = useTranslations("common");
  const saved = useTranslations("pipeline.toasts");
  const inputId = useId();
  const cache = useQueryClient();
  const getApiError = useApiError();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const mutation = useMutation({
    mutationFn: () => dealsService.updateDeadline(id, value || null),
    onSuccess: () => {
      setOpen(false);
      void cache.invalidateQueries({ queryKey: dealKeys.all });
      toast.success(saved("updateSuccess"));
    },
    onError: (error) => toast.error(getApiError(error, saved("updateError"))),
  });

  const label = deadline ? deadline.split("-").reverse().join(".") : "—";
  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (mutation.isPending) return;
      if (next) setValue(deadline ?? "");
      setOpen(next);
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="xs" disabled={disabled}
          className={cn("max-w-full gap-1 px-1.5 text-xs font-normal text-muted-foreground",
            compact ? "h-5 rounded-md" : "mt-1",
            overdue && "text-red-600 dark:text-red-400")}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}>
          {!compact && <CalendarDays aria-hidden="true" />}
          {compact && !deadline && editable ? `+ ${t("deadline")}` : t("deadline")}
          {deadline ? <time dateTime={deadline} title={label}>{compact ? label.slice(0, 5) : label}</time> : (!compact || !editable) && label}
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} onClick={(event) => event.stopPropagation()}>
        <DialogHeader><DialogTitle>{t("deadline")}</DialogTitle></DialogHeader>
        {editable ? (
          <form className="grid gap-3" onSubmit={(event) => {
            event.preventDefault();
            if (!mutation.isPending && value !== (deadline ?? "")) mutation.mutate();
          }}>
            <Label htmlFor={inputId}>{t("deadline")}</Label>
            <Input id={inputId} type="date" value={value} disabled={mutation.isPending}
              onChange={(event) => setValue(event.target.value)} />
            <Button type="submit" size="sm" className="justify-self-end"
              disabled={mutation.isPending || value === (deadline ?? "")}>
              {common("saveChanges")}
            </Button>
          </form>
        ) : <p className="text-sm text-muted-foreground">{deadline ? <time dateTime={deadline}>{label}</time> : label}</p>}
      </DialogContent>
    </Dialog>
  );
}
