"use client";
import {useWorkspace} from "@/hooks/useWorkspace";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmployeeAvatar } from "@/components/employee-avatar";
import { useGetUsers } from "@/hooks/useUsers";
import { Link } from "@/i18n/navigation";

export default function EmployeeProfilePage() {
  const {data:menuWorkspace}=useWorkspace();
  const { id } = useParams<{ id: string }>();
  const t = useTranslations("pipeline.card");
  const { data: users, isPending, isError } = useGetUsers();
  const employee = users?.find((user) => user.id === id);

  return (
    <section className="flex w-full flex-col gap-4 p-5">
      <Link href={menuWorkspace?.hiddenMenuItems?.includes("crm")?"/settings":"/pipeline"} className="w-fit text-sm text-muted-foreground hover:text-foreground">
        {t("backToPipeline")}
      </Link>
      {employee ? (
        <div className="flex max-w-md items-center gap-4 rounded-lg border bg-background p-5">
          <EmployeeAvatar name={employee.name} avatarUrl={employee.avatarUrl} className="size-14 text-4xl" />
          <div className="min-w-0">
            <h1 className="wrap-anywhere text-lg font-semibold">{employee.name}</h1>
            <p className="wrap-anywhere text-sm text-muted-foreground">{t("workspaceRole", { role: employee.role })}</p>
            <p className="wrap-anywhere text-sm text-muted-foreground">{employee.email}</p>
          </div>
        </div>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {t(isPending ? "employeeLoading" : isError ? "employeeLoadError" : "employeeMissing")}
        </p>
      )}
    </section>
  );
}
