import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";

export function MessageSkeleton() {
  const t = useTranslations("chat.clients");
  return (
    <div role="status" className="flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-hidden p-3">
      <span className="sr-only">{t("loading")}</span>
      {["w-2/5", "w-3/5", "w-1/3", "w-1/2", "w-2/3", "w-2/5"].map((width, i) => (
        <Skeleton
          key={i}
          aria-hidden="true"
          className={`max-w-sm shrink-0 rounded-2xl motion-reduce:animate-none ${width} ${i === 1 || i === 4 ? "h-16" : "h-10"} ${i % 2 ? "self-end rounded-br-sm bg-[#D4E4FF]" : "rounded-bl-sm bg-[#E0E8F3]"}`}
        />
      ))}
    </div>
  );
}
