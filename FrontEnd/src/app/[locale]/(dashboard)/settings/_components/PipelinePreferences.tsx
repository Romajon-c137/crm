"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { LeadRouting } from "./LeadRouting";
import { PipelinesSettings } from "./PipelinesSettings";

export function PipelinePreferences({
  tenantId,
  disabled,
  initialRouting,
}: {
  tenantId: string;
  disabled: string[];
  initialRouting: boolean;
}) {
  const t = useTranslations("settingsHub");
  const [routing, setRouting] = useState(initialRouting);
  const available = !disabled.includes("chat") || !disabled.includes("calls");
  return (
    <>
      {available && (
        <div className="settings-tabs">
          <button
            type="button"
            aria-pressed={!routing}
            onClick={() => setRouting(false)}
          >
            {t("tunnels")}
          </button>
          <button
            type="button"
            aria-pressed={routing}
            onClick={() => setRouting(true)}
          >
            {t("routing")}
          </button>
        </div>
      )}
      {available && routing ? (
        <LeadRouting tenantId={tenantId} disabled={disabled} />
      ) : (
        <PipelinesSettings />
      )}
    </>
  );
}
