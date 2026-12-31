import { useEffect, useState } from "react";
import { Check, CircleAlert, MessageCircleMore } from "lucide-react";
import type { Job } from "./useImport";
import styles from "./transfer.module.css";

// Keep both milestones visible if the server completes between two polls.
export function useMilestone(job: Job) {
  const [stage, setStage] = useState(job.phase);
  useEffect(() => {
    if (job.phase === "failed" || stage === job.phase) return;
    const next =
      stage === "listing" ? "reading" : stage === "reading" ? "saving" : "done";
    const timer = window.setTimeout(
      () => setStage(next),
      stage === "listing" ? 150 : 1050,
    );
    return () => window.clearTimeout(timer);
  }, [stage, job.phase]);
  return job.phase === "failed" ? "failed" : stage;
}

export function Transfer({ stage }: { stage: Job["phase"] }) {
  const saving = stage === "saving";
  if (stage === "failed")
    return (
      <CircleAlert aria-hidden className="mx-auto size-14 text-destructive" />
    );
  if (stage === "done")
    return (
      <div aria-hidden className={styles.success}>
        <Check strokeWidth={3} className="size-10" />
      </div>
    );
  return (
    <div aria-hidden className={styles.scene} key={stage}>
      <div className={styles.icon}>
        {saving ? (
          <MessageCircleMore className="size-8 text-primary" />
        ) : (
          <img src="/channels/whatsapp.svg" alt="" width="36" height="36" />
        )}
      </div>
      <div className={styles.track} data-saving={saving}>
        {[0, 1, 2].map((i) => (
          <span key={i} style={{ animationDelay: "-" + i * 0.65 + "s" }} />
        ))}
      </div>
      <div className={styles.icon}>
        {saving ? (
          <img src="/logo.svg" alt="" width="36" height="36" />
        ) : (
          <MessageCircleMore className="size-8 text-primary" />
        )}
      </div>
    </div>
  );
}
