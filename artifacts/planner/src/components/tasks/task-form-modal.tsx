import React, { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Dialog, DraggableDialogContent, DialogFooter } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { AutoResizeTextarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Task, useCreateTask, useUpdateTask, getListTasksQueryKey, getGetStatsQueryKey, useListCategories, useCreateCategory, getListCategoriesQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { format, addDays } from "date-fns";
import { CalendarIcon, Mic, MicOff, Loader2, Copy } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { cn } from "@/lib/utils";
import { ru } from "date-fns/locale";
import { useToast } from "@/hooks/use-toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type SpeechRecognitionEvent = { results: { [i: number]: { [j: number]: { transcript: string } } } };
type SpeechRecognitionErrorEvent = { error: string };
interface ISpeechRecognition {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEvent) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void;
}
declare global {
  interface Window {
    SpeechRecognition: new () => ISpeechRecognition;
    webkitSpeechRecognition: new () => ISpeechRecognition;
  }
}

const PRIORITY_OPTIONS = [
  { value: "high", label: "Высокий", color: "text-purple-600" },
  { value: "medium", label: "Средний", color: "text-blue-600" },
  { value: "low", label: "Низкий", color: "text-emerald-600" },
] as const;

const RECURRENCE_OPTIONS = [
  { value: "none", label: "Не повторять" },
  { value: "daily", label: "Ежедневно" },
  { value: "weekly", label: "Еженедельно" },
  { value: "monthly", label: "Ежемесячно" },
  { value: "yearly", label: "Ежегодно" },
] as const;

const formSchema = z.object({
  name: z.string().min(1, "Название обязательно"),
  description: z.string().optional(),
  assignee: z.string().optional(),
  longTerm: z.boolean().default(false),
  recurrence: z.enum(["none", "daily", "weekly", "monthly", "yearly"]).default("none"),
  dueDate: z.date().optional(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  categoryId: z.number().nullable().optional(),
}).refine((d) => d.longTerm || !!d.dueDate, { message: "Срок обязателен", path: ["dueDate"] });
type FormValues = z.infer<typeof formSchema>;
const LAST_ASSIGNEE_KEY = "planner:lastAssignee";
type VoiceField = "name" | "description" | "assignee";
type RecordingState = "idle" | "listening" | "processing";

export interface TaskPrefill {
  name?: string;
  description?: string;
  assignee?: string;
  dueDate?: Date;
  startTime?: string;
  endTime?: string;
  priority?: "low" | "medium" | "high";
  categoryId?: number | null;
  longTerm?: boolean;
  recurrence?: "none" | "daily" | "weekly" | "monthly" | "yearly";
}
interface Props { isOpen: boolean; onClose: () => void; task?: Task | null; prefill?: TaskPrefill | null; onDuplicate?: (task: Task) => void; }

const NEW_CAT_PALETTE = ["#ef4444", "#f59e0b", "#22c55e", "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899", "#64748b"];

export default function TaskFormModal({ isOpen, onClose, task, prefill, onDuplicate }: Props) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isEditing = !!task;

  const [recordingState, setRecordingState] = useState<RecordingState>("idle");
  const [activeVoiceField, setActiveVoiceField] = useState<VoiceField | null>(null);
  const recognitionRef = useRef<ISpeechRecognition | null>(null);
  const isElectron = typeof navigator !== "undefined" && /electron/i.test(navigator.userAgent);
  const speechSupported = !isElectron && typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

  const { data: categories } = useListCategories({ query: { enabled: isOpen, queryKey: getListCategoriesQueryKey() } });
  const createCategory = useCreateCategory();
  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "", description: "", assignee: "", longTerm: false, recurrence: "none", dueDate: addDays(new Date(), 1), startTime: "", endTime: "", priority: "medium", categoryId: null },
  });

  const longTerm = form.watch("longTerm");

  useEffect(() => {
    if (task) {
      form.reset({
        name: task.name, description: task.description || "", assignee: task.assignee || "",
        longTerm: task.longTerm ?? false,
        recurrence: (task.recurrence as "none" | "daily" | "weekly" | "monthly" | "yearly") ?? "none",
        dueDate: task.dueDate ? new Date(task.dueDate) : undefined,
        startTime: task.startTime || "", endTime: task.endTime || "",
        priority: (task.priority as "low" | "medium" | "high") || "medium",
        categoryId: task.categoryId ?? null,
      });
    } else {
      const lastAssignee = typeof window !== "undefined" ? localStorage.getItem(LAST_ASSIGNEE_KEY) ?? "" : "";
      form.reset({
        name: prefill?.name ?? "",
        description: prefill?.description ?? "",
        assignee: prefill?.assignee ?? lastAssignee,
        longTerm: prefill?.longTerm ?? false,
        recurrence: prefill?.recurrence ?? "none",
        dueDate: prefill?.dueDate ?? addDays(new Date(), 1),
        startTime: prefill?.startTime ?? "",
        endTime: prefill?.endTime ?? "",
        priority: prefill?.priority ?? "medium",
        categoryId: prefill?.categoryId ?? null,
      });
    }
    setShowNewCategory(false); setNewCategoryName("");
  }, [task, isOpen, prefill, form]);

  useEffect(() => { if (!isOpen) stopRecognition(); }, [isOpen]);

  const stopRecognition = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setRecordingState("idle");
    setActiveVoiceField(null);
  };

  const startVoiceInput = (field: VoiceField) => {
    if (!speechSupported) { toast({ title: "Голосовой ввод недоступен", description: "Используйте Chrome или Edge.", variant: "destructive" }); return; }
    if (recordingState === "listening" && activeVoiceField === field) { stopRecognition(); return; }
    stopRecognition();
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const r = new SR();
    r.lang = "ru-RU"; r.continuous = false; r.interimResults = false; r.maxAlternatives = 1;
    recognitionRef.current = r;
    setActiveVoiceField(field);
    setRecordingState("listening");
    r.onresult = (e) => {
      setRecordingState("processing");
      const t = e.results[0][0].transcript;
      const cur = form.getValues(field) || "";
      form.setValue(field, cur ? `${cur} ${t}` : t, { shouldValidate: true });
      toast({ title: "Распознано", description: `«${t}»` });
      setRecordingState("idle"); setActiveVoiceField(null);
    };
    r.onerror = (e) => {
      const msgs: Record<string, string> = { "no-speech": "Речь не обнаружена.", "not-allowed": "Нет доступа к микрофону.", "network": "Ошибка сети." };
      toast({ title: "Ошибка распознавания", description: msgs[e.error] || `Ошибка: ${e.error}`, variant: "destructive" });
      setRecordingState("idle"); setActiveVoiceField(null);
    };
    r.onend = () => { if (recordingState === "listening") { setRecordingState("idle"); setActiveVoiceField(null); } };
    r.start();
  };

  const createTask = useCreateTask();
  const updateTask = useUpdateTask();

  const handleAddCategory = () => {
    const name = newCategoryName.trim();
    if (!name) return;
    const color = NEW_CAT_PALETTE[Math.floor(Math.random() * NEW_CAT_PALETTE.length)];
    createCategory.mutate({ data: { name, color } }, {
      onSuccess: (cat) => {
        queryClient.invalidateQueries({ queryKey: getListCategoriesQueryKey() });
        form.setValue("categoryId", cat.id, { shouldValidate: true });
        setNewCategoryName(""); setShowNewCategory(false);
        toast({ title: "Категория создана", description: name });
      },
      onError: () => toast({ title: "Не удалось создать категорию", variant: "destructive" }),
    });
  };

  const onSubmit = (values: FormValues) => {
    stopRecognition();
    const assignee = values.assignee?.trim() ?? "";
    if (assignee && typeof window !== "undefined") localStorage.setItem(LAST_ASSIGNEE_KEY, assignee);
    const data = {
      name: values.name, description: values.description, assignee,
      dueDate: values.longTerm || !values.dueDate ? null : format(values.dueDate, "yyyy-MM-dd"),
      startTime: values.startTime || undefined, endTime: values.endTime || undefined,
      priority: values.priority,
      categoryId: values.categoryId ?? null,
      longTerm: values.longTerm,
      recurrence: values.longTerm ? "none" as const : values.recurrence,
    };
    if (isEditing) {
      updateTask.mutate({ id: task.id, data }, { onSuccess: () => { queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() }); queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() }); toast({ title: "Задача обновлена" }); onClose(); } });
    } else {
      createTask.mutate({ data }, { onSuccess: () => { queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() }); queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() }); toast({ title: "Задача создана" }); onClose(); } });
    }
  };

  const MicBtn = ({ field }: { field: VoiceField }) => {
    if (!speechSupported) return null;
    const isActive = activeVoiceField === field && recordingState === "listening";
    const isProc = activeVoiceField === field && recordingState === "processing";
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className={cn("h-8 w-8 shrink-0", isActive && "text-red-500 animate-pulse bg-red-50 dark:bg-red-950/30", isProc && "text-amber-500")}
            onClick={() => startVoiceInput(field)} disabled={isProc}>
            {isProc ? <Loader2 className="w-4 h-4 animate-spin" /> : isActive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{isActive ? "Остановить запись" : "Голосовой ввод"}</TooltipContent>
      </Tooltip>
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={open => { if (!open) { stopRecognition(); onClose(); } }}>
      <DraggableDialogContent
        title={isEditing ? "Редактировать задачу" : "Новая задача"}
        storageKey="planner:taskFormSize"
        defaultWidth={680}
        defaultHeight={680}
      >
        {recordingState === "listening" && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-sm text-red-600 dark:text-red-400">
            <span className="relative flex h-2 w-2"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75" /><span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" /></span>
            Говорите... нажмите микрофон ещё раз, чтобы остановить
          </div>
        )}

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            {/* Name */}
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem><FormLabel>Название *</FormLabel>
                <div className="flex gap-1"><FormControl><Input placeholder="Название задачи" {...field} /></FormControl><MicBtn field="name" /></div>
                <FormMessage />
              </FormItem>
            )} />

            {/* Description */}
            <FormField control={form.control} name="description" render={({ field }) => (
              <FormItem><FormLabel>Описание</FormLabel>
                <div className="flex gap-1 items-start"><FormControl><AutoResizeTextarea placeholder="Необязательное описание" {...field} /></FormControl><MicBtn field="description" /></div>
                <FormMessage />
              </FormItem>
            )} />

            {/* Long-term flag */}
            <FormField control={form.control} name="longTerm" render={({ field }) => (
              <FormItem className="flex flex-row items-center gap-2 space-y-0 rounded-md border p-3">
                <FormControl>
                  <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                </FormControl>
                <div className="leading-tight">
                  <FormLabel className="cursor-pointer">Долгосрочная задача</FormLabel>
                  <p className="text-xs text-muted-foreground">Без срока выполнения, не отображается в календаре</p>
                </div>
              </FormItem>
            )} />

            {/* Assignee + Due date */}
            <div className="grid grid-cols-2 gap-4">
              <FormField control={form.control} name="assignee" render={({ field }) => (
                <FormItem><FormLabel>Исполнитель</FormLabel>
                  <div className="flex gap-1"><FormControl><Input placeholder="Фамилия И.О." {...field} /></FormControl><MicBtn field="assignee" /></div>
                  <FormMessage />
                </FormItem>
              )} />
              {!longTerm && (
                <FormField control={form.control} name="dueDate" render={({ field }) => (
                  <FormItem className="flex flex-col pt-2"><FormLabel className="mb-1 text-xs">Срок *</FormLabel>
                    <Popover>
                      <PopoverTrigger asChild>
                        <FormControl>
                          <Button variant="outline" className={cn("w-full pl-3 text-left font-normal", !field.value && "text-muted-foreground")}>
                            {field.value ? format(field.value, "PPP", { locale: ru }) : <span>Выберите дату</span>}
                            <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                          </Button>
                        </FormControl>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start"><Calendar mode="single" selected={field.value} onSelect={field.onChange} initialFocus locale={ru} /></PopoverContent>
                    </Popover>
                    <FormMessage />
                  </FormItem>
                )} />
              )}
            </div>

            {/* Recurrence */}
            {!longTerm && (
              <FormField control={form.control} name="recurrence" render={({ field }) => (
                <FormItem><FormLabel>Повторение</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>
                      {RECURRENCE_OPTIONS.map(o => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
            )}

            {/* Priority + Time */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <FormField control={form.control} name="priority" render={({ field }) => (
                <FormItem><FormLabel>Приоритет</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>
                      {PRIORITY_OPTIONS.map(o => (
                        <SelectItem key={o.value} value={o.value}>
                          <span className={cn("font-medium", o.color)}>{o.label}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="startTime" render={({ field }) => (
                <FormItem><FormLabel>Начало</FormLabel><FormControl><Input type="time" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="endTime" render={({ field }) => (
                <FormItem><FormLabel>Конец</FormLabel><FormControl><Input type="time" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>

            {/* Category */}
            <FormField control={form.control} name="categoryId" render={({ field }) => (
              <FormItem>
                <FormLabel>Категория</FormLabel>
                {showNewCategory ? (
                  <div className="flex gap-2">
                    <Input autoFocus placeholder="Название новой категории" value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddCategory(); } }} />
                    <Button type="button" size="sm" onClick={handleAddCategory} disabled={createCategory.isPending}>Добавить</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => { setShowNewCategory(false); setNewCategoryName(""); }}>Отмена</Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Select value={field.value == null ? "__none__" : String(field.value)}
                      onValueChange={(v) => field.onChange(v === "__none__" ? null : parseInt(v))}>
                      <FormControl><SelectTrigger className="flex-1"><SelectValue placeholder="Без категории" /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="__none__"><span className="text-muted-foreground">Без категории</span></SelectItem>
                        {categories?.map((c) => (
                          <SelectItem key={c.id} value={String(c.id)}>
                            <span className="flex items-center gap-2">
                              <span className="w-3 h-3 rounded-full border" style={{ backgroundColor: c.color }} />
                              {c.name}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button type="button" variant="outline" size="sm" onClick={() => setShowNewCategory(true)}>+ Новая</Button>
                  </div>
                )}
                <FormMessage />
              </FormItem>
            )} />

            <DialogFooter className="pt-2 gap-2 sm:gap-2">
              {isEditing && onDuplicate && task && (
                <Button type="button" variant="outline" onClick={() => { stopRecognition(); onDuplicate(task); }} className="mr-auto">
                  <Copy className="w-4 h-4 mr-2" /> Дублировать
                </Button>
              )}
              <Button type="button" variant="outline" onClick={() => { stopRecognition(); onClose(); }}>Отмена</Button>
              <Button type="submit" disabled={createTask.isPending || updateTask.isPending}>{isEditing ? "Сохранить" : "Создать"}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DraggableDialogContent>
    </Dialog>
  );
}
