import { arranged, DealLayoutSettings, useDealLayout } from "./DealLayout";
import { useState, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Calendar,
  Phone,
  Mail,
  Building2,
  MapPin,
  Plus,
  ChevronRight,
  Edit2,
  CheckCircle2,
  Trash2,
  UserCircle2,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { DealDetail } from "./types";
import { Task } from "./types";
import { getInitials } from "@/lib/helper";
import { useQueryClient } from "@tanstack/react-query";
import { dealKeys } from "@/hooks/useDeals";
import { dealsService } from "@/services/deals.service";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as ShadcnCalendar } from "@/components/ui/calendar";
import { format } from "date-fns";
import { fromDateOnly, toDateOnly } from "@/lib/dateOnly";
import { useMe } from "@/hooks/useAuth";
import { useGetUsers } from "@/hooks/useUsers";
import { DealCustomFields } from "./DealCustomFields";
import { DealFields } from "./DealFields";
import { DealQuickActions } from "./DealQuickActions";
import { useClientCall } from "@/hooks/useClientCall";
import { useGetContact } from "@/hooks/useContacts";
import ContactDialog from "../../contacts/_components/ContactDialog";

const UNASSIGNED = "__unassigned__";

type DealLeftPanelProps = {
  deal: DealDetail;
  className?: string;
  detailsOnly?: boolean;
  children?: React.ReactNode;
  inactive?: boolean;
};

// ── Component ───────────────────────────────────────────────────────────────
export function DealLeftPanel({ deal, className, children, inactive, detailsOnly = false }: DealLeftPanelProps) {
  const t = useTranslations("pipeline.leftPanel");
  const locale = useLocale();
  const tCommon = useTranslations("common");
  const tContact = useTranslations("contacts.dialog");
  const { data: contact } = useGetContact(inactive ? "" : deal.contact.id);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [tasks, setTasks]         = useState<Task[]>(deal?.tasks || []);
  const [prevDealTasks, setPrevDealTasks] = useState(deal?.tasks);
  const [addingTask, setAddingTask] = useState(false);
  const [newTitle, setNewTitle]   = useState("");
  const [newDueDate, setNewDueDate] = useState<string | null>(null);
  const [newAssigneeId, setNewAssigneeId] = useState<string | null>(null);

  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle]   = useState("");
  const [editingDueDate, setEditingDueDate] = useState<string | null>(null);
  const [editingAssigneeId, setEditingAssigneeId] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  const { data: me } = useMe();
  const canEdit = deal.canEdit === true;
  const canAssign = me?.role === "ADMIN" || me?.role === "MANAGER";
  const usersQuery = useGetUsers();
  const users = usersQuery.data ?? [];
  // Adjust local task state during render when the deal's tasks change
  // (official React "adjusting state during render" pattern — no effect needed).
  if (deal?.tasks !== prevDealTasks) {
    setPrevDealTasks(deal?.tasks);
    setTasks(deal?.tasks || []);
  }

  const toggle = async (id: string) => {
    const target = tasks.find((t) => t.id === id);
    if (!target) return;
    const oldDone = target.done;

    // Optimistic update local state
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, done: !oldDone } : t))
    );

    try {
      await dealsService.updateTask(deal.id, id, { done: !oldDone });
      await queryClient.invalidateQueries({ queryKey: dealKeys.detail(deal.id) });
    } catch (err) {
      console.error("Failed to update task state:", err);
      toast.error(t("toasts.taskStatusError"));
      // Rollback
      setTasks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, done: oldDone } : t))
      );
    }
  };

  const commitAdd = async () => {
    const title = newTitle.trim();
    if (!title) {
      setAddingTask(false);
      setNewDueDate(null);
      setNewAssigneeId(null);
      return;
    }

    setNewTitle("");
    setNewDueDate(null);
    setNewAssigneeId(null);
    setAddingTask(false);

    try {
      await dealsService.createTask(deal.id, title, newDueDate, canAssign ? newAssigneeId : undefined);
      await queryClient.invalidateQueries({ queryKey: dealKeys.detail(deal.id) });
      toast.success(t("toasts.taskAdded"));
    } catch (err) {
      console.error("Failed to add task:", err);
      toast.error(t("toasts.taskCreateError"));
    }
  };

  const commitEdit = async (taskId: string) => {
    const title = editingTitle.trim();
    if (!title) {
      toast.error(t("toasts.taskTitleRequired"));
      return;
    }

    // Optimistically update local state
    const editingAssignee = canAssign
      ? (users.find((u) => u.id === editingAssigneeId) ?? null)
      : null;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              title,
              dueDate: editingDueDate ? new Date(editingDueDate) : null,
              ...(canAssign
                ? { assigneeId: editingAssigneeId, assignee: editingAssignee }
                : {}),
            }
          : t
      )
    );
    setEditingTaskId(null);

    try {
      await dealsService.updateTask(deal.id, taskId, {
        title,
        dueDate: editingDueDate ? new Date(editingDueDate).toISOString() : null,
        ...(canAssign ? { assigneeId: editingAssigneeId } : {}),
      });
      await queryClient.invalidateQueries({ queryKey: dealKeys.detail(deal.id) });
      toast.success(t("toasts.taskUpdated"));
    } catch (err) {
      console.error("Failed to update task:", err);
      toast.error(t("toasts.taskUpdateError"));
      await queryClient.invalidateQueries({ queryKey: dealKeys.detail(deal.id) });
    }
  };

  const handleDeleteTask = async (id: string) => {
    // Optimistic delete local state
    setTasks((prev) => prev.filter((t) => t.id !== id));

    try {
      await dealsService.deleteTask(deal.id, id);
      await queryClient.invalidateQueries({ queryKey: dealKeys.detail(deal.id) });
      toast.success(t("toasts.taskDeleted"));
    } catch (err) {
      console.error("Failed to delete task:", err);
      toast.error(t("toasts.taskDeleteError"));
      await queryClient.invalidateQueries({ queryKey: dealKeys.detail(deal.id) });
    }
  };

  const {layout}=useDealLayout();
  const [editingFields,setEditingFields]=useState(false);
  const pendingCount = tasks.filter((t) => !t.done).length;
  const doneCount    = tasks.filter((t) =>  t.done).length;
  const requestCall = useClientCall(deal.contact.phone);

  return (
    <div inert={inactive} className={cn("w-[45%] min-w-[335px] max-w-[600px] pb-20 max-md:max-w-none shrink-0 flex flex-col border-r border-border bg-background overflow-y-auto max-md:w-full max-md:min-w-0 max-md:border-r-0", className)}>

      <div className={cn("flex justify-end border-b px-3 py-1.5",!detailsOnly && "md:hidden")}>
        <DealLayoutSettings deal={deal} detailsOnly={detailsOnly} disabled={editingFields || addingTask || editingTaskId !== null}/>
      </div>
      {arranged({
        fields: <DealFields deal={deal} onEditing={setEditingFields}/>,
        custom: <DealCustomFields key={deal.id} dealId={deal.id} stageId={deal.stageId} canEdit={deal.canEdit === true} />,
        contact: <div className="px-5 py-4 border-b border-border">
        <div className="flex items-center justify-between mb-3">
          <p
            className="text-muted-foreground uppercase"
            style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.06em" }}
          >
            {t("primaryContact")}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-1">
            {contact?.canEdit === true && (
              <ContactDialog
                key={contact.id}
                contact={contact}
                isOpen={editingContactId === contact.id}
                onOpenChange={(open) => setEditingContactId(open ? contact.id : null)}
                trigger={
                  <Button type="button" variant="ghost" size="sm" aria-label={tContact("editTitle")}>
                    <Edit2 aria-hidden="true" />
                    {tCommon("edit")}
                  </Button>
                }
              />
            )}
            <Link
              href={`/contacts/${deal.contact.id}`}
              className="flex items-center gap-0.5 text-primary hover:underline max-md:min-h-10 max-md:px-2 max-md:-mr-2"
              style={{ fontSize: 11 }}
            >
              {t("viewProfile")}
              <ChevronRight size={11} />
            </Link>
          </div>
        </div>

        <div className="space-y-2">
          {arranged({
            identity: <div className="flex items-center gap-3 mb-3">
          <Avatar className="size-10 shrink-0">
            {contact?.avatarUrl && <AvatarImage src={contact.avatarUrl} alt="" referrerPolicy="no-referrer" />}
            <AvatarFallback
              className="border-0"
              style={{
                background: "#D4E8F5",
                color: "#1A5C7A",
                fontSize: 14,
                fontWeight: 600,
              }}
            >
              {getInitials(deal.contact.name)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="text-foreground" style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>
              {deal.contact.name}
            </p>
            <div className="flex items-center gap-1.5 text-muted-foreground" style={{ fontSize: 12 }}>
              <Building2 size={11} strokeWidth={1.7} />
              {[deal.contact.company, deal.contact.position].filter(Boolean).join(" · ")}
            </div>
          </div>
        </div>,
            email: deal.contact.email && <a
            href={`mailto:${deal.contact.email}`}
            className="flex items-center gap-2.5 group max-md:min-h-10"
            style={{ textDecoration: "none" }}
          >
            <div className="size-[26px] rounded-[7px] bg-secondary/60 flex items-center justify-center shrink-0">
              <Mail size={11} className="text-primary" />
            </div>
            <span
              className="text-muted-foreground group-hover:text-primary transition-colors"
              style={{ fontSize: 12 }}
            >
              {deal.contact.email}
            </span>
          </a>,
            phone: requestCall && (
            <button type="button" onClick={requestCall}
              className="flex items-center gap-2.5 group max-md:min-h-10"
              style={{ textDecoration: "none" }}
            >
              <div className="size-[26px] rounded-[7px] bg-secondary/60 flex items-center justify-center shrink-0">
                <Phone size={11} className="text-primary" />
              </div>
              <span
                className="text-muted-foreground group-hover:text-primary transition-colors"
                style={{ fontSize: 12 }}
              >
                {deal.contact.phone}
              </span>
            </button>
          ),
            city: deal.contact.city && (
            <div className="flex items-center gap-2.5">
              <div className="size-[26px] rounded-[7px] bg-secondary/60 flex items-center justify-center shrink-0">
                <MapPin size={11} className="text-primary" />
              </div>
              <span className="text-muted-foreground" style={{ fontSize: 12 }}>
                {deal.contact.city}
              </span>
            </div>
          ),
          },layout.contact)}
        </div>
      </div>,
        tasks: !detailsOnly && <div className="px-5 py-4 flex-1">
        {/* Section header */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <p
              className="text-muted-foreground uppercase"
              style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.06em" }}
            >
              {t("tasks")}
            </p>
            {pendingCount > 0 && (
              <span
                className="inline-flex items-center justify-center size-[18px] rounded-full bg-primary text-white"
                style={{ fontSize: 10, fontWeight: 600 }}
              >
                {pendingCount}
              </span>
            )}
          </div>
          {canEdit && <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setAddingTask(true);
              setTimeout(() => inputRef.current?.focus(), 50);
            }}
            className="h-6 gap-1 px-2 text-primary hover:text-primary hover:bg-secondary/60 -mr-1 max-md:h-10"
            style={{ fontSize: 12 }}
          >
            <Plus size={11} />
            {t("addTask")}
          </Button>}
        </div>

        {/* Task rows */}
        <div className="space-y-1.5">
          {tasks.map((task) => {
            const isEditing = canEdit && editingTaskId === task.id;

            if (isEditing) {
              return (
                <div
                  key={task.id}
                  onClick={(e) => e.stopPropagation()}
                  className="flex flex-col gap-2 p-3 rounded-lg border border-primary/40 bg-secondary/10"
                >
                  <input
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    placeholder={t("taskNamePlaceholder")}
                    className="w-full bg-background border border-border rounded px-2 py-1 outline-none text-foreground text-xs max-md:text-base max-md:py-2"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitEdit(task.id);
                      if (e.key === "Escape") setEditingTaskId(null);
                    }}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          className="h-7 px-2 text-xs flex items-center gap-1.5 bg-background border-border text-muted-foreground hover:text-foreground max-md:h-10"
                        >
                          <Calendar size={12} />
                          {editingDueDate ? format(fromDateOnly(editingDueDate)!, "dd/MM/yyyy") : t("pickDueDate")}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0 bg-white dark:bg-card" align="start">
                        <ShadcnCalendar
                          mode="single"
                          selected={fromDateOnly(editingDueDate)}
                          onSelect={(date) => {
                            setEditingDueDate(date ? toDateOnly(date) : null);
                          }}
                        />
                      </PopoverContent>
                    </Popover>

                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs text-muted-foreground max-md:h-10"
                        onClick={() => setEditingTaskId(null)}
                      >
                        {tCommon("cancel")}
                      </Button>
                      <Button
                        size="sm"
                        className="h-7 px-2 text-xs bg-primary text-white max-md:h-10"
                        onClick={() => commitEdit(task.id)}
                      >
                        {tCommon("save")}
                      </Button>
                    </div>
                  </div>
                  {canAssign && (
                    <Select
                      value={editingAssigneeId ?? UNASSIGNED}
                      onValueChange={(value) =>
                        setEditingAssigneeId(value === UNASSIGNED ? null : value)
                      }
                    >
                      <SelectTrigger size="sm" className="h-7 text-xs bg-background border-border text-foreground max-md:data-[size=sm]:h-10">
                        <SelectValue placeholder={t("selectAssignee")} />
                      </SelectTrigger>
                      <SelectContent className="bg-background border-border">
                        <SelectItem value={UNASSIGNED} style={{ fontSize: 12 }}>
                          {t("unassigned")}
                        </SelectItem>
                        {users.map((u) => (
                          <SelectItem key={u.id} value={u.id} style={{ fontSize: 12 }}>
                            {u.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              );
            }

            return (
              <div
                key={task.id}
                onClick={canEdit ? () => toggle(task.id) : undefined}
                className={cn(
                  "flex items-start gap-2.5 px-3 py-2.5 rounded-lg border transition-all select-none group max-md:min-h-11",
                  canEdit && "cursor-pointer",
                  task.done
                    ? "border-green-100 dark:border-green-950/60 bg-green-50/60 dark:bg-green-950/20"
                    : "border-border bg-background hover:bg-muted/20"
                )}
              >
                <Checkbox
                  checked={task.done}
                  disabled={!canEdit}
                  onCheckedChange={() => toggle(task.id)}
                  className="mt-0.5 shrink-0 outline-1 border-2 border-border cursor-pointer hover:border-primary "
                  onClick={(e) => e.stopPropagation()}
                />
                <div className="flex-1 min-w-0">
                  <p
                    className={cn(
                      "leading-snug",
                      task.done ? "text-muted-foreground line-through" : "text-foreground"
                    )}
                    style={{ fontSize: 13, fontWeight: 500 }}
                  >
                    {task.title}
                  </p>
                  <div className="flex items-center gap-1 mt-0.5">
                    <Calendar size={9} strokeWidth={1.7} className="text-muted-foreground shrink-0" />
                    <span style={{ fontSize: 11 }} className="text-muted-foreground">
                      {task.dueDate ? new Date(task.dueDate).toLocaleDateString(locale) : t("noDueDate")}
                    </span>
                    {task.assignee && (
                      <>
                        <span className="text-muted-foreground/50">·</span>
                        <UserCircle2 size={9} strokeWidth={1.7} className="text-muted-foreground shrink-0" />
                        <span style={{ fontSize: 11 }} className="text-muted-foreground truncate">
                          {task.assignee.name}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                {canEdit && <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity max-md:opacity-100 max-md:-my-1.5">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingTaskId(task.id);
                      setEditingTitle(task.title);
                      setEditingDueDate(task.dueDate ? new Date(task.dueDate).toISOString().split("T")[0] : null);
                      setEditingAssigneeId(task.assigneeId);
                    }}
                    className="p-1 text-muted-foreground hover:text-primary rounded hover:bg-muted shrink-0 mt-0.5 bg-transparent border-0 cursor-pointer max-md:size-10 max-md:flex max-md:items-center max-md:justify-center max-md:mt-0"
                  >
                    <Edit2 size={12} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteTask(task.id);
                    }}
                    className="p-1 text-muted-foreground hover:text-red-500 rounded hover:bg-muted shrink-0 mt-0.5 bg-transparent border-0 cursor-pointer max-md:size-10 max-md:flex max-md:items-center max-md:justify-center max-md:mt-0"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>}
              </div>
            );
          })}

          {/* Inline new task input */}
          {canEdit && addingTask && (
            <div className="flex flex-col gap-2 p-3 rounded-lg border border-primary/40 bg-secondary/10">
              <input
                ref={inputRef}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={t("newTaskNamePlaceholder")}
                className="w-full bg-background border border-border rounded px-2 py-1 outline-none text-foreground text-xs max-md:text-base max-md:py-2"
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitAdd();
                  if (e.key === "Escape") {
                    setAddingTask(false);
                    setNewTitle("");
                    setNewDueDate(null);
                  }
                }}
              />
              <div className="flex items-center justify-between gap-2">
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className="h-7 px-2 text-xs flex items-center gap-1.5 bg-background border-border text-muted-foreground hover:text-foreground max-md:h-10"
                    >
                      <Calendar size={12} />
                      {newDueDate ? format(fromDateOnly(newDueDate)!, "dd/MM/yyyy") : t("pickDueDate")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0 bg-white dark:bg-card" align="start">
                    <ShadcnCalendar
                      mode="single"
                      selected={fromDateOnly(newDueDate)}
                      onSelect={(date) => {
                        setNewDueDate(date ? toDateOnly(date) : null);
                      }}
                    />
                  </PopoverContent>
                </Popover>
                
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-muted-foreground max-md:h-10"
                    onClick={() => {
                      setAddingTask(false);
                      setNewTitle("");
                      setNewDueDate(null);
                      setNewAssigneeId(null);
                    }}
                  >
                    {tCommon("cancel")}
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 px-2 text-xs bg-primary text-white max-md:h-10"
                    onClick={commitAdd}
                  >
                    {tCommon("add")}
                  </Button>
                </div>
              </div>
              {canAssign && (
                <Select
                  value={newAssigneeId ?? UNASSIGNED}
                  onValueChange={(value) =>
                    setNewAssigneeId(value === UNASSIGNED ? null : value)
                  }
                >
                  <SelectTrigger size="sm" className="h-7 text-xs bg-background border-border text-foreground max-md:data-[size=sm]:h-10">
                    <SelectValue placeholder={t("selectAssignee")} />
                  </SelectTrigger>
                  <SelectContent className="bg-background border-border">
                    <SelectItem value={UNASSIGNED} style={{ fontSize: 12 }}>
                      {t("unassigned")}
                    </SelectItem>
                    {users.map((u) => (
                      <SelectItem key={u.id} value={u.id} style={{ fontSize: 12 }}>
                        {u.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}
        </div>

        {/* Completion summary */}
        {doneCount > 0 && (
          <div className="flex items-center gap-1.5 mt-4 pt-3 border-t border-border/50">
            <CheckCircle2 size={12} className="text-green-600 shrink-0" />
            <p className="text-muted-foreground" style={{ fontSize: 11 }}>
              {t("tasksCompleted", { done: doneCount, total: tasks.length })}
            </p>
            <div className="flex-1 h-1 bg-muted rounded-full overflow-hidden ml-1">
              <div
                className="h-full rounded-full bg-green-500 transition-all duration-500"
                style={{ width: `${(doneCount / tasks.length) * 100}%` }}
              />
            </div>
          </div>
        )}
      </div>,
        quick: !detailsOnly && <DealQuickActions deal={deal} />,
      },layout.sections)}
      {children}
    </div>
  );
}
