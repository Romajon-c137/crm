import type { PhoneLine } from "@/hooks/usePhoneLines";
import type { Connection } from "./WazzupSettings";

export function wazzupStatus(connection: Connection["connection"] | undefined) {
  if (connection === null) return "empty";
  if (connection?.channelState === "inactive") return "offline";
  if (connection?.channelState !== "active") return "unknown";
  switch (connection.webhook) {
    case "active": return "connected";
    case "inactive":
    case "unreachable":
    case "conflict": return connection.webhook;
    default: return "intakeUnknown";
  }
}

export function phoneStatus(lines: Pick<PhoneLine, "online">[]) {
  if (!lines.length) return "empty";
  if (lines.every(line => line.online)) return "verified";
  return lines.some(line => line.online) ? "attention" : "unverified";
}
