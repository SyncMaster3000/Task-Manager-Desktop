import React, { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Task, useCreateTask, useUpdateTask, getListTasksQueryKey, getGetStatsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { format, addDays } from "date-fns";
import { CalendarIcon, Mic, MicOff, Loader2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { cn } from "@/lib/utils";
import { ru } from "date-fns/locale";
import { useToast } from "@/hooks/use-toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type SpeechRecognitionEvent = { results: { [i: number]: { [j: number]: { transcript: string } } } };
type SpeechRecognitionErrorEvent = { error: string };
interface ISpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEvent) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
declare global {
  interface Window {
    SpeechRecognition: new () => ISpeechRecognition;
    webkitSpeechRecognition: new () => ISpeechRecognition;
  }
}

const formSchema = z.object({
  name: z.string().min(1, "Название обязательно"),
  description: z.string().optional(),
  assignee: z.string().min(1, "Исполнитель обязателен"),
  dueDate: z.date({ required_error: "Срок обязателен" }),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
});

type FormValues = z.infer<typeof formSchema>;

interface TaskFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  task?: Task | null;
}

type VoiceField = "name" | "description" | "assignee";
type RecordingState = "idle" | "listening" | "processing";

export default function TaskFormModal({ isOpen, onClose, task }: TaskFormModalProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isEditing = !!task;

  const [recordingState, setRecordingState] = useState<RecordingState>("idle");
  const [activeVoiceField, setActiveVoiceField] = useState<VoiceField | null>(null);
  const recognitionRef = useRef<ISpeechRecognition | null>(null);
  const speechSupported = typeof window !== "undefined" &&
    ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      description: "",
      assignee: "",
      dueDate: addDays(new Date(), 1),
      startTime: "",
      endTime: "",
    },
  });

  useEffect(() => {
    if (task) {
      form.reset({
        name: task.name,
        description: task.description || "",
        assignee: task.assignee,
        dueDate: new Date(task.dueDate),
        startTime: task.startTime || "",
        endTime: task.endTime || "",
      });
    } else {
      form.reset({
        name: "",
        description: "",
        assignee: "",
        dueDate: addDays(new Date(), 1),
        startTime: "",
        endTime: "",
      });
    }
  }, [task, isOpen, form]);

  // Stop recognition when modal closes
  useEffect(() => {
    if (!isOpen) stopRecognition();
  }, [isOpen]);

  const stopRecognition = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setRecordingState("idle");
    setActiveVoiceField(null);
  };

  const startVoiceInput = (field: VoiceField) => {
    if (!speechSupported) {
      toast({
        title: "Голосовой ввод недоступен",
        description: "Ваш браузер не поддерживает распознавание речи. Используйте Chrome или Edge.",
        variant: "destructive",
      });
      return;
    }

    // If already recording this field — stop
    if (recordingState === "listening" && activeVoiceField === field) {
      stopRecognition();
      return;
    }

    // Stop any existing recognition first
    stopRecognition();

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SR();
    recognition.lang = "ru-RU";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognitionRef.current = recognition;
    setActiveVoiceField(field);
    setRecordingState("listening");

    recognition.onresult = (event) => {
      setRecordingState("processing");
      const transcript = event.results[0][0].transcript;
      const current = form.getValues(field) || "";
      const newValue = current ? `${current} ${transcript}` : transcript;
      form.setValue(field, newValue, { shouldValidate: true });
      toast({ title: "Распознано", description: `«${transcript}»` });
      setRecordingState("idle");
      setActiveVoiceField(null);
    };

    recognition.onerror = (event) => {
      const msgs: Record<string, string> = {
        "no-speech": "Речь не обнаружена. Попробуйте ещё раз.",
        "not-allowed": "Нет доступа к микрофону. Разрешите его в браузере.",
        "network": "Ошибка сети при распознавании.",
      };
      toast({
        title: "Ошибка распознавания",
        description: msgs[event.error] || `Ошибка: ${event.error}`,
        variant: "destructive",
      });
      setRecordingState("idle");
      setActiveVoiceField(null);
    };

    recognition.onend = () => {
      if (recordingState === "listening") {
        setRecordingState("idle");
        setActiveVoiceField(null);
      }
    };

    recognition.start();
  };

  const createTask = useCreateTask();
  const updateTask = useUpdateTask();

  const onSubmit = (values: FormValues) => {
    stopRecognition();
    const formattedData = {
      name: values.name,
      description: values.description,
      assignee: values.assignee,
      dueDate: format(values.dueDate, "yyyy-MM-dd"),
      startTime: values.startTime || undefined,
      endTime: values.endTime || undefined,
    };

    if (isEditing) {
      updateTask.mutate({ id: task.id, data: formattedData }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
          toast({ title: "Задача обновлена" });
          onClose();
        }
      });
    } else {
      createTask.mutate({ data: formattedData }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
          toast({ title: "Задача создана" });
          onClose();
        }
      });
    }
  };

  const MicButton = ({ field }: { field: VoiceField }) => {
    if (!speechSupported) return null;
    const isActive = activeVoiceField === field && recordingState === "listening";
    const isProcessing = activeVoiceField === field && recordingState === "processing";
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              "h-8 w-8 flex-shrink-0 transition-colors",
              isActive && "text-red-500 animate-pulse bg-red-50 dark:bg-red-950/30",
              isProcessing && "text-amber-500"
            )}
            onClick={() => startVoiceInput(field)}
            disabled={isProcessing}
          >
            {isProcessing
              ? <Loader2 className="w-4 h-4 animate-spin" />
              : isActive
                ? <MicOff className="w-4 h-4" />
                : <Mic className="w-4 h-4" />
            }
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {isActive ? "Остановить запись" : "Голосовой ввод (рус.)"}
        </TooltipContent>
      </Tooltip>
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) { stopRecognition(); onClose(); } }}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Редактировать задачу" : "Новая задача"}</DialogTitle>
        </DialogHeader>

        {recordingState === "listening" && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-sm text-red-600 dark:text-red-400">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
            </span>
            Говорите... нажмите микрофон ещё раз, чтобы остановить
          </div>
        )}

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Название *</FormLabel>
                  <div className="flex gap-1">
                    <FormControl>
                      <Input placeholder="Название задачи" {...field} />
                    </FormControl>
                    <MicButton field="name" />
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Описание</FormLabel>
                  <div className="flex gap-1 items-start">
                    <FormControl>
                      <Textarea placeholder="Необязательное описание" className="resize-none" {...field} />
                    </FormControl>
                    <MicButton field="description" />
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="assignee"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Исполнитель *</FormLabel>
                    <div className="flex gap-1">
                      <FormControl>
                        <Input placeholder="Фамилия И.О." {...field} />
                      </FormControl>
                      <MicButton field="assignee" />
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="dueDate"
                render={({ field }) => (
                  <FormItem className="flex flex-col pt-2">
                    <FormLabel className="mb-1 text-xs">Срок *</FormLabel>
                    <Popover>
                      <PopoverTrigger asChild>
                        <FormControl>
                          <Button
                            variant={"outline"}
                            className={cn(
                              "w-full pl-3 text-left font-normal",
                              !field.value && "text-muted-foreground"
                            )}
                          >
                            {field.value ? format(field.value, "PPP", { locale: ru }) : <span>Выберите дату</span>}
                            <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                          </Button>
                        </FormControl>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar mode="single" selected={field.value} onSelect={field.onChange} initialFocus locale={ru} />
                      </PopoverContent>
                    </Popover>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="startTime"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Начало (необяз.)</FormLabel>
                    <FormControl>
                      <Input type="time" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="endTime"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Конец (необяз.)</FormLabel>
                    <FormControl>
                      <Input type="time" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <DialogFooter className="pt-4">
              <Button type="button" variant="outline" onClick={() => { stopRecognition(); onClose(); }}>Отмена</Button>
              <Button type="submit" disabled={createTask.isPending || updateTask.isPending}>
                {isEditing ? "Сохранить" : "Создать"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
