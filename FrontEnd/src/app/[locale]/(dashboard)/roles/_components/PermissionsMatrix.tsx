"use client";

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, Lock, MoreHorizontal, Plus, Pencil, Trash2 } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Switch } from "radix-ui";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isSystemRole } from "@/lib/roles";
import { useApiError } from "@/hooks/useApiError";
import { PipelineVisibilityRows } from "./PipelineVisibilityRows";
import { usersService, type PermissionDto, type PermissionScope, type RoleDto } from "@/services/users.service";

const domains = [
  ["Contact", "contact"], ["Task", "task"],
  ["Activity", "activity"], ["Report", "report"], ["KpiTarget", "kpiTarget"], ["all", "all"],
] as const;
const actions = ["read", "create", "update", "delete", "import", "manage"] as const;

export function PermissionsMatrix({
  roles, permissions, canEdit, onCreateRole, onEditRole, onDeleteRole,
}: {
  roles: RoleDto[];
  permissions: PermissionDto[];
  canEdit: boolean;
  onCreateRole: () => void;
  onEditRole: (role: RoleDto) => void;
  onDeleteRole: (role: RoleDto) => void;
}) {
  const t = useTranslations("roles");
  const callsLabel=useTranslations("telephony")("title");
  const calls=permissions.find(p=>p.subject==="Call"&&p.action==="read");
  const cache = useQueryClient();
  const getApiError = useApiError();
  const [collapsed, setCollapsed] = useState<string[]>(["Task", "Activity", "Report", "KpiTarget", "all"]);
  const mutation = useMutation({
    mutationFn: ({ roleId, permissionId, scope }: { roleId: string; permissionId: string; scope: PermissionScope }) =>
      usersService.updatePermissionScope(roleId, permissionId, scope),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["roles"] }),
        cache.invalidateQueries({ queryKey: ["auth", "me"] }),
      ]);
      toast.success(t("toastPermsSuccess"));
    },
    onError: (error) => toast.error(getApiError(error, t("toastPermsFail"))),
  });

  if (!roles.length && !canEdit) return null;

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold">{t("accessMatrix.title")}</h2>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full min-w-max border-collapse text-sm">
          <thead className="bg-muted/40">
            <tr>
              <th scope="col" className="min-w-48 px-4 py-3 text-left font-medium">{t("matrixColResource")}</th>
              {roles.map((role) => (
                <th key={role.id} scope="col" className="min-w-36 border-l px-4 py-2 text-left font-medium">
                  <div className="flex items-center justify-between gap-2">
                    <span>{role.name}</span>
                    {canEdit && !isSystemRole(role.name) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button type="button" variant="ghost" size="icon-xs" aria-label={`${t("accessMatrix.roleActions")} · ${role.name}`}>
                            <MoreHorizontal aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => onEditRole(role)}>
                            <Pencil aria-hidden="true" />{t("editRoleTitle")}
                          </DropdownMenuItem>
                          <DropdownMenuItem variant="destructive" onSelect={() => onDeleteRole(role)}>
                            <Trash2 aria-hidden="true" />{t("deleteRoleTitle")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </th>
              ))}
              {canEdit && (
                <th scope="col" className="sticky right-0 w-14 border-l bg-card px-2 py-2 text-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label={t("createRole")}
                    title={t("createRole")}
                    onClick={onCreateRole}
                  >
                    <Plus aria-hidden="true" />
                  </Button>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            <PipelineVisibilityRows roles={roles} canEdit={canEdit} />
            {calls && <tr className="border-t">
              <th scope="row" className="py-3 pl-4 text-left font-medium">{callsLabel}</th>
              {roles.map(role=>{
                const fixed=role.name==="ADMIN"
                const all=fixed||role.permissions.some(p=>p.id===calls.id&&!p.conditions)
                return <td key={role.id} className="border-l px-3 py-2">
                  <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" aria-label={role.name+" · "+callsLabel}
                    disabled={!canEdit||fixed||mutation.isPending} value={all?"ALL":"OWN"}
                    onChange={e=>mutation.mutate({roleId:role.id,permissionId:calls.id,scope:e.target.value==="ALL"?"ALL":"NONE"})}>
                    <option value="OWN">{t("accessMatrix.OWN")}</option>
                    <option value="ALL">{t("accessMatrix.ALL")}</option>
                  </select>
                </td>
              })}
              {canEdit&&<td/>}
            </tr>}
            {domains.map(([subject, label]) => {
              const expanded = !collapsed.includes(subject);
              const Chevron = expanded ? ChevronDown : ChevronRight;
              const rows = actions.flatMap((action) => {
                const permission = permissions.find((item) => item.subject === subject && item.action === action);
                return permission ? [{ action, permission }] : [];
              });
              if (!rows.length) return null;
              return (
                <Fragment key={subject}>
                  <tr className="border-t bg-muted/30">
                    <th colSpan={roles.length + (canEdit ? 2 : 1)} className="px-2 py-1 text-left">
                      <Button
                        variant="ghost" size="sm" type="button" aria-expanded={expanded}
                        onClick={() => setCollapsed((current) => expanded
                          ? [...current, subject]
                          : current.filter((entry) => entry !== subject))}
                      >
                        <Chevron aria-hidden="true" />
                        {t(`subject.${label}`)}
                      </Button>
                    </th>
                  </tr>
                  {expanded && rows.map(({ action, permission }) => {
                    const actionLabel = action === "import"
                      ? t("accessMatrix.import")
                      : t(`action.${action}`);
                    return (
                      <tr key={permission.id} className="border-t">
                        <th scope="row" className="py-2 pl-9 pr-4 text-left font-normal text-muted-foreground">{actionLabel}</th>
                        {roles.map((role) => {
                          const full = role.name === "ADMIN" || role.permissions.some((item) =>
                            item.subject === "all" && item.action === "manage");
                          const grant = role.permissions.find((item) => item.id === permission.id);
                          const conditional = !!grant?.conditions && Object.keys(grant.conditions).length > 0;
                          const scoped = subject === "Contact" && !["import", "create"].includes(action);
                          const scope: PermissionScope = full ? "ALL" : !grant ? "NONE" : scoped && conditional ? "OWN" : "ALL";
                          const labelFor = (value: PermissionScope) =>
                            t(`accessMatrix.${scoped ? value : value === "ALL" ? "allowed" : "denied"}`);
                          const choices: PermissionScope[] = ["ALL", "OWN", "NONE"];
                          const editable = canEdit && role.name !== "ADMIN" && (!full || subject === "all");
                          const cellLabel = `${role.name} · ${t(`subject.${label}`)} · ${actionLabel}`;
                          const value = full || scoped || !conditional ? labelFor(scope) : t("accessMatrix.conditional");
                          return (
                            <td key={role.id} className="border-l px-3 py-1.5">
                              {!scoped ? (
                                <div className="flex items-center gap-2 px-2">
                                  <Switch.Root
                                    checked={scope === "ALL"}
                                    disabled={!editable || mutation.isPending}
                                    aria-label={cellLabel}
                                    onCheckedChange={(checked) => mutation.mutate({
                                      roleId: role.id, permissionId: permission.id, scope: checked ? "ALL" : "NONE",
                                    })}
                                    className="inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-input bg-muted p-0.5 outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-60 data-[state=checked]:border-primary data-[state=checked]:bg-primary"
                                  >
                                    <Switch.Thumb className="block size-3.5 rounded-full bg-foreground shadow-sm transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-primary-foreground" />
                                  </Switch.Root>
                                  <span className="text-xs text-muted-foreground">{value}</span>
                                </div>
                              ) : editable ? (
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      variant="ghost" size="sm" type="button" disabled={mutation.isPending}
                                      aria-label={`${cellLabel}: ${value}`}
                                    >
                                      {value}<ChevronDown aria-hidden="true" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="start">
                                    <DropdownMenuRadioGroup value={scope} onValueChange={(next) => {
                                      if (next !== scope && choices.includes(next as PermissionScope)) {
                                        mutation.mutate({ roleId: role.id, permissionId: permission.id, scope: next as PermissionScope });
                                      }
                                    }}>
                                      {choices.map((choice) => <DropdownMenuRadioItem key={choice} value={choice}>{labelFor(choice)}</DropdownMenuRadioItem>)}
                                    </DropdownMenuRadioGroup>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 px-2 text-xs text-muted-foreground">
                                  {full && <Lock size={12} aria-hidden="true" />}{value}
                                </span>
                              )}
                            </td>
                          );
                        })}
                        {canEdit && <td className="border-l" />}
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
