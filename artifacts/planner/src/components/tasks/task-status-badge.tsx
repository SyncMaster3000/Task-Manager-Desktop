import React from "react";
import { Badge } from "@/components/ui/badge";
import { isToday, isTomorrow, isPast, parseISO } from "date-fns";
import { Task } from "@workspace/api-client-react";

export default function TaskStatusBadge({ task }: { task: Task }) {
  if (task.completed) {
    return <Badge variant="outline" className="bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-900/30 dark:text-green-400 border-green-200 dark:border-green-800">Выполнено</Badge>;
  }

  if (!task.dueDate) {
    return <Badge variant="outline" className="bg-slate-100 text-slate-700 hover:bg-slate-100 dark:bg-slate-800/40 dark:text-slate-300 border-slate-200 dark:border-slate-700">Без срока</Badge>;
  }

  const dueDate = parseISO(task.dueDate);

  if (isPast(dueDate) && !isToday(dueDate)) {
    return <Badge variant="outline" className="bg-red-100 text-red-800 hover:bg-red-100 dark:bg-red-900/30 dark:text-red-400 border-red-200 dark:border-red-800">Просрочено</Badge>;
  }

  if (isToday(dueDate)) {
    return (
      <Badge variant="outline" className="bg-red-100 text-red-800 hover:bg-red-100 dark:bg-red-900/30 dark:text-red-400 border-red-200 dark:border-red-800 relative">
        <span className="absolute -top-1 -right-1 flex h-3 w-3">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
        </span>
        Сегодня
      </Badge>
    );
  }

  if (isTomorrow(dueDate)) {
    return <Badge variant="outline" className="bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-900/30 dark:text-amber-400 border-amber-200 dark:border-amber-800">Завтра</Badge>;
  }

  return <Badge variant="outline" className="bg-blue-100 text-blue-800 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-400 border-blue-200 dark:border-blue-800">В работе</Badge>;
}
