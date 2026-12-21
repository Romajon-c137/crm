"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { axiosInstance } from "@/lib/api";
import { Button } from "@/components/ui/button";

type Contact = {
  id: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  position: string;
  city: string;
};
async function page(mode: string, after?: string) {
  return (
    await axiosInstance.get<{ rows: Contact[]; after: string | null }>(
      "workspace-settings/contacts",
      { params: { mode, after } },
    )
  ).data;
}
export function ContactTools({ tenant }: { tenant: string }) {
  const t = useTranslations("workspaceOptions"),
    client = useQueryClient();
  const [mode, setMode] = useState("duplicates"),
    [after, move] = useState<string>();
  const query = useQuery({
    queryKey: ["contact-tools", tenant, mode, after],
    queryFn: () => page(mode, after),
  });
  const restore = useMutation({
    mutationFn: (id: string) =>
      axiosInstance.patch("contacts/" + id + "/restore"),
    onSuccess: () => {
      move(undefined);
      for (const key of ["contact-tools", "contacts"])
        client.invalidateQueries({ queryKey: [key] });
      toast.success(t("saved"));
    },
    onError: () => toast.error(t("error")),
  });
  const download = useMutation({
    mutationFn: async () => {
      const x = await import("xlsx"),
        book = x.utils.book_new(),
        sheet = x.utils.aoa_to_sheet([
          ["name", "phone", "email", "company", "position", "city"],
        ]);
      let cursor: string | undefined;
      do {
        const data = await page("active", cursor);
        x.utils.sheet_add_aoa(
          sheet,
          data.rows.map((c) =>
            [c.name, c.phone, c.email, c.company, c.position, c.city].map((s) =>
              String(s ?? ""),
            ),
          ),
          { origin: -1 },
        );
        cursor = data.after ?? undefined;
      } while (cursor);
      x.utils.book_append_sheet(book, sheet, "Contacts");
      x.writeFile(book, "contacts.xlsx");
    },
    onError: () => toast.error(t("error")),
  });
  return (
    <div className="settings-panel space-y-4">
      <div className="settings-tabs">
        {["duplicates", "trash"].map((m) => (
          <button
            type="button"
            aria-pressed={m === mode}
            key={m}
            onClick={() => {
              setMode(m);
              move(undefined);
            }}
          >
            {t(m)}
          </button>
        ))}
      </div>
      {query.isError
        ? t("error")
        : !query.data
          ? "…"
          : !query.data.rows.length
            ? t("empty")
            : query.data.rows.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center gap-3 border-b py-2 text-sm"
                >
                  {mode === "trash" ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={restore.isPending}
                        onClick={() => restore.mutate(c.id)}
                      >
                        {t("restore")}
                      </Button>
                      {c.name}
                    </>
                  ) : (
                    <Link
                      className="text-primary underline"
                      href={"/contacts/" + c.id}
                    >
                      {c.name || c.id}
                    </Link>
                  )}
                  {c.phone} {c.email} {c.company}
                </div>
              ))}
      {query.data?.after && (
        <Button
          variant="outline"
          onClick={() => move(query.data?.after ?? undefined)}
        >
          {t("more")}
        </Button>
      )}
      <div className="settings-actions">
        {" "}
        <Button disabled={download.isPending} onClick={() => download.mutate()}>
          {t("export")}
        </Button>
      </div>
    </div>
  );
}
