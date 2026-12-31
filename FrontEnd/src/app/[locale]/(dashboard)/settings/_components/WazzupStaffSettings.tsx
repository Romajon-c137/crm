"use client";

import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { axiosInstance } from "@/lib/api";

const roles = ["seller", "manager", "auditor"] as const;
type Role = typeof roles[number];
type Employee = {
  id: string;
  name: string;
  registered: boolean | null;
  role: Role | null;
  receivesNewClients: boolean;
};

export function WazzupStaffSettings({ tenantId, channelId, tokenConfigured }: {
  tenantId: string;
  channelId: string;
  tokenConfigured: boolean;
}) {
  const t = useTranslations("settings.wazzup");
  const center = useTranslations("channelCenter");
  const [search, setSearch] = useState("");
  const staff = useQuery({
    queryKey: ["wazzup-staff", tenantId, channelId, tokenConfigured],
    queryFn: async ({ signal }) => (await axiosInstance.get<{ staff: Employee[]; rolesAvailable: boolean }>(
      "wazzup/settings/staff", { signal },
    )).data,
    gcTime: 0,
  });

  const people = staff.data?.staff ?? [];
  const visible = people.length > 8
    ? people.filter(person => person.name.toLowerCase().includes(search.trim().toLowerCase()))
    : people;

  return (
    <div className="border-t px-4 sm:px-5">
      {staff.data && (
        <p className="pt-4 text-sm text-muted-foreground">
          {t(staff.data.rolesAvailable ? "staffHint" : "registerHint")}
        </p>
      )}
      {staff.isPending && <p role="status">{t("working")}</p>}
      {staff.isError && <Button variant="outline" className="my-3 h-auto max-w-full whitespace-normal py-2" onClick={() => void staff.refetch()}>{t("retryStaff")}</Button>}
      {people.length > 8 && <Input className="my-3 max-w-sm" type="search" placeholder={center("search")}
        aria-label={center("search")} value={search} onChange={event => setSearch(event.target.value)} />}
      {people.length > 0 && !visible.length && <p role="status" className="py-3">{center("noResults")}</p>}
      {staff.data && visible.length ? (
        <ul className="divide-y">
          {visible.map((employee) => (
            <EmployeeRow key={JSON.stringify(employee)} employee={employee}
              rolesAvailable={staff.data.rolesAvailable} refresh={staff.refetch} />
          ))}
        </ul>
      ) : null}
      {staff.data?.staff.length === 0 && <p className="py-4 text-sm">{t("noStaff")}</p>}
      <div className="flex flex-wrap items-start justify-between gap-2 border-t py-3">
        <details className="min-w-0 flex-[1_1_14rem] text-sm">
          <summary className="cursor-pointer py-2 font-medium">{t("roleGuide")}</summary>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {roles.map((role) => <li key={role}><strong>{t(`roles.${role}`)}</strong> · {t(`roleHints.${role}`)}</li>)}
          </ul>
        </details>
        <Button size="sm" variant="link" className="px-0" asChild>
          <a href="https://app.wazzup24.com/" target="_blank" rel="noreferrer">
            {t("account")} <ExternalLink aria-hidden="true" />
          </a>
        </Button>
      </div>
    </div>
  );
}

function EmployeeRow({ employee, rolesAvailable, refresh }: {
  employee: Employee;
  rolesAvailable: boolean;
  refresh: () => Promise<unknown>;
}) {
  const t = useTranslations("settings.wazzup");
  const [role, setRole] = useState<Role | "">(employee.role ?? "");
  const [receives, setReceives] = useState(employee.receivesNewClients);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const center = useTranslations("channelCenter");

  async function save() {
    setBusy(true);
    try {
      if (rolesAvailable && role) {
        await axiosInstance.patch("wazzup/settings/staff", { userId: employee.id, role, receivesNewClients: receives });
      } else {
        await axiosInstance.post("wazzup/settings/staff", { userId: employee.id });
      }
      await refresh();
      setEditing(false);
      toast.success(t("staffSaved"));
    } catch {
      toast.error(t("staffError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <Avatar><AvatarFallback /></Avatar>
      <div className="min-w-0 flex-[1_1_9rem]">
        <div className="break-words text-sm font-medium">{employee.name}</div>
        <div className="text-xs text-muted-foreground">
          {t(employee.registered === null ? "registrationUnknown" : employee.registered ? "registered" : "notRegistered")}
          {rolesAvailable && <> · {employee.role ? t(`roles.${employee.role}`) : t("noRole")}
            {employee.receivesNewClients && <> · {t("receiveNew")}</>}</>}
        </div>
      </div>
      {rolesAvailable && !editing && <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
        {employee.role ? center("edit") : t("chooseRole")}
      </Button>}
      {rolesAvailable && editing && (
        <div className="flex w-full flex-wrap items-center gap-3">
          <Select value={role} disabled={busy} onValueChange={value => {
            const next = roles.find(item => item === value) ?? "";
            setRole(next);
            if (!next || next === "auditor") setReceives(false);
          }}>
            <SelectTrigger aria-label={t("employeeRole", { name: employee.name })}>
              <SelectValue placeholder={t("chooseRole")} />
            </SelectTrigger>
            <SelectContent>
              {roles.map(item => <SelectItem key={item} value={item}>{t(`roles.${item}`)}</SelectItem>)}
            </SelectContent>
          </Select>
          <label className="inline-flex items-center gap-2 text-sm">
            <Checkbox checked={receives} disabled={busy || !role || role === "auditor"}
              onCheckedChange={value => setReceives(value === true)} />
            {t("receiveNew")}
          </label>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => {
            setRole(employee.role ?? "");
            setReceives(employee.receivesNewClients);
            setEditing(false);
          }}>{t("cancel")}</Button>
        </div>
      )}
      {(rolesAvailable ? editing : employee.registered !== true) && (
      <Button size="sm" variant="outline" disabled={busy || (rolesAvailable
        ? !role || (role === employee.role && receives === employee.receivesNewClients)
        : employee.registered === true)} onClick={() => void save()}>
        {t(rolesAvailable ? "saveRole" : "registerEmployee")}
      </Button>
      )}
    </li>
  );
}
