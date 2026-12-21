"use client";

import { useEffect, useState } from "react";
import { toDateOnly } from "@/lib/dateOnly";

export function useDealDeadlineDay() {
  const [today, setToday] = useState(() => toDateOnly(new Date()));

  useEffect(() => {
    const refresh = () => setToday(toDateOnly(new Date()));
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return today;
}
