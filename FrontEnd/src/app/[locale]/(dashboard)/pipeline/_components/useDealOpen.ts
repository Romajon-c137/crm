import { useQueryClient } from "@tanstack/react-query";
import { dealDetailOptions } from "@/hooks/useDeals";
import { useRef, type MouseEvent } from "react";
import { useRouter } from "@/i18n/navigation";

// Touch browsers can report detail=1 on both taps. Match by deal and position
// so two taps on different rows, or a tap after scrolling, don't open a deal.
export function useDealOpen() {
  const router = useRouter();
  const client = useQueryClient();
  const previous = useRef<{ id: string; x: number; y: number; time: number } | null>(null);

  function onDealClick(event: MouseEvent<HTMLElement>, id: string) {
    const target = event.target as Element;
    const last = previous.current;
    previous.current = null;
    if (!event.currentTarget.contains(target) || event.detail === 0 ||
        event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
        target.closest("button, input, select, textarea, [role=menuitem], a")) return;
    const { clientX: x, clientY: y, timeStamp: time } = event;
    if (last?.id === id && time - last.time <= 400 && Math.hypot(x - last.x, y - last.y) <= 32) {
      void client.prefetchQuery(dealDetailOptions(id));
      router.push(`/pipeline/${id}`);
    } else {
      previous.current = { id, x, y, time };
    }
  }

  return onDealClick;
}
