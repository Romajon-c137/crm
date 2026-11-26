export type AuditHistoryEntry = {
  id: string;
  action: string;
  createdAt: string;
  changes: Record<string, { old: unknown; new: unknown }>;
  user: { id: string; name: string; avatarUrl: string | null } | null;
};

export type AuditHistoryPage = {
  entries: AuditHistoryEntry[];
  nextCursor: string | null;
};
