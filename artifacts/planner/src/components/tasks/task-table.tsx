import React, { useState, useRef, useEffect } from "react";
import { format, parseISO } from "date-fns";
import { ru } from "date-fns/locale";
import { Task, useDeleteTask, useCompleteTask, useReopenTask, getListTasksQueryKey, getGetStatsQueryKey } from "@workspace/api-client-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Check, Edit2, Trash2, Undo, Copy, CheckCheck } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import TaskStatusBadge from "./task-status-badge";

const PRIORITY_LABELS: Record<string, { label: string; className: string }> = {
  high: { label: "Высокий", className: "text-purple-600 bg-purple-50 dark:bg-purple-950/30 border-purple-200" },
  medium: { label: "Средний", className: "text-blue-600 bg-blue-50 dark:bg-blue-950/30 border-blue-200" },
  low: { label: "Низкий", className: "text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200" },
};

// Ширина изменяемых столбцов (px). Календарное отображение — отдельный компонент,
// его это не затрагивает. Значения сохраняются между сессиями в localStorage.
const DEFAULT_COL_WIDTHS = {
  task: 260,
  priority: 128,
  description: 200,
  assignee: 150,
  dueDate: 112,
  status: 112,
  completionNote: 200,
} as const;
type ColKey = keyof typeof DEFAULT_COL_WIDTHS;
const COL_MIN_WIDTH = 64;
const COL_MAX_WIDTH = 800;
const COL_WIDTHS_STORAGE_KEY = "taskTableColWidths";
const FIXED_COLS_WIDTH = 44 + 44 + 140; // чекбокс + № + столбец действий

// Читаем сохранённые ширины, отбрасывая мусор: только известные ключи, конечные
// числа, ограниченные допустимым диапазоном. Иначе используем значения по умолчанию.
function loadColWidths(): Record<ColKey, number> {
  const result: Record<ColKey, number> = { ...DEFAULT_COL_WIDTHS };
  try {
    const saved = JSON.parse(localStorage.getItem(COL_WIDTHS_STORAGE_KEY) || "{}");
    if (saved && typeof saved === "object") {
      for (const key of Object.keys(DEFAULT_COL_WIDTHS) as ColKey[]) {
        const v = (saved as Record<string, unknown>)[key];
        if (typeof v === "number" && Number.isFinite(v)) {
          result[key] = Math.min(COL_MAX_WIDTH, Math.max(COL_MIN_WIDTH, v));
        }
      }
    }
  } catch {
    /* повреждённый/недоступный localStorage — значения по умолчанию */
  }
  return result;
}

interface TaskTableProps {
  tasks: Task[];
  status: "all" | "active" | "completed";
  onComplete: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  onReopen: (task: Task) => void;
  onDuplicate: (task: Task) => void;
  isLoading: boolean;
}

export default function TaskTable({ tasks, status, onComplete, onEdit, onDelete, onReopen, onDuplicate, isLoading }: TaskTableProps) {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [showBulkConfirm, setShowBulkConfirm] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isBulkCompleting, setIsBulkCompleting] = useState(false);
  const [isBulkReopening, setIsBulkReopening] = useState(false);

  // Изменяемая ширина столбцов: читаем сохранённое, дополняем значениями по умолчанию.
  const [colWidths, setColWidths] = useState<Record<ColKey, number>>(loadColWidths);
  const resizing = useRef<{ key: ColKey; startX: number; startW: number } | null>(null);
  // Активная отписка от слушателей перетаскивания — для очистки при размонтировании.
  const detachResize = useRef<(() => void) | null>(null);

  // Перетаскивание правой границы заголовка меняет ширину столбца. По отпусканию
  // мыши сохраняем результат в localStorage.
  const startResize = (key: ColKey, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    resizing.current = { key, startX: e.clientX, startW: colWidths[key] ?? DEFAULT_COL_WIDTHS[key] };
    const onMove = (ev: MouseEvent) => {
      if (!resizing.current) return;
      const delta = ev.clientX - resizing.current.startX;
      const next = Math.min(COL_MAX_WIDTH, Math.max(COL_MIN_WIDTH, resizing.current.startW + delta));
      setColWidths((prev) => ({ ...prev, [resizing.current!.key]: next }));
    };
    const onUp = () => {
      resizing.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      detachResize.current = null;
      setColWidths((prev) => {
        try {
          localStorage.setItem(COL_WIDTHS_STORAGE_KEY, JSON.stringify(prev));
        } catch {
          /* недоступность localStorage не критична */
        }
        return prev;
      });
    };
    detachResize.current = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  // Снимаем слушатели перетаскивания, если компонент размонтирован посреди ресайза.
  useEffect(() => () => detachResize.current?.(), []);

  const deleteTask = useDeleteTask();
  const completeTask = useCompleteTask();
  const reopenTask = useReopenTask();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const toggleSelect = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedIds.size === tasks.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(tasks.map(t => t.id)));
  };

  const handleBulkDelete = async () => {
    setIsBulkDeleting(true);
    const ids = Array.from(selectedIds);
    let deleted = 0;
    for (const id of ids) {
      await new Promise<void>(resolve => {
        deleteTask.mutate({ id }, { onSettled: () => resolve() });
        deleted++;
      });
    }
    queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
    toast({ title: `Удалено задач: ${deleted}` });
    setSelectedIds(new Set());
    setShowBulkConfirm(false);
    setIsBulkDeleting(false);
  };

  const handleBulkComplete = async () => {
    setIsBulkCompleting(true);
    const ids = Array.from(selectedIds).filter(id => {
      const t = tasks.find(task => task.id === id);
      return t && !t.completed;
    });
    let completed = 0;
    for (const id of ids) {
      await new Promise<void>(resolve => {
        completeTask.mutate({ id, data: {} }, { onSettled: () => resolve() });
        completed++;
      });
    }
    queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
    toast({ title: `Завершено задач: ${completed}` });
    setSelectedIds(new Set());
    setIsBulkCompleting(false);
  };

  // Массовый возврат выполненных задач «в работу». Возвращаем статус только
  // действительно выполненным выбранным задачам — без дублирования и без потери
  // связей (reopen лишь сбрасывает признак выполнения у существующей задачи).
  const handleBulkReopen = async () => {
    setIsBulkReopening(true);
    const ids = Array.from(selectedIds).filter(id => {
      const t = tasks.find(task => task.id === id);
      return t && t.completed;
    });
    let reopened = 0;
    for (const id of ids) {
      await new Promise<void>(resolve => {
        reopenTask.mutate({ id }, { onSettled: () => resolve() });
        reopened++;
      });
    }
    queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
    toast({ title: `Возвращено в работу: ${reopened}` });
    setSelectedIds(new Set());
    setIsBulkReopening(false);
  };

  if (isLoading) {
    return <div className="flex justify-center items-center h-64 text-muted-foreground"><span className="animate-pulse">Загрузка...</span></div>;
  }

  if (tasks.length === 0) {
    return (
      <div className="flex flex-col justify-center items-center h-64 text-muted-foreground">
        <div className="text-4xl mb-4 opacity-50">📋</div>
        <p>Нет задач для отображения</p>
      </div>
    );
  }

  const showCompletionNote = status === "completed";
  const allSelected = selectedIds.size === tasks.length && tasks.length > 0;
  const someSelected = selectedIds.size > 0 && selectedIds.size < tasks.length;

  // Заголовок изменяемого столбца: фиксированная ширина + маркер-ручка справа.
  const colHead = (key: ColKey, label: string, extraClass = "") => (
    <TableHead
      className={cn("relative select-none", extraClass)}
      style={{ width: colWidths[key], minWidth: colWidths[key], maxWidth: colWidths[key] }}
    >
      <span className="block truncate pr-2">{label}</span>
      <span
        onMouseDown={(e) => startResize(key, e)}
        className="absolute top-0 right-0 z-20 h-full w-1.5 cursor-col-resize hover:bg-primary/40 active:bg-primary/60"
        role="separator"
        aria-orientation="vertical"
        aria-label={`Изменить ширину столбца «${label}»`}
      />
    </TableHead>
  );

  // Суммарная ширина таблицы при включённом table-fixed (видимы все столбцы на ширине desktop).
  const tableWidth =
    FIXED_COLS_WIDTH +
    colWidths.task +
    colWidths.priority +
    colWidths.description +
    colWidths.assignee +
    colWidths.dueDate +
    colWidths.status +
    (showCompletionNote ? colWidths.completionNote : 0);

  return (
    <>
      {/* Bulk action bar */}
      {selectedIds.size > 0 && (
        <div className="flex items-center gap-3 px-4 py-2 mb-2 rounded-lg bg-muted border text-sm">
          <span className="font-medium">Выбрано: {selectedIds.size}</span>
          {status !== "completed" && (
            <Button variant="default" size="sm" className="bg-green-600 hover:bg-green-700 text-white" onClick={handleBulkComplete} disabled={isBulkCompleting}>
              <CheckCheck className="w-3.5 h-3.5 mr-1.5" /> {isBulkCompleting ? "Завершение..." : "Завершить выбранные"}
            </Button>
          )}
          {status === "completed" && (
            <Button variant="default" size="sm" className="bg-amber-600 hover:bg-amber-700 text-white" onClick={handleBulkReopen} disabled={isBulkReopening}>
              <Undo className="w-3.5 h-3.5 mr-1.5" /> {isBulkReopening ? "Возврат..." : "Вернуть выбранные в работу"}
            </Button>
          )}
          <Button variant="destructive" size="sm" onClick={() => setShowBulkConfirm(true)} disabled={isBulkCompleting || isBulkReopening}>
            <Trash2 className="w-3.5 h-3.5 mr-1.5" /> Удалить выбранные
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>Снять выделение</Button>
        </div>
      )}

      <div className="rounded-md border h-[calc(100vh-360px)] overflow-hidden flex flex-col bg-card">
        <ScrollArea className="flex-1">
          <div className="overflow-x-auto">
          <Table className="table-fixed min-w-full" style={{ width: tableWidth }}>
            <TableHeader className="sticky top-0 bg-card z-10 shadow-sm">
              <TableRow>
                <TableHead className="text-center" style={{ width: 44, minWidth: 44, maxWidth: 44 }}>
                  <Checkbox
                    checked={allSelected ? true : someSelected ? "indeterminate" : false}
                    onCheckedChange={toggleAll}
                    aria-label="Выбрать все"
                  />
                </TableHead>
                <TableHead className="text-center text-muted-foreground" style={{ width: 44, minWidth: 44, maxWidth: 44 }}>#</TableHead>
                {colHead("task", "Задача")}
                {colHead("priority", "Приоритет", "hidden md:table-cell")}
                {colHead("description", "Описание", "hidden md:table-cell")}
                {colHead("assignee", "Исполнитель")}
                {colHead("dueDate", "Срок")}
                {colHead("status", "Статус", "text-center")}
                {showCompletionNote && colHead("completionNote", "Выполнение", "hidden lg:table-cell")}
                <TableHead className="text-right" style={{ width: 140, minWidth: 140, maxWidth: 140 }}>Действия</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tasks.map((task, index) => {
                const isSelected = selectedIds.has(task.id);
                const priorityMeta = PRIORITY_LABELS[task.priority ?? "medium"] ?? PRIORITY_LABELS.medium;
                return (
                  <TableRow key={task.id} className={cn("group transition-colors hover:bg-muted/50", isSelected && "bg-primary/5")}>
                    <TableCell className="text-center">
                      <Checkbox checked={isSelected} onCheckedChange={() => toggleSelect(task.id)} aria-label={`Выбрать задачу ${task.name}`} />
                    </TableCell>
                    <TableCell className="text-center font-medium text-muted-foreground">{index + 1}</TableCell>
                    <TableCell className="font-medium">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className={cn("truncate cursor-default", task.completed && "line-through text-muted-foreground")}>{task.name}</div>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-[400px] break-words"><p>{task.name}</p></TooltipContent>
                      </Tooltip>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <span className={cn("text-xs font-medium px-2 py-0.5 rounded border", priorityMeta.className)}>{priorityMeta.label}</span>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {task.description ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <div className="truncate text-sm text-muted-foreground cursor-help">{task.description}</div>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-[300px] break-words"><p>{task.description}</p></TooltipContent>
                        </Tooltip>
                      ) : <span className="text-muted-foreground/50 text-sm">—</span>}
                    </TableCell>
                    <TableCell>
                      {task.assignee ? (
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-6 h-6 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-semibold">{task.assignee.substring(0, 2).toUpperCase()}</div>
                          <span className="text-sm truncate">{task.assignee}</span>
                        </div>
                      ) : <span className="text-muted-foreground/50 text-sm">—</span>}
                    </TableCell>
                    <TableCell className="text-sm">{task.dueDate ? format(parseISO(task.dueDate), "dd.MM.yyyy") : <span className="text-muted-foreground/50">—</span>}</TableCell>
                    <TableCell className="text-center"><TaskStatusBadge task={task} /></TableCell>
                    {showCompletionNote && (
                      <TableCell className="hidden lg:table-cell text-sm text-muted-foreground">
                        <Tooltip>
                          <TooltipTrigger asChild><div className="truncate cursor-help">{task.completionNote || "—"}</div></TooltipTrigger>
                          {task.completionNote && <TooltipContent className="max-w-[300px] break-words"><p>{task.completionNote}</p></TooltipContent>}
                        </Tooltip>
                      </TableCell>
                    )}
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        {!task.completed ? (
                          <>
                            <Button variant="ghost" size="icon" title="Выполнить" className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-100 dark:hover:bg-green-900/30" onClick={() => onComplete(task)}><Check className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="icon" title="Редактировать" className="h-8 w-8 text-blue-600 hover:text-blue-700 hover:bg-blue-100 dark:hover:bg-blue-900/30" onClick={() => onEdit(task)}><Edit2 className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="icon" title="Дублировать" className="h-8 w-8 text-slate-600 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-900/30" onClick={() => onDuplicate(task)}><Copy className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="icon" title="Удалить" className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-100 dark:hover:bg-red-900/30" onClick={() => onDelete(task)}><Trash2 className="h-4 w-4" /></Button>
                          </>
                        ) : (
                          <>
                            <Button variant="ghost" size="icon" title="Вернуть в работу" className="h-8 w-8 text-amber-600 hover:text-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/30" onClick={() => onReopen(task)}><Undo className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="icon" title="Дублировать" className="h-8 w-8 text-slate-600 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-900/30" onClick={() => onDuplicate(task)}><Copy className="h-4 w-4" /></Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          </div>
        </ScrollArea>
      </div>

      {/* Bulk delete confirmation */}
      <AlertDialog open={showBulkConfirm} onOpenChange={setShowBulkConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить {selectedIds.size} задач?</AlertDialogTitle>
            <AlertDialogDescription>Это действие нельзя отменить. Все выбранные задачи будут удалены безвозвратно.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkDeleting}>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={handleBulkDelete} disabled={isBulkDeleting} className="bg-red-600 hover:bg-red-700 text-white">
              {isBulkDeleting ? "Удаление..." : `Удалить ${selectedIds.size}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
