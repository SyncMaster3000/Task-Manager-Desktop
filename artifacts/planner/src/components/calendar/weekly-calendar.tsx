import React, { useState, useRef, useCallback, useEffect } from "react";
import { Task, Category, useUpdateTask, getListTasksQueryKey, getGetStatsQueryKey } from "@workspace/api-client-react";
import {
  startOfWeek, endOfWeek, startOfMonth, endOfMonth,
  addDays, addWeeks, addMonths, addYears, subWeeks, subMonths, subYears,
  format, isSameDay, isToday, parseISO, getDaysInMonth, getDay,
  differenceInCalendarDays, startOfDay, getMonth, getYear,
} from "date-fns";
import { ru } from "date-fns/locale";
import { ChevronLeft, ChevronRight, Check, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

const HOUR_HEIGHT = 56;
const START_HOUR = 7;
const END_HOUR = 21;
const TOTAL_HOURS = END_HOUR - START_HOUR;
const HOURS = Array.from({ length: TOTAL_HOURS }, (_, i) => START_HOUR + i);

type ViewMode = "week" | "month" | "year";

function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
function minutesToTime(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function getTaskColor(task: Task): string {
  try {
    if (!task.dueDate) return "bg-slate-400 border-slate-500 text-white";
    const diff = differenceInCalendarDays(parseISO(task.dueDate), startOfDay(new Date()));
    const p = task.priority ?? "medium";
    if (diff < 0) return "bg-red-500 border-red-600 text-white";
    if (diff === 0) return p === "high" ? "bg-red-400 border-red-500 text-white" : "bg-orange-400 border-orange-500 text-white";
    if (diff <= 2) return p === "high" ? "bg-orange-500 border-orange-600 text-white" : "bg-amber-400 border-amber-500 text-white";
    if (p === "high") return "bg-purple-500 border-purple-600 text-white";
    if (p === "low") return "bg-emerald-400 border-emerald-500 text-white";
    return "bg-blue-400 border-blue-500 text-white";
  } catch {
    return "bg-blue-400 border-blue-500 text-white";
  }
}

interface CalendarProps {
  tasks: Task[];
  categories?: Category[];
  onEdit: (task: Task) => void;
  onCreate?: (date: Date, startTime?: string, endTime?: string) => void;
  onComplete?: (task: Task) => void;
  onDelete?: (task: Task) => void;
}
interface SharedDragProps {
  draggingId: number | null;
  dragOverDay: string | null;
  categoryMap: Map<number, Category>;
  onEdit: (task: Task) => void;
  onCreate?: (date: Date, startTime?: string, endTime?: string) => void;
  onComplete?: (task: Task) => void;
  onDelete?: (task: Task) => void;
  onDragStart: (task: Task) => void;
  onDragEnd: () => void;
  onDragOver: (e: React.DragEvent<HTMLDivElement>, dayKey: string) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent<HTMLDivElement>, day: Date) => void;
  getTasksForDay: (day: Date) => Task[];
}

// ─── WEEK VIEW ───────────────────────────────────────────────────────────────
function WeekView({ currentDate, showWeekends, tasks, draggingId, dragOverDay, categoryMap, onEdit, onCreate, onComplete, onDelete, onDragStart, onDragEnd, onDragOver, onDragLeave, onDrop, getTasksForDay }: SharedDragProps & { currentDate: Date; showWeekends: boolean; tasks: Task[] }) {
  const weekStart = startOfWeek(currentDate, { weekStartsOn: 1 });
  const allDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const weekDays = showWeekends ? allDays : allDays.slice(0, 5);

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      {/* Day headers */}
      <div className="grid border-b shrink-0" style={{ gridTemplateColumns: `56px repeat(${weekDays.length}, 1fr)` }}>
        <div className="border-r" />
        {weekDays.map(day => {
          const dayTasks = getTasksForDay(day);
          const isNow = isToday(day);
          return (
            <div key={day.toISOString()} className={cn("py-2 px-1 text-center border-r last:border-r-0", isNow && "bg-primary/5")}>
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{format(day, "EEE", { locale: ru })}</div>
              <div className={cn("text-xl font-bold w-9 h-9 flex items-center justify-center mx-auto rounded-full mt-0.5", isNow ? "bg-primary text-primary-foreground" : "text-foreground")}>{format(day, "d")}</div>
              {dayTasks.length > 0 && <div className="text-[10px] text-muted-foreground">{dayTasks.length} зад.</div>}
            </div>
          );
        })}
      </div>

      {/* Time grid */}
      <div className="flex-1 overflow-y-auto">
        <div className="relative grid" style={{ gridTemplateColumns: `56px repeat(${weekDays.length}, 1fr)` }}>
          {/* Hour lines */}
          <div className="col-span-8 absolute inset-0 pointer-events-none">
            {HOURS.map(h => (
              <div key={h} className="absolute w-full border-t border-border/40" style={{ top: (h - START_HOUR) * HOUR_HEIGHT }} />
            ))}
          </div>
          {/* Time labels */}
          <div className="relative" style={{ height: TOTAL_HOURS * HOUR_HEIGHT }}>
            {HOURS.map(h => (
              <div key={h} className="absolute right-2 text-[11px] text-muted-foreground" style={{ top: (h - START_HOUR) * HOUR_HEIGHT - 7 }}>{h}:00</div>
            ))}
          </div>
          {/* Day columns */}
          {weekDays.map(day => {
            const dayKey = format(day, "yyyy-MM-dd");
            const dayTasks = getTasksForDay(day);
            const timedTasks = dayTasks.filter(t => t.startTime && t.endTime);
            const allDayTasks = dayTasks.filter(t => !t.startTime || !t.endTime);
            const isDragTarget = dragOverDay === dayKey;
            return (
              <div key={dayKey}
                className={cn("relative border-r last:border-r-0 transition-colors cursor-pointer", isToday(day) && "bg-primary/[0.02]", isDragTarget && "bg-primary/10 ring-2 ring-inset ring-primary/40")}
                style={{ height: TOTAL_HOURS * HOUR_HEIGHT }}
                onDragOver={e => onDragOver(e, dayKey)}
                onDragLeave={onDragLeave}
                onDrop={e => onDrop(e, day)}
                onClick={(e) => {
                  if (!onCreate) return;
                  if ((e.target as HTMLElement).closest("[data-task-chip]")) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const fraction = Math.max(0, Math.min(1, (e.clientY - rect.top) / (TOTAL_HOURS * HOUR_HEIGHT)));
                  const rawMin = START_HOUR * 60 + fraction * TOTAL_HOURS * 60;
                  const snapped = Math.round(rawMin / 15) * 15;
                  const startMin = Math.max(START_HOUR * 60, Math.min(END_HOUR * 60 - 60, snapped));
                  onCreate(day, minutesToTime(startMin), minutesToTime(startMin + 60));
                }}
              >
                {isDragTarget && draggingId !== null && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                    <div className="bg-primary text-primary-foreground text-xs px-2 py-1 rounded-full shadow font-medium">Перенести сюда</div>
                  </div>
                )}
                {allDayTasks.map((task, idx) => (
                  <TaskChip key={task.id} task={task} category={task.categoryId != null ? categoryMap.get(task.categoryId) : undefined} style={{ top: 4 + idx * 26, height: 22, left: 4, right: 4, position: "absolute" }}
                    isDragging={draggingId === task.id} onClick={() => onEdit(task)} onComplete={onComplete} onDelete={onDelete} onDragStart={() => onDragStart(task)} onDragEnd={onDragEnd} compact />
                ))}
                {timedTasks.map(task => {
                  const sm = timeToMinutes(task.startTime!);
                  const em = timeToMinutes(task.endTime!);
                  const top = Math.max(0, ((sm - START_HOUR * 60) / (TOTAL_HOURS * 60))) * TOTAL_HOURS * HOUR_HEIGHT;
                  const height = Math.max(22, ((em - sm) / (TOTAL_HOURS * 60)) * TOTAL_HOURS * HOUR_HEIGHT);
                  return (
                    <TaskChip key={task.id} task={task} category={task.categoryId != null ? categoryMap.get(task.categoryId) : undefined} style={{ top, height, left: 4, right: 4, position: "absolute" }}
                      isDragging={draggingId === task.id} onClick={() => onEdit(task)} onComplete={onComplete} onDelete={onDelete} onDragStart={() => onDragStart(task)} onDragEnd={onDragEnd} />
                  );
                })}
                {isToday(day) && <CurrentTimeLine />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── MONTH VIEW ──────────────────────────────────────────────────────────────
function MonthView({ currentDate, showWeekends, draggingId, dragOverDay, categoryMap, onEdit, onCreate, onComplete, onDelete, onDragStart, onDragEnd, onDragOver, onDragLeave, onDrop, getTasksForDay }: SharedDragProps & { currentDate: Date; showWeekends: boolean }) {
  const firstDay = startOfMonth(currentDate);
  // Mon-based offset: Mon=0 ... Sun=6
  const rawOffset = getDay(firstDay); // Sun=0
  const offset = rawOffset === 0 ? 6 : rawOffset - 1;
  const daysInMonth = getDaysInMonth(currentDate);
  const dayNames = showWeekends ? ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"] : ["Пн", "Вт", "Ср", "Чт", "Пт"];
  const cols = showWeekends ? 7 : 5;

  const cells: (Date | null)[] = [];
  const effectiveOffset = showWeekends ? offset : Math.min(offset, 4);
  for (let i = 0; i < effectiveOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const day = addDays(firstDay, d - 1);
    const dow = getDay(day); // 0=Sun, 6=Sat
    if (!showWeekends && (dow === 0 || dow === 6)) continue;
    cells.push(day);
  }
  while (cells.length % cols !== 0) cells.push(null);

  return (
    <div className="flex-1 overflow-auto p-2">
      <div className="grid gap-px bg-border rounded-lg overflow-hidden" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {dayNames.map(n => (
          <div key={n} className="bg-card text-center text-xs font-semibold text-muted-foreground py-2 uppercase tracking-wide">{n}</div>
        ))}
        {cells.map((day, i) => {
          if (!day) return <div key={`empty-${i}`} className="bg-muted/20 min-h-[100px]" />;
          const dayKey = format(day, "yyyy-MM-dd");
          const dayTasks = getTasksForDay(day);
          const isDragTarget = dragOverDay === dayKey;
          const isNow = isToday(day);
          return (
            <div key={dayKey}
              className={cn("bg-card min-h-[100px] p-1.5 transition-colors cursor-pointer", isNow && "bg-primary/5", isDragTarget && "bg-primary/10 ring-2 ring-inset ring-primary/40")}
              onDragOver={e => onDragOver(e, dayKey)} onDragLeave={onDragLeave} onDrop={e => onDrop(e, day)}
              onClick={(e) => {
                if (!onCreate) return;
                if ((e.target as HTMLElement).closest("[data-task-chip]")) return;
                onCreate(day);
              }}
            >
              <div className={cn("w-6 h-6 flex items-center justify-center rounded-full text-sm font-semibold mb-1", isNow ? "bg-primary text-primary-foreground" : "text-foreground")}>{format(day, "d")}</div>
              <div className="space-y-0.5">
                {dayTasks.slice(0, 3).map(task => (
                  <TaskChip key={task.id} task={task} category={task.categoryId != null ? categoryMap.get(task.categoryId) : undefined} style={{}} compact
                    isDragging={draggingId === task.id} onClick={() => onEdit(task)} onComplete={onComplete} onDelete={onDelete} onDragStart={() => onDragStart(task)} onDragEnd={onDragEnd} />
                ))}
                {dayTasks.length > 3 && <div className="text-[10px] text-muted-foreground pl-1">+{dayTasks.length - 3} ещё</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── YEAR VIEW ───────────────────────────────────────────────────────────────
function YearView({ currentDate, tasks, onEdit, onMonthClick }: { currentDate: Date; tasks: Task[]; onEdit: (t: Task) => void; onMonthClick: (d: Date) => void }) {
  const year = getYear(currentDate);
  const months = Array.from({ length: 12 }, (_, i) => new Date(year, i, 1));

  return (
    <div className="flex-1 overflow-auto p-4">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
        {months.map(month => {
          const firstDay = startOfMonth(month);
          const daysInMonth = getDaysInMonth(month);
          const rawOffset = getDay(firstDay);
          const offset = rawOffset === 0 ? 6 : rawOffset - 1;
          const cells: (Date | null)[] = Array(offset).fill(null);
          for (let d = 1; d <= daysInMonth; d++) cells.push(addDays(firstDay, d - 1));
          while (cells.length % 7 !== 0) cells.push(null);
          const monthTasks = tasks.filter(t => { try { if (!t.dueDate) return false; const d = parseISO(t.dueDate); return getMonth(d) === getMonth(month) && getYear(d) === year; } catch { return false; } });

          return (
            <div key={month.toISOString()} className="border rounded-lg overflow-hidden bg-card">
              <button onClick={() => onMonthClick(month)} className="w-full text-center py-2 px-3 text-sm font-semibold capitalize hover:bg-muted/50 transition-colors border-b">
                {format(month, "LLLL", { locale: ru })}
                {monthTasks.length > 0 && <span className="ml-1.5 text-xs text-muted-foreground">({monthTasks.length})</span>}
              </button>
              <div className="p-1.5">
                <div className="grid grid-cols-7 mb-1">
                  {["Пн","Вт","Ср","Чт","Пт","Сб","Вс"].map(d => (
                    <div key={d} className="text-[9px] text-center text-muted-foreground font-medium">{d[0]}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-px">
                  {cells.map((day, i) => {
                    if (!day) return <div key={`e-${i}`} />;
                    const dayTasks = tasks.filter(t => { try { if (!t.dueDate) return false; return isSameDay(parseISO(t.dueDate), day); } catch { return false; } });
                    const isNow = isToday(day);
                    const topColor = dayTasks.length > 0 ? getTaskColor(dayTasks[0]) : "";
                    return (
                      <Tooltip key={day.toISOString()}>
                        <TooltipTrigger asChild>
                          <div className={cn("relative text-[10px] text-center leading-none w-5 h-5 flex flex-col items-center justify-center rounded cursor-pointer hover:bg-muted", isNow && "bg-primary/10 font-bold")}>
                            <span className={cn(isNow && "text-primary font-bold")}>{format(day, "d")}</span>
                            {dayTasks.length > 0 && <span className={cn("absolute bottom-0 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full", topColor.split(" ")[0])} />}
                          </div>
                        </TooltipTrigger>
                        {dayTasks.length > 0 && (
                          <TooltipContent side="top" className="max-w-[200px]">
                            <p className="font-semibold mb-1">{format(day, "d MMMM", { locale: ru })}</p>
                            {dayTasks.slice(0, 5).map(t => <p key={t.id} className="text-xs truncate">• {t.name}</p>)}
                            {dayTasks.length > 5 && <p className="text-xs text-muted-foreground">+{dayTasks.length - 5} ещё</p>}
                          </TooltipContent>
                        )}
                      </Tooltip>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── TASK CHIP ───────────────────────────────────────────────────────────────
function TaskChip({ task, category, style, isDragging, compact, onClick, onComplete, onDelete, onDragStart, onDragEnd }: {
  task: Task; category?: Category; style: React.CSSProperties; isDragging: boolean; compact?: boolean;
  onClick: () => void; onComplete?: (task: Task) => void; onDelete?: (task: Task) => void;
  onDragStart: () => void; onDragEnd: () => void;
}) {
  const height = typeof style.height === "number" ? style.height : 30;
  const isSmall = height < 36;
  const useCategoryColor = !!category;
  const chipStyle: React.CSSProperties = useCategoryColor
    ? { ...style, backgroundColor: category!.color, borderColor: category!.color, color: "#fff" }
    : style;

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const updateTask = useUpdateTask();
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(task.name);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingClick = () => {
    if (clickTimer.current) { clearTimeout(clickTimer.current); clickTimer.current = null; }
  };

  // Clear any pending single-click timer if the chip unmounts (view switch,
  // data refresh, drag rerender) so a stale onClick() can't open the editor.
  useEffect(() => cancelPendingClick, []);

  // Single click opens the full editor, but only after a short delay so a
  // double-click (inline rename) can cancel it first.
  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (editing) return;
    cancelPendingClick();
    clickTimer.current = setTimeout(() => { clickTimer.current = null; onClick(); }, 220);
  };
  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    cancelPendingClick();
    setNameDraft(task.name);
    setEditing(true);
  };
  const commitRename = () => {
    const next = nameDraft.trim();
    setEditing(false);
    if (!next || next === task.name) return;
    updateTask.mutate({ id: task.id, data: { name: next } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
        toast({ title: "Переименовано", description: `«${next}»` });
      },
      onError: () => toast({ title: "Ошибка", variant: "destructive" }),
    });
  };

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div data-task-chip draggable={!editing}
          onDragStart={e => { if (editing) { e.preventDefault(); return; } cancelPendingClick(); e.stopPropagation(); e.dataTransfer.effectAllowed = "move"; onDragStart(); }}
          onDragEnd={onDragEnd}
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
          className={cn("group relative rounded px-1.5 py-0.5 text-left text-[11px] font-medium border cursor-grab active:cursor-grabbing select-none hover:opacity-90 transition-all overflow-hidden",
            !useCategoryColor && getTaskColor(task), isDragging && "opacity-40 scale-95", compact && !editing ? "truncate" : "")}
          style={chipStyle}
        >
          {editing ? (
            <input
              autoFocus
              value={nameDraft}
              onChange={e => setNameDraft(e.target.value)}
              onClick={e => e.stopPropagation()}
              onMouseDown={e => e.stopPropagation()}
              onDoubleClick={e => e.stopPropagation()}
              onKeyDown={e => {
                e.stopPropagation();
                if (e.key === "Enter") { e.preventDefault(); commitRename(); }
                else if (e.key === "Escape") { e.preventDefault(); setEditing(false); }
              }}
              onBlur={commitRename}
              className="w-full bg-white/95 text-foreground rounded px-1 py-0.5 text-[11px] outline-none border border-white"
            />
          ) : (
            <>
              <p className="truncate leading-tight font-semibold pr-1">{task.name}</p>
              {!isSmall && task.startTime && task.endTime && <p className="text-[10px] opacity-80">{task.startTime}–{task.endTime}</p>}
              {!isSmall && height > 52 && <p className="text-[10px] opacity-70 truncate">{task.assignee}</p>}
            </>
          )}
          {!editing && (onComplete || onDelete) && (
            <div className="absolute top-0.5 right-0.5 flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
              {onComplete && (
                <button type="button" title="Отметить выполненной"
                  onMouseDown={e => e.stopPropagation()}
                  onClick={e => { e.stopPropagation(); cancelPendingClick(); onComplete(task); }}
                  className="w-4 h-4 flex items-center justify-center rounded bg-black/25 hover:bg-emerald-600 text-white">
                  <Check className="w-3 h-3" />
                </button>
              )}
              {onDelete && (
                <button type="button" title="Удалить"
                  onMouseDown={e => e.stopPropagation()}
                  onClick={e => { e.stopPropagation(); cancelPendingClick(); onDelete(task); }}
                  className="w-4 h-4 flex items-center justify-center rounded bg-black/25 hover:bg-red-600 text-white">
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-[220px]">
        <p className="font-semibold">{task.name}</p>
        <p className="text-xs opacity-80">{task.assignee}</p>
        {category && <p className="text-xs flex items-center gap-1"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: category.color }} />{category.name}</p>}
        {task.startTime && <p className="text-xs">{task.startTime}–{task.endTime}</p>}
        {task.description && <p className="text-xs mt-1">{task.description}</p>}
        <p className="text-xs opacity-60 italic mt-1">Двойной клик — переименовать • Перетащите для переноса</p>
      </TooltipContent>
    </Tooltip>
  );
}

// ─── CURRENT TIME LINE ───────────────────────────────────────────────────────
function CurrentTimeLine() {
  const now = new Date();
  const min = now.getHours() * 60 + now.getMinutes();
  if (min < START_HOUR * 60 || min > END_HOUR * 60) return null;
  const top = ((min - START_HOUR * 60) / (TOTAL_HOURS * 60)) * TOTAL_HOURS * HOUR_HEIGHT;
  return (
    <div className="absolute left-0 right-0 z-10 pointer-events-none" style={{ top }}>
      <div className="flex items-center">
        <div className="w-2 h-2 rounded-full bg-red-500 -ml-1 shrink-0" />
        <div className="flex-1 h-0.5 bg-red-500" />
      </div>
    </div>
  );
}

// ─── MAIN EXPORT ─────────────────────────────────────────────────────────────
export default function WeeklyCalendar({ tasks, categories, onEdit, onCreate, onComplete, onDelete }: CalendarProps) {
  const categoryMap = React.useMemo(() => {
    const m = new Map<number, Category>();
    (categories ?? []).forEach((c) => m.set(c.id, c));
    return m;
  }, [categories]);
  const [viewMode, setViewMode] = useState<ViewMode>("week");
  const [showWeekends, setShowWeekends] = useState(true);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);

  const dragTaskRef = useRef<Task | null>(null);
  const dropDataRef = useRef<{ startTime?: string; endTime?: string } | null>(null);

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const updateTask = useUpdateTask();

  const navigate = (dir: 1 | -1) => {
    setCurrentDate(d =>
      viewMode === "week" ? (dir === 1 ? addWeeks(d, 1) : subWeeks(d, 1))
      : viewMode === "month" ? (dir === 1 ? addMonths(d, 1) : subMonths(d, 1))
      : (dir === 1 ? addYears(d, 1) : subYears(d, 1))
    );
  };

  const label = (() => {
    if (viewMode === "week") {
      const ws = startOfWeek(currentDate, { weekStartsOn: 1 });
      const we = endOfWeek(currentDate, { weekStartsOn: 1 });
      const sm = format(ws, "LLL", { locale: ru }), em = format(we, "LLL", { locale: ru });
      const sy = format(ws, "yyyy"), ey = format(we, "yyyy");
      if (sy !== ey) return `${format(ws, "d LLL yyyy", { locale: ru })} – ${format(we, "d LLL yyyy", { locale: ru })}`;
      if (sm !== em) return `${format(ws, "d LLL", { locale: ru })} – ${format(we, "d LLL yyyy", { locale: ru })}`;
      return `${format(ws, "d", { locale: ru })} – ${format(we, "d LLL yyyy", { locale: ru })}`;
    }
    if (viewMode === "month") return format(currentDate, "LLLL yyyy", { locale: ru });
    return `${format(currentDate, "yyyy")} год`;
  })();

  const getTasksForDay = useCallback((day: Date) =>
    tasks.filter(t => { try { if (!t.dueDate) return false; return isSameDay(parseISO(t.dueDate), day); } catch { return false; } }),
  [tasks]);

  const handleDragStart = (task: Task) => { dragTaskRef.current = task; setDraggingId(task.id); dropDataRef.current = null; };
  const handleDragEnd = () => { dragTaskRef.current = null; setDraggingId(null); setDragOverDay(null); dropDataRef.current = null; };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, dayKey: string) => {
    e.preventDefault();
    setDragOverDay(dayKey);
    const task = dragTaskRef.current;
    if (task?.startTime && task?.endTime) {
      const rect = e.currentTarget.getBoundingClientRect();
      const fraction = Math.max(0, Math.min(1, (e.clientY - rect.top) / (TOTAL_HOURS * HOUR_HEIGHT)));
      const rawMin = START_HOUR * 60 + fraction * TOTAL_HOURS * 60;
      const snapped = Math.round(rawMin / 15) * 15;
      const dur = timeToMinutes(task.endTime) - timeToMinutes(task.startTime);
      const startMin = Math.max(START_HOUR * 60, Math.min(END_HOUR * 60 - dur, snapped));
      dropDataRef.current = { startTime: minutesToTime(startMin), endTime: minutesToTime(startMin + dur) };
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, targetDay: Date) => {
    e.preventDefault();
    setDragOverDay(null);
    const task = dragTaskRef.current;
    if (!task) return;
    const newDate = format(targetDay, "yyyy-MM-dd");
    const drop = dropDataRef.current;
    const updates: Record<string, string> = { dueDate: newDate };
    if (drop?.startTime && drop?.endTime && task.startTime) { updates.startTime = drop.startTime; updates.endTime = drop.endTime; }
    const noChange = newDate === task.dueDate && (!drop?.startTime || drop.startTime === task.startTime);
    if (noChange) { handleDragEnd(); return; }
    updateTask.mutate({ id: task.id, data: updates }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
        const dateStr = newDate !== task.dueDate ? ` → ${format(targetDay, "d MMMM", { locale: ru })}` : "";
        const timeStr = drop?.startTime && drop.startTime !== task.startTime ? ` ${drop.startTime}–${drop.endTime}` : "";
        toast({ title: "Перенесено", description: `«${task.name}»${dateStr}${timeStr}` });
      },
      onError: () => toast({ title: "Ошибка", variant: "destructive" }),
    });
    handleDragEnd();
  };

  const dragProps: SharedDragProps = {
    draggingId, dragOverDay, categoryMap, onEdit, onCreate, onComplete, onDelete,
    onDragStart: handleDragStart, onDragEnd: handleDragEnd,
    onDragOver: handleDragOver, onDragLeave: () => setDragOverDay(null),
    onDrop: handleDrop, getTasksForDay,
  };

  return (
    <div className="flex flex-col flex-1 overflow-hidden rounded-b-xl">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b bg-card shrink-0">
        <Button variant="outline" size="sm" onClick={() => setCurrentDate(new Date())}>Сегодня</Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => navigate(-1)}><ChevronLeft className="w-4 h-4" /></Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => navigate(1)}><ChevronRight className="w-4 h-4" /></Button>
        <span className="font-semibold capitalize">{label}</span>
        <div className="ml-auto flex items-center gap-2">
          <div className="flex rounded-md border overflow-hidden text-sm shadow-sm">
            {(["week", "month", "year"] as ViewMode[]).map(m => (
              <button key={m} onClick={() => setViewMode(m)}
                className={cn("px-3 py-1 border-r last:border-r-0 transition-colors",
                  viewMode === m ? "bg-primary text-primary-foreground" : "hover:bg-muted bg-card")}>
                {m === "week" ? "Неделя" : m === "month" ? "Месяц" : "Год"}
              </button>
            ))}
          </div>
          {viewMode !== "year" && (
            <Button variant={showWeekends ? "secondary" : "outline"} size="sm" onClick={() => setShowWeekends(v => !v)}>
              {showWeekends ? "С выходными" : "Без выходных"}
            </Button>
          )}
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-1 border-b bg-muted/20 text-[11px] text-muted-foreground shrink-0">
        {[["bg-red-500","Просрочено"],["bg-orange-400","Сегодня"],["bg-amber-400","1–2 дня"],["bg-purple-500","Высокий приоритет"],["bg-blue-400","Обычные"],["bg-emerald-400","Низкий приоритет"]].map(([c,l])=>(
          <span key={l} className="flex items-center gap-1"><span className={cn("w-2 h-2 rounded-full inline-block",c)}/>{l}</span>
        ))}
      </div>

      {/* Views */}
      {viewMode === "week" && <WeekView {...dragProps} currentDate={currentDate} showWeekends={showWeekends} tasks={tasks} />}
      {viewMode === "month" && <MonthView {...dragProps} currentDate={currentDate} showWeekends={showWeekends} />}
      {viewMode === "year" && <YearView currentDate={currentDate} tasks={tasks} onEdit={onEdit} onMonthClick={d => { setCurrentDate(d); setViewMode("month"); }} />}
    </div>
  );
}
