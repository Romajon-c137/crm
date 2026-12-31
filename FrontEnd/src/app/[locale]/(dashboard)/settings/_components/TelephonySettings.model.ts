export type Extension = { extension: string; userId: string | null };
export const filters = ["all", "assignedFilter", "availableFilter"] as const;
type Filter = (typeof filters)[number];

export function filterExtensions(
  extensions: Extension[],
  memberNames: ReadonlyMap<string, string>,
  filter: Filter,
  search: string,
) {
  const term = search.trim().toLocaleLowerCase();
  return extensions.filter(({ extension, userId }) => {
    if (filter === "assignedFilter" && userId === null) return false;
    if (filter === "availableFilter" && userId !== null) return false;
    const name = memberNames.get(userId ?? "") ?? "";
    return (
      ("#" + extension).includes(term) ||
      name.toLocaleLowerCase().includes(term)
    );
  });
}
