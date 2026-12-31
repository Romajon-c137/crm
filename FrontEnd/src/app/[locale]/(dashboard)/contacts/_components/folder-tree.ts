import type { ContactFolder } from "@/hooks/useContactFolders";

export function flattenContactFolders(folders: ContactFolder[], locale: string) {
  const children = new Map<string | null, ContactFolder[]>();
  for (const folder of folders) {
    const siblings = children.get(folder.parentId) ?? [];
    siblings.push(folder);
    children.set(folder.parentId, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) => a.name.localeCompare(b.name, locale) || a.id.localeCompare(b.id));
  }

  const rows: (ContactFolder & { depth: number; path: string })[] = [];
  function visit(parentId: string | null, depth: number, path: string) {
    for (const folder of children.get(parentId) ?? []) {
      const folderPath = path ? path + " / " + folder.name : folder.name;
      rows.push({ ...folder, depth, path: folderPath });
      visit(folder.id, depth + 1, folderPath);
    }
  }
  visit(null, 0, "");
  return rows;
}

export const contactDragType = "application/x-deer-contact";
