"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useApiError } from "@/hooks/useApiError";
import { campaignsService } from "@/services/campaigns.service";

export function CampaignExclusions() {
  const t = useTranslations("campaigns");
  const getApiError = useApiError();
  const client = useQueryClient();
  const [phone, setPhone] = useState("");
  const options = useQuery({
    queryKey: ["campaigns", "options"],
    queryFn: campaignsService.options,
  });
  const exclusions = useMutation({
    mutationFn: ({ number, remove }: { number: string; remove: boolean }) =>
      campaignsService.exclusion(
        number.trim().replace(/[+\s().-]/g, ""),
        remove,
      ),
    onSuccess: async (_, { remove }) => {
      if (!remove) setPhone("");
      await client.invalidateQueries({ queryKey: ["campaigns"] });
    },
    onError: (error) => toast.error(getApiError(error)),
  });

  return (
    <Card className="max-w-xl shadow-sm">
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("exclusionsHint")}</p>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            exclusions.mutate({ number: phone, remove: false });
          }}
        >
          <Input
            type="tel"
            aria-label={t("phone")}
            placeholder="+996…"
            className="min-w-36 flex-1"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            required
          />
          <Button
            type="submit"
            disabled={exclusions.isPending || !phone.trim()}
          >
            {t("exclude")}
          </Button>
        </form>
        {options.isError && (
          <p role="alert" className="text-sm text-destructive">
            {getApiError(options.error)}
          </p>
        )}
        {options.data?.exclusions.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("noExclusions")}</p>
        )}
        {options.data && options.data.exclusions.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {options.data.exclusions.map((number) => (
              <li
                key={number}
                className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm"
              >
                <span>+{number}</span>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("removeExclusion", { phone: number })}
                  disabled={exclusions.isPending}
                  onClick={() => exclusions.mutate({ number, remove: true })}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
