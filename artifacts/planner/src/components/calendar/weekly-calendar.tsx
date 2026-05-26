import React, { useState, useRef } from "react";
import { Task, useUpdateTask, getListTasksQueryKey, getGetStatsQueryKey } from "@workspace/api-client-react";
import {
  startOfWeek,
  endOfWeek,
  addDays,
  addWeeks,
  subWeeks,
  format,
  isSameDay,
  isToday,
  parseISO,
} from "date-fns";
import { ru } from "date-fns/locale";
import { ChevronLeft, ChevronRight, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

interface WeeklyCalendarProps {
  tasks: Task[];
  onEdit: (task: Task) => void;
}

const HOUR_HEIGHT = 56;
const START_HOUR = 7;
const END_HOUR = 21;
const TOTAL_HOURS = END_HOUR - START_HOUR;

const ASSIGNEE_COLORS = [
  "bg-blue-400/90 border-blue-500 text-white",
  "bg-violet-400/90 border-violet-500 text-white",
  "bg-rose-400/90 border-rose-500 text-white",
  "bg-amber-400/90 border-amber-600 text-white",
  "bg-emerald-400/90 border-emerald-500 text-white",
  "bg-cyan-400/90 border-cyan-500 text-white",
  "bg-pink-400/90 border-pink-500 text-white",
  "bg-indigo-400/90 border-indigo-500 text-white",
];

function getAssigneeColor(assignee: string, colorMap: Map<string, string>): string {
  if (!colorMap.has(assignee)) {
    const idx = colorMap.size % ASSIGNEE_COLORS.length;
    colorMap.set(assignee, ASSIGNEE_COLORS[idx]);
  }
  return colorMap.get(assignee)!;
}

function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function minutesToFraction(minutes: number): number {
  const startMinutes = START_HOUR * 60;
  return (minutes - startMinutes) / (TOTAL_HOURS * 60);
}

export default function WeeklyCalendar({ tasks, onEdit }: WeeklyCalendarProps) {
  const [currentWeekStart, setCurrentWeekStart] = useState(() =>
    startOfWeek(new Date(), { weekStartsOn: 1 })
  );
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const updateTask = useUpdateTask();
  const dragTaskRef = useRef<Task | null>(null);

  const assigneeColors = new Map<string, string>();
  tasks.forEach((t) => getAssigneeColor(t.assignee, assigneeColors));

  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(currentWeekStart, i));
  const weekEnd = endOfWeek(currentWeekStart, { weekStartsOn: 1 });

  const goToday = () => setCurrentWeekStart(startOfWeek(new Date(), { weekStartsOn: 1 }));
  const prevWeek = () => setCurrentWeekStart((d) => subWeeks(d, 1));
  const nextWeek = () => setCurrentWeekStart((d) => addWeeks(d, 1));

  const hours = Array.from({ length: TOTAL_HOURS }, (_, i) => START_HOUR + i);

  const getTasksForDay = (day: Date) =>
    tasks.filter((t) => {
      try {
        return isSameDay(parseISO(t.dueDate), day);
      } catch {
        return false;
      }
    });

  const isCurrentWeek = isSameDay(
    currentWeekStart,
    startOfWeek(new Date(), { weekStartsOn: 1 })
  );

  const weekLabel = (() => {
    const startMonth = format(currentWeekStart, "LLL", { locale: ru });
    const endMonth = format(weekEnd, "LLL", { locale: ru });
    const startYear = format(currentWeekStart, "yyyy");
    const endYear = format(weekEnd, "yyyy");
    if (startYear !== endYear) {
      return `${format(currentWeekStart, "d LLL yyyy", { locale: ru })} – ${format(weekEnd, "d LLL yyyy", { locale: ru })}`;
    }
    if (startMonth !== endMonth) {
      return `${format(currentWeekStart, "d LLL", { locale: ru })} – ${format(weekEnd, "d LLL yyyy", { locale: ru })}`;
    }
    return `${format(currentWeekStart, "d", { locale: ru })} – ${format(weekEnd, "d LLL yyyy", { locale: ru })}`;
  })();

  // Drag handlers
  const handleDragStart = (task: Task) => {
    dragTaskRef.current = task;
    setDraggingId(task.id);
  };

  const handleDragEnd = () => {
    dragTaskRef.current = null;
    setDraggingId(null);
    setDragOverDay(null);
  };

  const handleDragOver = (e: React.DragEvent, dayKey: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragOverDay(dayKey);
  };

  const handleDragLeave = () => {
    setDragOverDay(null);
  };

  const handleDrop = (e: React.DragEvent, targetDay: Date) => {
    e.preventDefault();
    setDragOverDay(null);
    const task = dragTaskRef.current;
    if (!task) return;

    const newDate = format(targetDay, "yyyy-MM-dd");
    if (newDate === task.dueDate) return;

    updateTask.mutate(
      { id: task.id, data: { dueDate: newDate } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
          toast({
            title: "Задача перенесена",
            description: `«${task.name}» → ${format(targetDay, "d MMMM", { locale: ru })}`,
          });
        },
        onError: () => {
          toast({ title: "Ошибка переноса", variant: "destructive" });
        },
      }
    );
    setDraggingId(null);
    dragTaskRef.current = null;
  };

  return (
    <div className="flex flex-col h-full rounded-xl border bg-card overflow-hidden">
      {/* Header controls */}
      <div className="flex items-center gap-3 px-4 py-3 border-b bg-card z-10">
        <Button variant="outline" size="sm" onClick={goToday}>
          Сегодня
        </Button>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={prevWeek}>
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={nextWeek}>
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
        <span className="font-semibold text-base capitalize">{weekLabel}</span>
        <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          <CalendarDays className="w-4 h-4" />
          <span>Перетащите задачу на другой день для переноса</span>
        </div>
      </div>

      {/* Day headers */}
      <div className="grid border-b" style={{ gridTemplateColumns: "56px repeat(7, 1fr)" }}>
        <div className="border-r" />
        {weekDays.map((day) => {
          const dayTasks = getTasksForDay(day);
          const isNow = isToday(day);
          return (
            <div
              key={day.toISOString()}
              className={cn(
                "py-2 px-1 text-center border-r last:border-r-0",
                isNow && "bg-primary/5"
              )}
            >
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {format(day, "EEE", { locale: ru })}
              </div>
              <div
                className={cn(
                  "text-xl font-bold leading-tight mt-0.5 w-9 h-9 flex items-center justify-center mx-auto rounded-full",
                  isNow ? "bg-primary text-primary-foreground" : "text-foreground"
                )}
              >
                {format(day, "d")}
              </div>
              {dayTasks.length > 0 && (
                <div className="text-[10px] text-muted-foreground mt-0.5">
                  {dayTasks.length} зад.
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Time grid + events */}
      <div className="flex-1 overflow-y-auto">
        <div className="relative grid" style={{ gridTemplateColumns: "56px repeat(7, 1fr)" }}>
          {/* Hour lines + labels */}
          <div className="col-span-8 absolute inset-0 pointer-events-none">
            {hours.map((hour) => (
              <div
                key={hour}
                className="absolute w-full border-t border-border/50"
                style={{ top: (hour - START_HOUR) * HOUR_HEIGHT }}
              />
            ))}
          </div>

          {/* Time labels column */}
          <div className="relative" style={{ height: TOTAL_HOURS * HOUR_HEIGHT }}>
            {hours.map((hour) => (
              <div
                key={hour}
                className="absolute right-2 text-[11px] text-muted-foreground leading-none"
                style={{ top: (hour - START_HOUR) * HOUR_HEIGHT - 7 }}
              >
                {`${hour}:00`}
              </div>
            ))}
          </div>

          {/* Day columns */}
          {weekDays.map((day) => {
            const dayKey = format(day, "yyyy-MM-dd");
            const dayTasks = getTasksForDay(day);
            const isNow = isToday(day);
            const isDragTarget = dragOverDay === dayKey;

            const timedTasks = dayTasks.filter((t) => t.startTime && t.endTime);
            const allDayTasks = dayTasks.filter((t) => !t.startTime || !t.endTime);

            return (
              <div
                key={day.toISOString()}
                className={cn(
                  "relative border-r last:border-r-0 transition-colors duration-150",
                  isNow && "bg-primary/[0.03]",
                  isDragTarget && "bg-primary/10 ring-2 ring-inset ring-primary/40"
                )}
                style={{ height: TOTAL_HOURS * HOUR_HEIGHT }}
                onDragOver={(e) => handleDragOver(e, dayKey)}
                onDragLeave={handleDragLeave}
                onDrop={(e) => handleDrop(e, day)}
              >
                {/* Drop hint */}
                {isDragTarget && draggingId !== null && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                    <div className="bg-primary text-primary-foreground text-xs px-3 py-1.5 rounded-full shadow-lg font-medium">
                      Перенести сюда
                    </div>
                  </div>
                )}

                {/* All-day tasks stacked at top */}
                {allDayTasks.map((task, idx) => (
                  <AllDayCard
                    key={task.id}
                    task={task}
                    colorClass={getAssigneeColor(task.assignee, assigneeColors)}
                    index={idx}
                    isDragging={draggingId === task.id}
                    onClick={() => onEdit(task)}
                    onDragStart={() => handleDragStart(task)}
                    onDragEnd={handleDragEnd}
                  />
                ))}

                {/* Timed tasks positioned in grid */}
                {timedTasks.map((task) => {
                  const startMin = timeToMinutes(task.startTime!);
                  const endMin = timeToMinutes(task.endTime!);
                  const topFrac = minutesToFraction(startMin);
                  const heightFrac = (endMin - startMin) / (TOTAL_HOURS * 60);
                  const top = Math.max(0, topFrac * TOTAL_HOURS * HOUR_HEIGHT);
                  const height = Math.max(22, heightFrac * TOTAL_HOURS * HOUR_HEIGHT);

                  return (
                    <TimedCard
                      key={task.id}
                      task={task}
                      colorClass={getAssigneeColor(task.assignee, assigneeColors)}
                      top={top}
                      height={height}
                      isDragging={draggingId === task.id}
                      onClick={() => onEdit(task)}
                      onDragStart={() => handleDragStart(task)}
                      onDragEnd={handleDragEnd}
                    />
                  );
                })}

                {/* Current time indicator */}
                {isNow && <CurrentTimeIndicator />}
              </div>
            );
          })}
        </div>
      </div>

      {/* Legend */}
      {assigneeColors.size > 0 && (
        <div className="border-t px-4 py-2 flex flex-wrap gap-3">
          {Array.from(assigneeColors.entries()).map(([assignee, colorClass]) => (
            <div key={assignee} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <div className={cn("w-2.5 h-2.5 rounded-full border", colorClass)} />
              <span>{assignee}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AllDayCard({
  task,
  colorClass,
  index,
  isDragging,
  onClick,
  onDragStart,
  onDragEnd,
}: {
  task: Task;
  colorClass: string;
  index: number;
  isDragging: boolean;
  onClick: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const top = 4 + index * 26;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          onClick={onClick}
          className={cn(
            "absolute left-1 right-1 rounded px-1.5 py-0.5 text-left text-[11px] font-medium border cursor-grab active:cursor-grabbing truncate leading-tight hover:opacity-90 transition-all select-none",
            colorClass,
            isDragging && "opacity-40 scale-95"
          )}
          style={{ top, height: 22 }}
        >
          {task.name}
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-[220px]">
        <p className="font-semibold">{task.name}</p>
        <p className="text-xs opacity-80">{task.assignee}</p>
        {task.description && <p className="text-xs mt-1">{task.description}</p>}
        <p className="text-xs mt-1 opacity-70">Срок: {task.dueDate}</p>
        <p className="text-xs opacity-60 italic mt-0.5">Перетащите для переноса • Нажмите для редактирования</p>
      </TooltipContent>
    </Tooltip>
  );
}

function TimedCard({
  task,
  colorClass,
  top,
  height,
  isDragging,
  onClick,
  onDragStart,
  onDragEnd,
}: {
  task: Task;
  colorClass: string;
  top: number;
  height: number;
  isDragging: boolean;
  onClick: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const isCompact = height < 40;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          onClick={onClick}
          className={cn(
            "absolute left-1 right-1 rounded px-1.5 py-1 text-left border cursor-grab active:cursor-grabbing hover:opacity-90 transition-all overflow-hidden select-none",
            colorClass,
            isDragging && "opacity-40 scale-95"
          )}
          style={{ top, height }}
        >
          <p className="text-[11px] font-semibold leading-tight truncate">{task.name}</p>
          {!isCompact && (
            <p className="text-[10px] opacity-80 leading-tight truncate mt-0.5">
              {task.startTime} – {task.endTime}
            </p>
          )}
          {!isCompact && height > 55 && (
            <p className="text-[10px] opacity-70 leading-tight truncate">{task.assignee}</p>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-[220px]">
        <p className="font-semibold">{task.name}</p>
        <p className="text-xs opacity-80">{task.assignee}</p>
        <p className="text-xs mt-0.5">
          {task.startTime} – {task.endTime}
        </p>
        {task.description && <p className="text-xs mt-1">{task.description}</p>}
        <p className="text-xs opacity-60 italic mt-1">Перетащите для переноса • Нажмите для редактирования</p>
      </TooltipContent>
    </Tooltip>
  );
}

function CurrentTimeIndicator() {
  const now = new Date();
  const totalMin = now.getHours() * 60 + now.getMinutes();
  const startMin = START_HOUR * 60;
  const endMin = END_HOUR * 60;
  if (totalMin < startMin || totalMin > endMin) return null;
  const top = ((totalMin - startMin) / (TOTAL_HOURS * 60)) * TOTAL_HOURS * HOUR_HEIGHT;

  return (
    <div className="absolute left-0 right-0 z-10 pointer-events-none" style={{ top }}>
      <div className="flex items-center">
        <div className="w-2 h-2 rounded-full bg-red-500 -ml-1 flex-shrink-0" />
        <div className="flex-1 h-[2px] bg-red-500" />
      </div>
    </div>
  );
}
