"use client";

import { useEffect } from "react";
import { create } from "zustand";

export const useRecentDeal = create<{ id: string | null }>(() => ({ id: null }));
let timer: ReturnType<typeof setTimeout> | undefined;

function highlight(id: string) {
  clearTimeout(timer);
  useRecentDeal.setState({ id });
  timer = setTimeout(() => useRecentDeal.setState({ id: null }), 2000);
}

export function useRecentDealVisit(id?: string) {
  useEffect(() => {
    if (!id) return;
    highlight(id);
    return () => highlight(id);
  }, [id]);
}
