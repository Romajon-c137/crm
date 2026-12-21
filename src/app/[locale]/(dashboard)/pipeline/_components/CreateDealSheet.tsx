"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ChevronDown, Plus } from "lucide-react";
import { useDebounceValue } from "usehooks-ts";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateContact, useGetContacts } from "@/hooks/useContacts";
import { useCreateDeal } from "@/hooks/useDeals";
import { usePipelineStages } from "@/hooks/usePipelineStages";
import { useGetUsers } from "@/hooks/useUsers";
import { useAbility } from "@/hooks/useAbility";
import type { Contact } from "@/lib/validations/contacts.scheme";
import { cn } from "@/lib/utils";

interface CreateDealSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultStageId?: string;
  pipelineId?: string;
  defaultContact?: Pick<Contact,"id"|"name">;
  defaultPhone?: string;
}

const defaultValues = { title: "", ownerId: "", contactId: "" };

export function CreateDealSheet({
  open,
  onOpenChange,
  defaultStageId,
  pipelineId,
  defaultContact,
  defaultPhone,
}: CreateDealSheetProps) {
  const t = useTranslations("pipeline.form");
  const tv = useTranslations("pipeline.form.validation");
  const common = useTranslations("common");
  const contactText = useTranslations("contacts.form");
  const { can } = useAbility();
  const contactNameId = useId();
  const phoneId = useId();
  const createDeal = useCreateDeal();
  const createContact = useCreateContact();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [addingContact, setAddingContact] = useState(!!defaultPhone);
  const [search, setSearch] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState(defaultPhone ?? "");
  const [chosenContact, setChosenContact] = useState<Contact>();
  const [debouncedSearch] = useDebounceValue(search, 250);
  const contacts = useGetContacts({ limit: 100, search: debouncedSearch });
  const users = useGetUsers();
  const { stages } = usePipelineStages(pipelineId);
  const stageId = defaultStageId ?? stages.find((stage) => stage.kind === "OPEN" && !stage.hiddenWhenWorking)?.id;
  const pending = createDeal.isPending || createContact.isPending;

  const form = useForm({
    resolver: zodResolver(z.object({
      title: z.string().trim().min(1, tv("nameRequired")).max(200, tv("nameMax")),
      ownerId: z.string().min(1, tv("ownerRequired")),
      contactId: z.string().min(1, tv("contactRequired")),
    })),
    defaultValues,
  });
  const { reset } = form;
  const defaultContactId = defaultContact?.id;
  useEffect(() => {
    reset({ ...defaultValues, contactId: open ? defaultContactId ?? "" : "" });
  }, [defaultContactId, open, reset]);

  function closePicker() {
    setPickerOpen(false);
    setAddingContact(!!defaultPhone);
    setSearch("");
    setContactName("");
    setPhone(defaultPhone ?? "");
  }

  function changeOpen(next: boolean) {
    if (!next) {
      closePicker();
      setChosenContact(undefined);
    }
    onOpenChange(next);
  }

  function selectContact(contact: Contact) {
    setChosenContact(contact);
    form.setValue("contactId", contact.id, { shouldDirty: true, shouldValidate: true });
    closePicker();
  }

  function saveContact() {
    if (contactName.trim().length < 2 || pending) return;
    createContact.mutate({ name: contactName.trim(), phone: phone.trim() || undefined }, { onSuccess: selectContact });
  }

  function submit(values: typeof defaultValues) {
    if ((pipelineId && !stageId) || pending || pickerOpen) return;
    createDeal.mutate(
      { ...values, value: 0, closeDate: new Date(), stageId },
      { onSuccess: () => changeOpen(false) },
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!pending) changeOpen(next); }}>
      <DialogContent className="gap-3 sm:max-w-[400px]" aria-describedby={undefined}>
        <DialogHeader className="pr-8">
          <DialogTitle>{t("createTitle")}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form className="grid gap-3" onSubmit={form.handleSubmit(submit)}>
            <FormField control={form.control} name="title" render={({ field }) => (
              <FormItem className="gap-1">
                <FormLabel>{t("nameLabel")}</FormLabel>
                <FormControl><Input {...field} maxLength={200} disabled={pending} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="ownerId" render={({ field }) => (
              <FormItem className="gap-1">
                <FormLabel>{t("ownerLabel")}</FormLabel>
                <Select value={field.value} onValueChange={field.onChange} disabled={pending || users.isLoading}>
                  <FormControl>
                    <SelectTrigger className="w-full bg-white font-normal data-[size=default]:h-10">
                      <SelectValue placeholder={users.isLoading ? common("loading") : t("selectRep")} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {users.data?.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="contactId" render={({ field }) => {
              const selected = chosenContact?.id === field.value ? chosenContact
                : defaultContact?.id === field.value ? defaultContact : undefined;
              return (
                <FormItem className="gap-1">
                  <FormLabel>{t("contactLabel")}</FormLabel>
                  <Popover open={pickerOpen} onOpenChange={(next) => {
                    if (next) setPickerOpen(true);
                    else if (!createContact.isPending) closePicker();
                  }}>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <Button type="button" variant="outline" disabled={pending}
                          className="h-10 w-full justify-between bg-white text-left font-normal dark:bg-input/30">
                          <span className={cn("min-w-0 truncate", !selected && "text-muted-foreground")}>
                            {selected?.name ?? t("selectContact")}
                          </span>
                          <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
                        </Button>
                      </FormControl>
                    </PopoverTrigger>
                    <PopoverContent matchTriggerWidth align="start" className="space-y-2 p-2">
                      {addingContact ? (
                        <div className="grid gap-2" onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            saveContact();
                          }
                        }}>
                          <Label htmlFor={contactNameId}>{contactText("nameLabel")}</Label>
                          <Input id={contactNameId} autoFocus value={contactName} maxLength={100}
                            onChange={(event) => setContactName(event.target.value)} disabled={pending} />
                          <Label htmlFor={phoneId}>{contactText("phoneLabel")}</Label>
                          <Input id={phoneId} type="tel" value={phone}
                            onChange={(event) => setPhone(event.target.value)} disabled={pending} />
                          <div className="flex justify-end gap-1">
                            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setAddingContact(false)}>
                              {common("cancel")}
                            </Button>
                            <Button type="button" size="sm" disabled={pending || contactName.trim().length < 2} onClick={saveContact}>
                              {t("saveContact")}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <Input value={search} onChange={(event) => setSearch(event.target.value)}
                            placeholder={t("searchContacts")} aria-label={t("searchContacts")}
                            onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
                          <div className="max-h-44 overflow-y-auto" onWheel={(event) => event.stopPropagation()}>
                            {contacts.isFetching ? (
                              <p role="status" className="px-2 py-1 text-xs text-muted-foreground">{common("loading")}</p>
                            ) : contacts.data?.pages.some((page) => page.data.length > 0) ? (
                              contacts.data.pages.flatMap((page) => page.data).map((contact) => (
                                <button key={contact.id} type="button" onClick={() => selectContact(contact)}
                                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted">
                                  <span className="min-w-0 truncate">{contact.name}</span>
                                  {contact.company && <span className="min-w-0 truncate text-xs text-muted-foreground">{contact.company}</span>}
                                </button>
                              ))
                            ) : (
                              <p className="px-2 py-1 text-xs text-muted-foreground">{t("contactsNotFound")}</p>
                            )}
                          </div>
                          {can("create", "Contact") && (
                            <Button type="button" variant="ghost" size="sm" className="w-full justify-start text-primary"
                              onClick={() => { setContactName(search.trim()); setAddingContact(true); }}>
                              <Plus className="size-3.5" aria-hidden="true" />
                              {t("newContact")}
                            </Button>
                          )}
                        </>
                      )}
                    </PopoverContent>
                  </Popover>
                  <FormMessage />
                </FormItem>
              );
            }} />
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => changeOpen(false)}>
                {common("cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={pending || pickerOpen || (!!pipelineId && !stageId)}>
                {createDeal.isPending ? t("creating") : t("createCta")}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
