"use client";

import { useState } from "react";
import { ChatAvatar } from "@/components/whatsapp-chat/ChatAvatar";
import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Recipient } from "@/services/campaigns.service";

export function Recipients({ rows, selected, onSelect, excluded, toggleExcluded }: {
  rows: Recipient[];
  selected?: string;
  onSelect: (phone: string) => void;
  excluded?: string[];
  toggleExcluded?: (phone: string) => void;
}) {
  const t = useTranslations("campaigns");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const needle = search.trim().toLocaleLowerCase();
  const filtered = rows.filter(row => [row.name, row.phone, row.deal, row.stage]
    .some(value => value?.toLocaleLowerCase().includes(needle)));
  const pageSize = 20;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{t("recipientCount", { count: rows.length })}</h3>
        <div className="relative w-full sm:max-w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" aria-label={t("search")} placeholder={t("search")} value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
        </div>
      </div>
      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader><TableRow>
            {toggleExcluded && <TableHead scope="col">{t("include")}</TableHead>}
            <TableHead>{t("client")}</TableHead>
            <TableHead>{t("deal")}</TableHead>
            <TableHead>{t("status")}</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(row => {
              const omitted = excluded?.includes(row.phone);
              const status = omitted ? "skipped" : row.status;
              return (
                <TableRow key={row.phone} data-state={row.phone === selected ? "selected" : undefined}>
                  {toggleExcluded && <TableCell>
                    <Checkbox aria-label={t("includeClient", { name: row.name || row.phone })}
                      disabled={row.status === "skipped"} checked={!omitted && row.status !== "skipped"}
                      onCheckedChange={() => toggleExcluded(row.phone)} />
                  </TableCell>}
                  <TableCell>
                    <Button variant="link" className="h-auto max-w-56 justify-start truncate px-0 text-left" onClick={() => onSelect(row.phone)}>
                      <ChatAvatar className="size-7" src={row.avatarUrl} />
                      <span className="truncate">{row.name || "—"}</span>
                    </Button>
                    <div className="text-xs text-muted-foreground">{row.phone ? "+" + row.phone : "—"}</div>
                  </TableCell>
                  <TableCell>
                    <p className="max-w-44 truncate" title={row.deal}>{row.deal}</p>
                    <p className="max-w-44 truncate text-xs text-muted-foreground" title={row.stage}>{row.stage}</p>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant={status === "error" ? "destructive" : status === "queued" || status === "skipped" ? "outline" : "secondary"}>
                        {t("statuses." + status)}
                      </Badge>
                      {row.repliedAt && <Badge variant="default">{t("replied")}</Badge>}
                    </div>
                    {row.reason && <p className="max-w-40 whitespace-normal break-words pt-1 text-xs text-muted-foreground">
                      {t.has("reasons." + row.reason) ? t("reasons." + row.reason) : row.reason}
                    </p>}
                  </TableCell>
                </TableRow>
              );
            })}
            {filtered.length === 0 && <TableRow><TableCell colSpan={toggleExcluded ? 4 : 3} className="h-24 text-center text-muted-foreground">{t("noRecipients")}</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
      {filtered.length > pageSize && <div className="flex items-center justify-end gap-2 text-sm">
        <Button size="sm" variant="outline" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 0}>{t("previous")}</Button>
        <span>{currentPage + 1} / {Math.ceil(filtered.length / pageSize)}</span>
        <Button size="sm" variant="outline" onClick={() => setPage(currentPage + 1)} disabled={(currentPage + 1) * pageSize >= filtered.length}>{t("next")}</Button>
      </div>}
    </div>
  );
}
