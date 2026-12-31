"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreatePipeline } from "@/hooks/usePipelines";

export function CreatePipelineDialog({
  onCreated,
  triggerClassName,
}: {
  onCreated?: (id: string) => void;
  triggerClassName?: string;
}) {
  const t = useTranslations("salesPipelines");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const mutation = useCreatePipeline();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || mutation.isPending) return;
    mutation.mutate(name.trim(), {
      onSuccess(pipeline) {
        setName("");
        setOpen(false);
        onCreated?.(pipeline.id);
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className={triggerClassName ?? "gap-1.5"}>
          <Plus className={triggerClassName ? "size-[11px]" : "size-3.5"} />
          {t("create")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("create")}</DialogTitle>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-2">
            <Label htmlFor="pipeline-name">{t("name")}</Label>
            <Input id="pipeline-name" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <Button className="justify-self-end" type="submit" disabled={mutation.isPending || !name.trim()}>
            {t("save")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
