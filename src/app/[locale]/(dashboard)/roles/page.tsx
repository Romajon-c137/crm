"use client";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { usersService, type RoleDto } from "@/services/users.service";
import { useUpdateUser, userKeys } from "@/hooks/useUsers";
import { useMe } from "@/hooks/useAuth";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useApiError } from "@/hooks/useApiError";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PermissionsMatrix } from "./_components/PermissionsMatrix";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";

export default function RolesPage() {
  const t = useTranslations("roles");
  const tCommon = useTranslations("common");
  const getApiError = useApiError();
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const isAdmin = me?.role === "ADMIN";

  // Queries
  const { data: roles = [], isLoading: isLoadingRoles, refetch: refetchRoles } = useQuery({
    queryKey: ["roles"],
    queryFn: usersService.getRoles,
  });

  const { data: allPermissions = [], isLoading: isLoadingPerms } = useQuery({
    queryKey: ["permissions"],
    queryFn: usersService.getPermissions,
  });

  // State CRUD Role
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleDto | null>(null);
  const [editingRoleName, setEditingRoleName] = useState("");
  const [editingRoleDesc, setEditingRoleDesc] = useState("");

  const [deletingRole, setDeletingRole] = useState<RoleDto | null>(null);
  const {
    data: users, isFetching: isFetchingUsers, isError: isUsersError, refetch: refetchUsers,
  } = useQuery({
    queryKey: userKeys.lists(),
    queryFn: usersService.getAll,
    enabled: deletingRole !== null,
  });
  const members = users?.filter((user) => user.role === deletingRole?.name) ?? [];
  const replacementRoles = roles.filter((role) => role.id !== deletingRole?.id);
  const reassignMember = useUpdateUser();


  const createRoleMutation = useMutation({
    mutationFn: (data: { name: string; description?: string }) =>
      usersService.createRole(data),
    onSuccess: () => {
      toast.success(t("toastCreateSuccess"));
      setIsCreateOpen(false);
      setNewRoleName("");
      setNewRoleDesc("");
      refetchRoles();
    },
    onError: (err: unknown) => {
      toast.error(getApiError(err, t("toastCreateFail")));
    },
  });

  const updateRoleMutation = useMutation({
    mutationFn: ({ roleId, data }: { roleId: string; data: { name: string; description?: string } }) =>
      usersService.updateRole(roleId, data),
    onSuccess: () => {
      toast.success(t("toastUpdateSuccess"));
      setIsEditOpen(false);
      setEditingRole(null);
      refetchRoles();
      queryClient.invalidateQueries({ queryKey: ["auth", "me"] });
    },
    onError: (err: unknown) => {
      toast.error(getApiError(err, t("toastUpdateFail")));
    },
  });

  const deleteRoleMutation = useMutation({
    mutationFn: (roleId: string) => usersService.deleteRole(roleId),
    onSuccess: () => {
      toast.success(t("toastDeleteSuccess"));
      setDeletingRole(null);
      refetchRoles();
    },
    onError: (err: unknown) => {
      toast.error(getApiError(err, t("toastDeleteFail")));
      void refetchUsers();
    },
  });

  const handleCreateRole = () => {
    if (!newRoleName.trim()) {
      toast.error(t("roleNameRequired"));
      return;
    }
    createRoleMutation.mutate({
      name: newRoleName.trim(),
      description: newRoleDesc.trim(),
    });
  };

  const handleEditRoleClick = (role: RoleDto) => {
    setEditingRole(role);
    setEditingRoleName(role.name);
    setEditingRoleDesc(role.description || "");
    setIsEditOpen(true);
  };

  const handleSaveRole = () => {
    if (!editingRole) return;
    if (!editingRoleName.trim()) {
      toast.error(t("roleNameRequired"));
      return;
    }
    updateRoleMutation.mutate({
      roleId: editingRole.id,
      data: {
        name: editingRoleName.trim(),
        description: editingRoleDesc.trim(),
      },
    });
  };

  const handleConfirmDelete = () => {
    if (!deletingRole || !users || isUsersError || isFetchingUsers || members.length || reassignMember.isPending) return;
    deleteRoleMutation.mutate(deletingRole.id);
  };

  if (isLoadingRoles || isLoadingPerms) {
    return (
      <div className="h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-2">
          <Loader2 className="animate-spin text-primary" size={32} />
          <span className="text-sm text-muted-foreground">{t("loading")}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-background">
      <header className="h-14 shrink-0 border-b flex items-center justify-between px-6 bg-background">
        <h1 className="text-[#1A1A18] dark:text-foreground text-sm font-semibold tracking-tight">{t("title")}</h1>

      </header>

      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-[#F8F8F7] p-5 dark:bg-background">
        <PermissionsMatrix
          roles={roles}
          permissions={allPermissions}
          canEdit={isAdmin}
          onCreateRole={() => setIsCreateOpen(true)}
          onEditRole={handleEditRoleClick}
          onDeleteRole={setDeletingRole}
        />
      </main>

      {/* Dialog: Create new role */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="sm:max-w-[460px] p-0 rounded-[10px] overflow-hidden" aria-describedby={undefined}>
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-[#E8E7E2] dark:border-border">
            <DialogTitle className="text-[#1A1A18] dark:text-foreground" style={{ fontSize: 16, fontWeight: 600 }}>
              {t("createRoleTitle")}
            </DialogTitle>
          </DialogHeader>

          <div className="px-6 py-5 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label className="text-[#1A1A18] dark:text-foreground" style={{ fontSize: 13 }}>{t("roleNameLabel")}</Label>
              <Input
                type="text"
                placeholder={t("roleNamePlaceholder")}
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                className="h-10 rounded-[10px] border-[#E8E7E2] dark:border-border text-[#1A1A18] dark:text-foreground focus-visible:ring-[#534AB7]/30 focus-visible:border-[#534AB7]"
                style={{ fontSize: 13 }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-[#1A1A18] dark:text-foreground" style={{ fontSize: 13 }}>{t("roleDescLabel")}</Label>
              <Input
                type="text"
                placeholder={t("roleDescPlaceholder")}
                value={newRoleDesc}
                onChange={(e) => setNewRoleDesc(e.target.value)}
                className="h-10 rounded-[10px] border-[#E8E7E2] dark:border-border text-[#1A1A18] dark:text-foreground focus-visible:ring-[#534AB7]/30 focus-visible:border-[#534AB7]"
                style={{ fontSize: 13 }}
              />
            </div>
          </div>

          <DialogFooter className="px-6 pb-6 gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setIsCreateOpen(false)} className="h-9 rounded-[10px] border-[#E8E7E2] dark:border-border text-[#6B6B67] dark:text-muted-foreground hover:bg-[#F8F8F7] dark:hover:bg-muted" style={{ fontSize: 13 }}>{tCommon("cancel")}</Button>
            <Button
              onClick={handleCreateRole}
              disabled={createRoleMutation.isPending}
              className="h-9 rounded-[10px] bg-[#534AB7] hover:bg-[#4840A0] text-white"
              style={{ fontSize: 13 }}
            >
              {createRoleMutation.isPending ? t("creating") : t("confirmCreate")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Edit role info (Name/Description) */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="sm:max-w-[460px] p-0 rounded-[10px] overflow-hidden" aria-describedby={undefined}>
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-[#E8E7E2] dark:border-border">
            <DialogTitle className="text-[#1A1A18] dark:text-foreground" style={{ fontSize: 16, fontWeight: 600 }}>
              {t("editRoleDialogTitle")}
            </DialogTitle>
          </DialogHeader>

          <div className="px-6 py-5 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label className="text-[#1A1A18] dark:text-foreground" style={{ fontSize: 13 }}>{t("roleNameLabel")}</Label>
              <Input
                type="text"
                value={editingRoleName}
                onChange={(e) => setEditingRoleName(e.target.value)}
                className="h-10 rounded-[10px] border-[#E8E7E2] dark:border-border text-[#1A1A18] dark:text-foreground focus-visible:ring-[#534AB7]/30 focus-visible:border-[#534AB7]"
                style={{ fontSize: 13 }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-[#1A1A18] dark:text-foreground" style={{ fontSize: 13 }}>{t("roleDescLabel")}</Label>
              <Input
                type="text"
                value={editingRoleDesc}
                onChange={(e) => setEditingRoleDesc(e.target.value)}
                className="h-10 rounded-[10px] border-[#E8E7E2] dark:border-border text-[#1A1A18] dark:text-foreground focus-visible:ring-[#534AB7]/30 focus-visible:border-[#534AB7]"
                style={{ fontSize: 13 }}
              />
            </div>
          </div>

          <DialogFooter className="px-6 pb-6 gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setIsEditOpen(false)} className="h-9 rounded-[10px] border-[#E8E7E2] dark:border-border text-[#6B6B67] dark:text-muted-foreground hover:bg-[#F8F8F7] dark:hover:bg-muted" style={{ fontSize: 13 }}>{tCommon("cancel")}</Button>
            <Button
              onClick={handleSaveRole}
              disabled={updateRoleMutation.isPending}
              className="h-9 rounded-[10px] bg-[#534AB7] hover:bg-[#4840A0] text-white"
              style={{ fontSize: 13 }}
            >
              {updateRoleMutation.isPending ? tCommon("saving") : tCommon("saveChanges")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deletingRole !== null} onOpenChange={(open) => {
        if (!open && !deleteRoleMutation.isPending && !reassignMember.isPending) setDeletingRole(null);
      }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("deleteRoleDialogTitle", { role: deletingRole?.name ?? "" })}</DialogTitle>
            <DialogDescription>
              {isUsersError || !users
                ? t("deleteRoleCheckMembers")
                : members.length ? t("deleteRoleReassignMembers") : t("deleteRoleBody")}
            </DialogDescription>
          </DialogHeader>

          {isUsersError ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
              {t("deleteRoleMembersError")}
              <Button variant="outline" size="sm" onClick={() => void refetchUsers()} disabled={isFetchingUsers}>
                {t("deleteRoleMembersRetry")}
              </Button>
            </div>
          ) : !users ? (
            <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p>
          ) : members.length > 0 && (
            <ul className="max-h-[45vh] divide-y overflow-y-auto rounded-lg border">
              {members.map((member) => (
                <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{member.name}</p>
                    <p className="break-words text-xs text-muted-foreground">{member.email}</p>
                  </div>
                  <Select
                    value={member.role}
                    onValueChange={(role) => reassignMember.mutate({ id: member.id, role })}
                    disabled={isFetchingUsers || reassignMember.isPending}
                  >
                    <SelectTrigger size="sm" aria-label={t("deleteRoleAssignTo", { name: member.name })}>
                      <SelectValue>{t("deleteRoleChooseRole")}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {replacementRoles.map((role) => <SelectItem key={role.id} value={role.name}>{role.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </li>
              ))}
            </ul>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeletingRole(null)}
              disabled={deleteRoleMutation.isPending || reassignMember.isPending}
            >
              {tCommon("cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={deleteRoleMutation.isPending || !users || isUsersError || isFetchingUsers || members.length > 0 || reassignMember.isPending}
            >
              {deleteRoleMutation.isPending ? tCommon("deleting") : t("confirmDelete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
