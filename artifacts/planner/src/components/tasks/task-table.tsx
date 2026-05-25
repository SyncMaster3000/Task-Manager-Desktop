import React, { useState } from "react";
import { format, isToday, isTomorrow, isPast, parseISO } from "date-fns";
import { ru } from "date-fns/locale";
import { Task } from "@workspace/api-client-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Badge } from "@/components/ui/badge";
import { Check, Edit2, Trash2, Undo } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import TaskStatusBadge from "./task-status-badge";

interface TaskTableProps {
  tasks: Task[];
  status: "all" | "active" | "completed";
  onComplete: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  onReopen: (task: Task) => void;
  isLoading: boolean;
}

export default function TaskTable({ tasks, status, onComplete, onEdit, onDelete, onReopen, isLoading }: TaskTableProps) {
  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-64 text-muted-foreground">
        <span className="animate-pulse">Загрузка...</span>
      </div>
    );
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

  return (
    <div className="rounded-md border h-[calc(100vh-320px)] overflow-hidden flex flex-col bg-card">
      <ScrollArea className="flex-1">
        <Table>
          <TableHeader className="sticky top-0 bg-card z-10 shadow-sm">
            <TableRow>
              <TableHead className="w-12 text-center">#</TableHead>
              <TableHead className="min-w-[200px]">Задача</TableHead>
              <TableHead className="hidden md:table-cell w-48">Описание</TableHead>
              <TableHead className="w-32">Исполнитель</TableHead>
              <TableHead className="w-32">Срок</TableHead>
              <TableHead className="w-32 text-center">Статус</TableHead>
              {showCompletionNote && <TableHead className="hidden lg:table-cell min-w-[200px]">Информация о выполнении</TableHead>}
              <TableHead className="w-32 text-right">Действия</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tasks.map((task, index) => (
              <TableRow key={task.id} className="group transition-colors hover:bg-muted/50">
                <TableCell className="text-center font-medium text-muted-foreground">{index + 1}</TableCell>
                <TableCell className="font-medium">
                  <span className={task.completed ? "line-through text-muted-foreground" : ""}>
                    {task.name}
                  </span>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  {task.description ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div className="truncate max-w-[180px] text-sm text-muted-foreground cursor-help">
                          {task.description}
                        </div>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-[300px] break-words">
                        <p>{task.description}</p>
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    <span className="text-muted-foreground/50 text-sm">—</span>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-semibold">
                      {task.assignee.substring(0, 2).toUpperCase()}
                    </div>
                    <span className="text-sm truncate max-w-[80px]">{task.assignee}</span>
                  </div>
                </TableCell>
                <TableCell className="text-sm">
                  {format(parseISO(task.dueDate), "dd.MM.yyyy")}
                </TableCell>
                <TableCell className="text-center">
                  <TaskStatusBadge task={task} />
                </TableCell>
                {showCompletionNote && (
                  <TableCell className="hidden lg:table-cell text-sm text-muted-foreground">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div className="truncate max-w-[200px] cursor-help">
                          {task.completionNote || "—"}
                        </div>
                      </TooltipTrigger>
                      {task.completionNote && (
                        <TooltipContent className="max-w-[300px] break-words">
                          <p>{task.completionNote}</p>
                        </TooltipContent>
                      )}
                    </Tooltip>
                  </TableCell>
                )}
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    {!task.completed ? (
                      <>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-100 dark:hover:bg-green-900/30" onClick={() => onComplete(task)}>
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-blue-600 hover:text-blue-700 hover:bg-blue-100 dark:hover:bg-blue-900/30" onClick={() => onEdit(task)}>
                          <Edit2 className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-100 dark:hover:bg-red-900/30" onClick={() => onDelete(task)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </>
                    ) : (
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-amber-600 hover:text-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/30" onClick={() => onReopen(task)}>
                        <Undo className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollArea>
    </div>
  );
}
