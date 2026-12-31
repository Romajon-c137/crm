"use client";

import { useState, type DragEvent } from "react";
import { useLocale } from "next-intl";
import { ChevronDown, Folder, FolderOpen, FolderPlus, MoreHorizontal, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useApiError } from "@/hooks/useApiError";
import { useFolderAction, type ContactFolder } from "@/hooks/useContactFolders";
import { contactDragType, flattenContactFolders } from "./folder-tree";

export type FolderSummary = { folders: ContactFolder[]; total: number; unfiled: number };

type Props = {
  summary?: FolderSummary;
  selected?: string;
  onSelect: (id?: string) => void;
  canManage: boolean;
  canMove: boolean;
  pending: boolean;
  onDrop: (contactId: string, folderId: string | null) => void;
  unavailable: boolean;
  onRetry: () => void;
};

type Editor = { type: "create" | "rename" | "delete"; folder?: ContactFolder };

export function ContactFolders({ summary, selected, onSelect, canManage, canMove, pending, onDrop, unavailable, onRetry }: Props) {
  const locale = useLocale();
  const ru = locale === "ru";
  const all = ru ? "Все контакты" : "All contacts";
  const unfiled = ru ? "Без папки" : "Unfiled";
  const title = ru ? "Папки" : "Folders";
  const getError = useApiError();
  const mutation = useFolderAction();
  const [editor, setEditor] = useState<Editor>();
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [target, setTarget] = useState<string>();
  const rows = flattenContactFolders(summary?.folders ?? [], locale);
  const current = rows.find((folder) => folder.id === selected);

  function start(type: Editor["type"], folder?: ContactFolder) {
    mutation.reset();
    setName(type === "rename" ? folder?.name ?? "" : "");
    setParentId(type === "create" ? folder?.id ?? "" : "");
    setEditor({ type, folder });
  }

  function close() {
    if (!mutation.isPending) setEditor(undefined);
  }

  function save() {
    if (!editor || mutation.isPending) return;
    const trimmed = name.trim();
    const options = {
      onSuccess: () => {
        if (editor.type === "delete" && selected === editor.folder?.id) onSelect();
        setEditor(undefined);
      },
    };
    if (editor.type === "create" && trimmed) {
      mutation.mutate({ action: "create", name: trimmed, parentId: parentId || null }, options);
    } else if (editor.type === "rename" && editor.folder && trimmed) {
      mutation.mutate({ action: "rename", id: editor.folder.id, name: trimmed }, options);
    } else if (editor.type === "delete" && editor.folder) {
      mutation.mutate({ action: "delete", id: editor.folder.id }, options);
    }
  }

  function folderButton(label: string, id: string | undefined, count: number | undefined, depth = 0) {
    const active = selected === id;
    const Icon = id === undefined ? Users : active ? FolderOpen : Folder;
    const accepts = (event: DragEvent) =>
      id !== undefined && canMove && !pending && event.dataTransfer.types.includes(contactDragType);
    return (
      <button
        type="button"
        className={cn("flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
          active && "bg-accent text-accent-foreground",
          target !== undefined && target === id && "bg-primary/10 ring-2 ring-inset ring-primary")}
        style={{ paddingInlineStart: 8 + Math.min(depth, 8) * 12 }}
        aria-current={active ? "true" : undefined}
        onClick={() => onSelect(id)}
        onDragOver={(event) => {
          if (!accepts(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setTarget(id);
        }}
        onDragLeave={() => setTarget(undefined)}
        onDrop={(event) => {
          setTarget(undefined);
          if (!accepts(event)) return;
          event.preventDefault();
          const contactId = event.dataTransfer.getData(contactDragType);
          if (contactId) onDrop(contactId, id === "none" ? null : id ?? null);
        }}
      >
        <Icon className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate" title={label}>{label}</span>
        {count !== undefined && <span className="text-xs tabular-nums text-muted-foreground">{count}</span>}
      </button>
    );
  }

  const editorTitle = editor?.type === "delete"
    ? ru ? "Удалить папку?" : "Delete folder?"
    : editor?.type === "rename" ? ru ? "Переименовать папку" : "Rename folder"
      : ru ? "Новая папка" : "New folder";

  return (
    <aside className="flex min-h-0 shrink-0 flex-col border-b bg-background md:w-60 md:border-r md:border-b-0">
      <div className="flex min-h-12 items-center gap-2 px-3">
        <h2 className="hidden min-w-0 flex-1 text-sm font-semibold md:block">{title}</h2>
        <label className="relative flex min-w-0 flex-1 items-center md:hidden">
          <span className="sr-only">{title}</span>
          <select
            aria-label={title}
            value={selected ?? ""}
            onChange={(event) => onSelect(event.target.value || undefined)}
            className="h-9 w-full appearance-none truncate rounded-md border bg-background px-2 pr-8 text-base"
          >
            <option value="">{all}{summary ? ` (${summary.total})` : ""}</option>
            <option value="none">{unfiled}{summary ? ` (${summary.unfiled})` : ""}</option>
            {rows.map((folder) => (
              <option key={folder.id} value={folder.id}>{folder.path} ({folder.count})</option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 size-4 text-muted-foreground" />
        </label>
        {canManage && summary && (
          <Button variant="ghost" size="icon-sm" title={ru ? "Новая папка" : "New folder"} aria-label={ru ? "Новая папка" : "New folder"} onClick={() => start("create", current)}>
            <FolderPlus />
          </Button>
        )}
        {canManage && current && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={ru ? "Действия с папкой" : "Folder actions"}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => start("rename", current)}>{ru ? "Переименовать" : "Rename"}</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => start("delete", current)}>{ru ? "Удалить" : "Delete"}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <nav aria-label={title} className="hidden min-h-0 space-y-0.5 overflow-y-auto px-2 pb-3 md:block">
        {folderButton(all, undefined, summary?.total)}
        {folderButton(unfiled, "none", summary?.unfiled)}
        {rows.map((folder) => <div key={folder.id}>{folderButton(folder.name, folder.id, folder.count, folder.depth)}</div>)}
      </nav>
      {unavailable && (
        <Button variant="ghost" size="sm" className="mx-2 mb-2 justify-start" onClick={onRetry}>
          {ru ? "Повторить загрузку папок" : "Retry loading folders"}
        </Button>
      )}

      <Dialog open={!!editor} onOpenChange={(open) => { if (!open) close(); }}>
        <DialogContent>
          <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
            <DialogHeader>
              <DialogTitle>{editorTitle}</DialogTitle>
              {editor?.type === "delete" && (
                <DialogDescription>
                  {ru
                    ? `Контакты из «${editor.folder?.name}» попадут в «Без папки», а вложенные папки поднимутся на уровень выше.`
                    : `Contacts in “${editor.folder?.name}” will become unfiled, and subfolders will move up one level.`}
                </DialogDescription>
              )}
            </DialogHeader>
            {editor?.type !== "delete" && (
              <label className="grid gap-1.5 text-sm">
                {ru ? "Название" : "Name"}
                <Input autoFocus required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
              </label>
            )}
            {editor?.type === "create" && (
              <label className="grid gap-1.5 text-sm">
                {ru ? "Родительская папка" : "Parent folder"}
                <select className="h-10 min-w-0 rounded-md border bg-background px-2 text-base" value={parentId} onChange={(event) => setParentId(event.target.value)}>
                  <option value="">{ru ? "Верхний уровень" : "Top level"}</option>
                  {rows.map((folder) => <option key={folder.id} value={folder.id}>{folder.path}</option>)}
                </select>
              </label>
            )}
            {mutation.isError && <span role="alert" className="text-sm text-destructive">{getError(mutation.error)}</span>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={mutation.isPending} onClick={close}>{ru ? "Отмена" : "Cancel"}</Button>
              <Button type="submit" variant={editor?.type === "delete" ? "destructive" : "default"} disabled={mutation.isPending || (editor?.type !== "delete" && !name.trim())}>
                {editor?.type === "delete" ? ru ? "Удалить" : "Delete" : ru ? "Сохранить" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
