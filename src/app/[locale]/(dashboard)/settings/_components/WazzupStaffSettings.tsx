"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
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
  const staff = useQuery({
    queryKey: ["wazzup-staff", tenantId, channelId, tokenConfigured],
    queryFn: async ({ signal }) => (await axiosInstance.get<{ staff: Employee[]; rolesAvailable: boolean }>(
      "wazzup/settings/staff", { signal },
    )).data,
    gcTime: 0,
  });

  return (
    <section className="space-y-4 border-t p-5">
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">{t("staffHint")}</p>
        <ul className="space-y-1 text-sm text-muted-foreground">
          {roles.map((role) => <li key={role}><strong>{t(`roles.${role}`)}</strong> · {t(`roleHints.${role}`)}</li>)}
        </ul>
        <Button variant="outline" asChild>
          <a href="https://app.wazzup24.com/" target="_blank" rel="noreferrer">{t("account")}</a>
        </Button>
      </div>

      {staff.isPending && <p role="status">{t("working")}</p>}
      {staff.isError && <Button variant="outline" onClick={() => void staff.refetch()}>{t("check")}</Button>}
      {staff.data?.staff.length ? (
        <ul className="divide-y border-t">
          {staff.data.staff.map((employee) => (
            <EmployeeRow key={JSON.stringify(employee)} employee={employee}
              rolesAvailable={staff.data.rolesAvailable} refresh={staff.refetch} />
          ))}
        </ul>
      ) : null}
    </section>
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

  async function save() {
    setBusy(true);
    try {
      if (rolesAvailable && role) {
        await axiosInstance.patch("wazzup/settings/staff", { userId: employee.id, role, receivesNewClients: receives });
      } else {
        await axiosInstance.post("wazzup/settings/staff", { userId: employee.id });
      }
      await refresh();
      toast.success(t("staffSaved"));
    } catch {
      toast.error(t("staffError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <div className="min-w-36 flex-1">
        <div className="break-words text-sm font-medium">{employee.name}</div>
        <div className="text-xs text-muted-foreground">{t(employee.registered === null ? "registrationUnknown" : employee.registered ? "registered" : "notRegistered")}</div>
      </div>
      {rolesAvailable && (
        <>
          <select className="h-9 rounded-md border bg-background px-2 text-sm" aria-label={t("employeeRole", { name: employee.name })}
            disabled={busy} value={role} onChange={(event) => {
              const value = roles.find((item) => item === event.target.value) ?? "";
              setRole(value);
              if (!value || value === "auditor") setReceives(false);
            }}>
            <option value="" disabled>{t("chooseRole")}</option>
            {roles.map((item) => <option value={item} key={item}>{t(`roles.${item}`)}</option>)}
          </select>
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" checked={receives} disabled={busy || !role || role === "auditor"}
              onChange={(event) => setReceives(event.target.checked)} />
            {t("receiveNew")}
          </label>
        </>
      )}
      <Button size="sm" variant="outline" disabled={busy || (rolesAvailable
        ? !role || (role === employee.role && receives === employee.receivesNewClients)
        : employee.registered === true)} onClick={() => void save()}>
        {t(rolesAvailable ? "saveRole" : "registerEmployee")}
      </Button>
    </li>
  );
}
