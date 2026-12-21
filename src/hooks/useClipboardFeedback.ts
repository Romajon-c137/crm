"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

export function useClipboardFeedback(duration = 2000) {
  const t = useTranslations("common");
  const [copied, setCopied] = useState(false);
  const attempt = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => {
    attempt.current++;
    window.clearTimeout(timer.current);
  }, []);

  function resetCopy() {
    attempt.current++;
    window.clearTimeout(timer.current);
    setCopied(false);
  }

  async function copy(value: string) {
    resetCopy();
    const current = attempt.current;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      if (current === attempt.current) toast.error(t("copyFailed"));
      return false;
    }
    if (current !== attempt.current) return false;
    setCopied(true);
    timer.current = window.setTimeout(() => setCopied(false), duration);
    return true;
  }

  return { copied, copy, resetCopy };
}
