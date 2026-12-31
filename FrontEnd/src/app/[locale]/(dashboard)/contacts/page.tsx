"use client";
import { MobileFilterControls } from "@/components/mobile-filter-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { useLocale, useTranslations } from "next-intl";
import { useDebounceValue } from "usehooks-ts";
import { ChevronDown, Plus, Search, FileSpreadsheet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAbility } from "@/hooks/useAbility";
import { useGetContacts } from "@/hooks/useContacts";
import { useContactFolders, useFolderAction } from "@/hooks/useContactFolders";
import { useApiError } from "@/hooks/useApiError";
import { ContactFolders } from "./_components/ContactFolders";
import { flattenContactFolders } from "./_components/folder-tree";
import { CreateDealSheet } from "../pipeline/_components/CreateDealSheet";
import ContactTable from "@/app/[locale]/(dashboard)/contacts/_components/ContactTable";
import { Contact, ContactTagConst } from "@/lib/validations/contacts.scheme";
import { KZ_CITIES } from "@/lib/kz-cities";
import ContactDialog from "@/app/[locale]/(dashboard)/contacts/_components/ContactDialog";
import { DesktopOnly } from "@/components/desktop-only";
import ImportExcelDialog from "@/app/[locale]/(dashboard)/contacts/_components/ImportExcelDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const ContactsPage = () => {
  const t = useTranslations("contacts");
  const locale = useLocale();
  const ru = locale === "ru";
  const { can } = useAbility();
  const [search, setSearch] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | undefined>(undefined);
  const [selectedCity, setSelectedCity] = useState<string | undefined>(undefined);
  const router = useRouter();
  const [debouncedSearch] = useDebounceValue(search, 300);
  const [dialog, setDialog] = useState<{
    isOpen: boolean;
    contact?: Contact;
  }>({ isOpen: false });
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [folderId, setFolderId] = useState<string>();
  const [selection, setSelection] = useState<string[]>([]);
  const [destination, setDestination] = useState("");
  const [dealContact, setDealContact] = useState<Pick<Contact, "id" | "name">>();
  const folders = useContactFolders();
  const move = useFolderAction();
  const getError = useApiError();
  const summary = Array.isArray(folders.data?.folders) ? folders.data : undefined;
  const canManage = can("create", "Contact") || can("import", "Contact");
  const canMove = can("update", "Contact") && !!summary;
  const activeFolder = folderId === "none" || summary?.folders.some((folder) => folder.id === folderId)
    ? folderId
    : undefined;
  const folderOptions = flattenContactFolders(summary?.folders ?? [], locale);

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } =
    useGetContacts({
      folderId: activeFolder,
      limit: 10,
      search: debouncedSearch,
      tag: selectedTag,
      city: selectedCity,
    });

  const contacts = data?.pages.flatMap((page) => page.data) ?? [];
  const editableIds = new Set(
    canMove ? contacts.filter((contact) => can("update", "Contact", contact)).map((contact) => contact.id) : [],
  );
  const selected = selection.filter((id) => editableIds.has(id));

  function changeFolder(id?: string) {
    setFolderId(id);
    setSelection([]);
    setDestination("");
    move.reset();
  }

  function moveTo(contactIds: string[], folder: string | null) {
    const ids = contactIds.filter((id) => editableIds.has(id));
    if (move.isPending || !ids.length || (activeFolder === "none" && folder === null)) return;
    move.mutate({ action: "move", ids, folderId: folder }, {
      onSuccess: () => {
        setSelection([]);
        setDestination("");
      },
    });
  }

  const handleDirect = (id: string) => {
    router.push(`/contacts/${id}`);
  };
  return (
    <>
      <div className="h-screen flex">
        <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
          {/* ── Top bar ──────────────────────────────────────────────────────── */}
          <header className="h-14 shrink-0 border-b bg-background flex items-center justify-between px-6 gap-3 max-md:h-auto max-md:min-h-14 max-md:flex-wrap max-md:px-3 max-md:py-2">
            <h1
              className="hidden text-foreground tracking-tight md:block"
              style={{ fontSize: 15, fontWeight: 600, lineHeight: 1 }}
            >
              {t("title")}
            </h1>

            <div className="flex items-center gap-2 max-md:w-full max-md:flex-wrap">
              <div className="relative min-w-0 max-md:flex-1 max-md:basis-24">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  placeholder={t("searchPlaceholder")}
                  className="h-8 pl-8 w-44 max-md:h-11 max-md:w-full text-xs max-md:text-base bg-background border-border"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setSelection([]); }}
                />
              </div>

              <MobileFilterControls active={Boolean(selectedTag || selectedCity)}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1 border-border text-muted-foreground hover:text-foreground text-xs cursor-pointer"
                  >
                    {selectedTag ? t("tagPrefix", { tag: selectedTag }) : t("allTags")}
                    <ChevronDown size={12} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    className="cursor-pointer text-xs"
                    onClick={() => setSelectedTag(undefined)}
                  >
                    {t("allTags")}
                  </DropdownMenuItem>
                  {Object.values(ContactTagConst).map((tag) => (
                    <DropdownMenuItem
                      key={tag}
                      className="cursor-pointer text-xs"
                      onClick={() => setSelectedTag(tag)}
                    >
                      {tag}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1 border-border text-muted-foreground hover:text-foreground text-xs cursor-pointer"
                  >
                    {selectedCity ? t("cityPrefix", { city: selectedCity }) : t("allCities")}
                    <ChevronDown size={12} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-[300px] overflow-y-auto">
                  <DropdownMenuItem
                    className="cursor-pointer text-xs"
                    onClick={() => setSelectedCity(undefined)}
                  >
                    {t("allCities")}
                  </DropdownMenuItem>
                  {KZ_CITIES.map((city) => (
                    <DropdownMenuItem
                      key={city}
                      className="cursor-pointer text-xs"
                      onClick={() => setSelectedCity(city)}
                    >
                      {city}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              </MobileFilterControls>

              {can("import", "Contact") && <DesktopOnly feature="contacts-import">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 border-border text-muted-foreground hover:text-foreground text-xs cursor-pointer"
                  onClick={() => setIsImportOpen(true)}
                >
                  <FileSpreadsheet size={13} className="text-green-600" />
                  {t("importExcel")}
                </Button>
              </DesktopOnly>}

              {can("create", "Contact") && <Button
                size="sm"
                className="h-8 gap-1.5 text-xs cursor-pointer max-md:size-11 max-md:px-0"
                aria-label={t("addContact")}
                onClick={() => setDialog({ isOpen: true })}
              >
                <Plus size={13} />
                <span className="max-md:sr-only">{t("addContact")}</span>
              </Button>}
            </div>
          </header>
          {/* ── Main content ─────────────────────────────────────────────────── */}
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            <ContactFolders
              summary={summary}
              selected={activeFolder}
              onSelect={changeFolder}
              canManage={canManage}
              canMove={canMove}
              pending={move.isPending}
              onDrop={(id, folder) => moveTo(selected.includes(id) ? selected : [id], folder)}
              unavailable={folders.isError}
              onRetry={() => { void folders.refetch(); }}
            />
            <main className="min-w-0 flex-1 overflow-y-auto bg-[#F8F8F7] p-5 dark:bg-background max-md:p-2">
              {(selected.length > 0 || move.isError) && (
                <div className="mb-3 space-y-2 rounded-lg border bg-background p-3">
                  {selected.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mr-auto text-sm text-muted-foreground">
                        {ru ? `Выбрано ${selected.length}` : `Selected ${selected.length}`}
                      </span>
                      <select
                        className="h-9 min-w-0 max-w-full rounded-md border bg-background px-2 text-base sm:max-w-56 sm:text-sm"
                        aria-label={ru ? "Папка назначения" : "Destination folder"}
                        value={destination}
                        onChange={(event) => setDestination(event.target.value)}
                      >
                        <option value="">{ru ? "Выберите папку" : "Choose folder"}</option>
                        {activeFolder !== "none" && <option value="none">{ru ? "Без папки" : "Unfiled"}</option>}
                        {folderOptions.map((folder) => (
                          <option key={folder.id} value={folder.id}>{folder.path}</option>
                        ))}
                      </select>
                      <Button size="sm" disabled={!destination || move.isPending} onClick={() => moveTo(selected, destination === "none" ? null : destination)}>
                        {ru ? "Переместить" : "Move"}
                      </Button>
                      <Button size="sm" variant="ghost" disabled={move.isPending} onClick={() => setSelection([])}>
                        {ru ? "Снять выбор" : "Clear"}
                      </Button>
                    </div>
                  )}
                  {move.isError && <p role="alert" className="text-sm text-destructive">{getError(move.error)}</p>}
                </div>
              )}
              <div className="min-h-full bg-background rounded-xl border border-border/70 overflow-hidden shadow-none">
                <ContactTable
                  contacts={contacts}
                  selection={selected}
                  editableIds={editableIds}
                  onSelectionChange={setSelection}
                  onAddDeal={can("create", "Deal") ? setDealContact : undefined}
                  onDirect={handleDirect}
                  isPending={isLoading}
                  onEdit={(contact) => setDialog({ isOpen: true, contact })}
                  onAdd={can("create", "Contact") ? () => setDialog({ isOpen: true }) : undefined}
                  hasNextPage={hasNextPage}
                  isFetchingNextPage={isFetchingNextPage}
                  fetchNextPage={fetchNextPage}
                />
              </div>
            </main>
          </div>
        </div>
      </div>
      {dealContact && (
        <CreateDealSheet open defaultContact={dealContact} onOpenChange={(open) => { if (!open) setDealContact(undefined); }} />
      )}
      <ContactDialog
        {...dialog}
        onOpenChange={(open) => setDialog((s) => ({ ...s, isOpen: open }))}
      />
      <DesktopOnly feature="contacts-import">
        <ImportExcelDialog
          isOpen={isImportOpen}
          onOpenChange={setIsImportOpen}
        />
      </DesktopOnly>
    </>
  );
};

export default ContactsPage;
