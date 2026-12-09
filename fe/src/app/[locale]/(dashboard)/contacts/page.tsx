"use client";
import { MobileFilterControls } from "@/components/mobile-filter-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { useTranslations } from "next-intl";
import { useDebounceValue } from "usehooks-ts";
import { ChevronDown, Plus, Search, FileSpreadsheet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAbility } from "@/hooks/useAbility";
import { useGetContacts } from "@/hooks/useContacts";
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

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } =
    useGetContacts({
      limit: 10,
      search: debouncedSearch,
      tag: selectedTag,
      city: selectedCity,
    });

  const contacts = data?.pages.flatMap((page) => page.data) ?? [];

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
                  onChange={(e) => setSearch(e.target.value)}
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
          <main className="flex-1 overflow-y-auto bg-[#F8F8F7] dark:bg-background p-5 max-md:p-2">
            <div className="min-h-full bg-background rounded-xl border border-border/70 overflow-hidden shadow-none">
              <ContactTable
                contacts={contacts}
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
