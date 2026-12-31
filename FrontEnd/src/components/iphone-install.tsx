"use client";
import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
export function IPhoneInstall() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (
      !/iPhone/i.test(navigator.userAgent) ||
      !document.cookie.split("; ").includes("installTip=1")
    )
      return;
    document.cookie = "installTip=; Max-Age=0; Path=/";
    setShow(true);
  }, []);
  return (
    <Dialog open={show} onOpenChange={setShow}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto">
        <DialogTitle>CRM на экране «Домой»</DialogTitle>
        <DialogDescription>
          Откройте CRM в Safari. Нажмите «…» рядом с адресом сайта и выберите
          «Поделиться».
        </DialogDescription>
        <p className="text-sm">
          Прокрутите список действий или нажмите «Ещё». Выберите «На экран
          Домой» и нажмите «Добавить».
        </p>
        <Button onClick={() => setShow(false)}>Понятно</Button>
        <Button variant="ghost" onClick={() => setShow(false)}>
          Пропустить
        </Button>
      </DialogContent>
    </Dialog>
  );
}
