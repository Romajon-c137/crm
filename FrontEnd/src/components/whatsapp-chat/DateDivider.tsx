"use client";

import { isToday, isYesterday } from "date-fns";
import { useFormatter, useTranslations } from "next-intl";

/** "Today" / "Yesterday" / a date, like the native app's chat day label. */
export function DateDivider({ date }: { date: string }) {
  const t = useTranslations("chat.whatsapp");
  const format = useFormatter();
  const value = new Date(date);
  const label = isToday(value)
    ? t("today")
    : isYesterday(value)
      ? t("yesterday")
      : format.dateTime(value, { day: "2-digit", month: "2-digit", year: "numeric" });

  return (
    <div className="flex justify-center pt-2 pb-3">
      <span className="rounded-full border border-[#DCE7F5] bg-white px-3 py-1 text-[11px] font-medium text-[#58708F]">
        {label}
      </span>
    </div>
  );
}
