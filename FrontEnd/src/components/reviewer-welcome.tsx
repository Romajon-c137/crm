"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { useMe } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const reviewerId = "e47091c2-c618-4983-88da-3f451477018b";

export function ReviewerWelcome() {
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (me?.id !== reviewerId) return;
    try {
      setOpen(!sessionStorage.getItem("deer:review-welcome"));
    } catch {
      setOpen(true);
    }
  }, [me?.id]);

  if (me?.id !== reviewerId) return null;

  function dismiss() {
    setOpen(false);
    try {
      sessionStorage.setItem("deer:review-welcome", "dismissed");
    } catch {
      // The dialog still closes when browser storage is disabled.
    }
  }

  return (
    <Dialog open={open} onOpenChange={dismiss}>
      <DialogContent className="text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-secondary text-primary">
          <Sparkles aria-hidden="true" className="size-6" />
        </div>
        <DialogTitle>Welcome to Deer CRM!</DialogTitle>
        <DialogDescription>
          Hello, Meta reviewer! Thank you for taking the time to explore Deer CRM.
          We’ve connected WhatsApp in this workspace so you can try replies and
          message templates right away. We hope you enjoy your visit!
        </DialogDescription>
        <DialogClose asChild>
          <Button>Explore Deer CRM <ArrowRight aria-hidden="true" /></Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
