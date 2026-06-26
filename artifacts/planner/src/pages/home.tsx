import React, { useState, useEffect } from "react";
import { useListTasks, useGetStats, getListTasksQueryKey, getGetStatsQueryKey, useDeleteTask, useReopenTask, useListCategories, getListCategoriesQueryKey, Task } from "@workspace/api-client-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ListTodo, CheckCircle2, Clock, Moon, Sun, Download, Upload, FileBarChart, Plus, CalendarDays, Tag, GraduationCap, Hourglass } from "lucide-react";
import { useTheme } from "@/hooks/use-theme";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { useQueryClient } from "@tanstack/react-query";

import TaskTable from "@/components/tasks/task-table";
import TaskFormModal, { type TaskPrefill } from "@/components/tasks/task-form-modal";
import TaskCompleteModal from "@/components/tasks/task-complete-modal";
import ImportModal from "@/components/tasks/import-modal";
import ReportsModal from "@/components/reports/reports-modal";
import CategoriesModal from "@/components/categories/categories-modal";
import ScheduleImportModal from "@/components/schedule/schedule-import-modal";
import WeeklyCalendar from "@/components/calendar/weekly-calendar";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import calmBg from "@/assets/calm-bg.jpg";

type MainTab = "list" | "calendar" | "longterm";
type ListTab = "all" | "active" | "completed";

export default function Home() {
  const [mainTab, setMainTab] = useState<MainTab>("list");
  const [activeTab, setActiveTab] = useState<ListTab>("active");
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Modals state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isCompleteOpen, setIsCompleteOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isReportsOpen, setIsReportsOpen] = useState(false);
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(false);
  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
  
  // Selected task state
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);
  const [formPrefill, setFormPrefill] = useState<TaskPrefill | null>(null);

  const { data: categories } = useListCategories({ query: { queryKey: getListCategoriesQueryKey() } });

  const { data: stats } = useGetStats();
  const { data: tasks, isLoading } = useListTasks(
    { status: activeTab, scope: "regular" },
    { query: { queryKey: getListTasksQueryKey({ status: activeTab, scope: "regular" }) } }
  );

  // Always fetch active tasks for calendar view (regular only)
  const { data: activeTasks } = useListTasks(
    { status: "active", scope: "regular" },
    { query: { queryKey: getListTasksQueryKey({ status: "active", scope: "regular" }) } }
  );

  // Long-term tasks
  const { data: longTermTasks, isLoading: isLongTermLoading } = useListTasks(
    { status: "all", scope: "longterm" },
    { query: { queryKey: getListTasksQueryKey({ status: "all", scope: "longterm" }) } }
  );

  const deleteTask = useDeleteTask();
  const reopenTask = useReopenTask();
  
  useEffect(() => {
    const lastBackup = localStorage.getItem("lastBackup");
    if (!lastBackup || (Date.now() - new Date(lastBackup).getTime()) > 7 * 24 * 60 * 60 * 1000) {
      toast({
        title: "Напоминание о резервной копии",
        description: "Вы не делали резервную копию более 7 дней. Рекомендуем сохранить данные.",
        duration: 8000,
      });
    }

    if (stats && (stats.dueToday > 0 || stats.dueTomorrow > 0)) {
      toast({
        title: "Задачи на ближайшие дни",
        description: `Сегодня: ${stats.dueToday} | Завтра: ${stats.dueTomorrow}`,
        duration: 8000,
      });
    }
  }, [stats]);

  const handleExportBackup = async () => {
    try {
      const response = await fetch('/api/tasks');
      const allTasks = await response.json();
      
      const blob = new Blob([JSON.stringify({ tasks: allTasks }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `planner-backup-${format(new Date(), 'yyyy-MM-dd')}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      
      localStorage.setItem("lastBackup", new Date().toISOString());
      toast({ title: "Резервная копия создана" });
    } catch (e) {
      toast({ title: "Ошибка", description: "Не удалось создать копию", variant: "destructive" });
    }
  };

  const handleEdit = (task: Task) => {
    setSelectedTask(task);
    setFormPrefill(null);
    setIsFormOpen(true);
  };

  const handleCreateFromCalendar = (date: Date, startTime?: string, endTime?: string) => {
    setSelectedTask(null);
    setFormPrefill({ dueDate: date, startTime, endTime });
    setIsFormOpen(true);
  };

  const handleComplete = (task: Task) => {
    setSelectedTask(task);
    setIsCompleteOpen(true);
  };

  const handleDelete = () => {
    if (taskToDelete) {
      deleteTask.mutate({ id: taskToDelete.id }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
          toast({ title: "Задача удалена" });
          setTaskToDelete(null);
        }
      });
    }
  };

  const handleDuplicate = (task: Task) => {
    setSelectedTask(null);
    setFormPrefill({
      name: `${task.name} (копия)`,
      description: task.description ?? undefined,
      assignee: task.assignee,
      dueDate: task.dueDate ? new Date(task.dueDate) : undefined,
      startTime: task.startTime ?? undefined,
      endTime: task.endTime ?? undefined,
      priority: (task.priority as "low" | "medium" | "high") ?? undefined,
      categoryId: task.categoryId ?? null,
      longTerm: task.longTerm ?? false,
      recurrence: (task.recurrence as "none" | "daily" | "weekly" | "monthly" | "yearly") ?? "none",
    });
    setIsFormOpen(true);
  };

  const handleReopen = (task: Task) => {
    reopenTask.mutate({ id: task.id }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
        toast({ title: "Задача возвращена в работу" });
      }
    });
  };

  return (
    <div className="relative min-h-screen text-foreground flex flex-col">
      <div className="fixed inset-0 -z-10 bg-background" aria-hidden />
      <div
        className="fixed inset-0 -z-10 bg-cover bg-center opacity-30 dark:opacity-10 pointer-events-none"
        style={{ backgroundImage: `url(${calmBg})` }}
        aria-hidden
      />
      <header className="border-b bg-card">
        <div className="w-full px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-primary/10 p-2 rounded-lg text-primary">
              <ListTodo size={24} />
            </div>
            <div>
              <h1 className="text-2xl font-serif font-bold text-primary tracking-tight">Планировщик</h1>
              <p className="text-xs text-muted-foreground italic tracking-wide">спокойно и по делу</p>
            </div>
          </div>
          
          <div className="flex items-center gap-6">
            <div className="hidden md:block text-sm text-muted-foreground font-medium uppercase tracking-wider">
              {format(new Date(), "d MMMM yyyy, EEEE", { locale: ru })}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleExportBackup}>
                <Download className="w-4 h-4 mr-2" /> Создать архив
              </Button>
              <Button variant="outline" size="sm" onClick={() => setIsImportOpen(true)}>
                <Upload className="w-4 h-4 mr-2" /> Импорт архива
              </Button>
              <Button variant="outline" size="sm" onClick={() => setIsScheduleOpen(true)}>
                <GraduationCap className="w-4 h-4 mr-2" /> Импорт расписания
              </Button>
              <Button variant="outline" size="sm" onClick={() => setIsCategoriesOpen(true)}>
                <Tag className="w-4 h-4 mr-2" /> Категории задач
              </Button>
              <Button variant="outline" size="sm" onClick={() => setIsReportsOpen(true)}>
                <FileBarChart className="w-4 h-4 mr-2" /> Отчёты
              </Button>
              <Button variant="ghost" size="icon" onClick={toggleTheme}>
                {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full px-6 py-6 flex flex-col">
        {/* Stats cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <Card className="cursor-pointer transition-all hover:border-primary/50">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <ListTodo className="w-4 h-4" /> Всего задач
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">{stats?.total || 0}</div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer transition-all border-l-4 border-l-blue-500 hover:shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <Clock className="w-4 h-4" /> В работе
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">{stats?.active || 0}</div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer transition-all border-l-4 border-l-green-500 hover:shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> Выполнено
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">{stats?.completed || 0}</div>
            </CardContent>
          </Card>
        </div>

        {/* Main tabs: List / Calendar */}
        <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as MainTab)} className="flex-1 flex flex-col">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
            <TabsList className="w-auto">
              <TabsTrigger value="list" className="flex items-center gap-2">
                <ListTodo className="w-4 h-4" /> Список
              </TabsTrigger>
              <TabsTrigger value="calendar" className="flex items-center gap-2">
                <CalendarDays className="w-4 h-4" /> Календарь
              </TabsTrigger>
              <TabsTrigger value="longterm" className="flex items-center gap-2">
                <Hourglass className="w-4 h-4" /> Долгосрочные
              </TabsTrigger>
            </TabsList>

            <Button onClick={() => { setSelectedTask(null); setFormPrefill(null); setIsFormOpen(true); }} className="w-full md:w-auto shadow-sm">
              <Plus className="w-4 h-4 mr-2" /> Новая задача
            </Button>
          </div>

          {/* List tab */}
          <TabsContent value="list" className="flex-1 mt-0">
            <div className="flex mb-4">
              <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as ListTab)}>
                <TabsList className="grid grid-cols-3 w-auto">
                  <TabsTrigger value="all">Все задачи</TabsTrigger>
                  <TabsTrigger value="active">В работе</TabsTrigger>
                  <TabsTrigger value="completed">Выполненные</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <TaskTable 
              tasks={tasks || []} 
              status={activeTab} 
              isLoading={isLoading}
              onEdit={handleEdit}
              onComplete={handleComplete}
              onDelete={setTaskToDelete}
              onReopen={handleReopen}
              onDuplicate={handleDuplicate}
            />
          </TabsContent>

          {/* Calendar tab */}
          <TabsContent value="calendar" className="flex-1 mt-0" style={{ minHeight: 600 }}>
            <WeeklyCalendar
              tasks={activeTasks || []}
              categories={categories || []}
              onEdit={handleEdit}
              onCreate={handleCreateFromCalendar}
              onComplete={handleComplete}
              onDelete={setTaskToDelete}
            />
          </TabsContent>

          {/* Long-term tab */}
          <TabsContent value="longterm" className="flex-1 mt-0">
            <TaskTable
              tasks={longTermTasks || []}
              status="all"
              isLoading={isLongTermLoading}
              onEdit={handleEdit}
              onComplete={handleComplete}
              onDelete={setTaskToDelete}
              onReopen={handleReopen}
              onDuplicate={handleDuplicate}
            />
          </TabsContent>
        </Tabs>
      </main>

      <TaskFormModal 
        isOpen={isFormOpen} 
        onClose={() => setIsFormOpen(false)} 
        task={selectedTask}
        prefill={formPrefill}
        onDuplicate={handleDuplicate}
      />

      <CategoriesModal
        isOpen={isCategoriesOpen}
        onClose={() => setIsCategoriesOpen(false)}
      />

      <ScheduleImportModal
        isOpen={isScheduleOpen}
        onClose={() => setIsScheduleOpen(false)}
      />
      
      <TaskCompleteModal 
        isOpen={isCompleteOpen} 
        onClose={() => setIsCompleteOpen(false)} 
        task={selectedTask} 
      />

      <ImportModal 
        isOpen={isImportOpen} 
        onClose={() => setIsImportOpen(false)} 
      />

      <ReportsModal 
        isOpen={isReportsOpen} 
        onClose={() => setIsReportsOpen(false)} 
      />

      <AlertDialog open={!!taskToDelete} onOpenChange={(open) => !open && setTaskToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить задачу?</AlertDialogTitle>
            <AlertDialogDescription>
              Вы уверены, что хотите удалить задачу "{taskToDelete?.name}"? Это действие нельзя отменить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700 text-white">
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
