import React, { useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Upload, FileText, AlertCircle, FileSpreadsheet, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCreateTask,
  useCreateCategory,
  useListCategories,
  getListTasksQueryKey,
  getGetStatsQueryKey,
  getListCategoriesQueryKey,
} from "@workspace/api-client-react";
import { format, parseISO } from "date-fns";
import { ru } from "date-fns/locale";

interface ParsedLesson {
  date: string;
  startTime: string;
  endTime: string;
  groups: string;
  discipline: string;
  kind: string;
  teacher: string;
  location: string;
}

interface ParseResult {
  source: string;
  totalRows: number;
  lessons: ParsedLesson[];
  warning?: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const STUDY_CATEGORY_NAME = "Учебные занятия";
const STUDY_CATEGORY_COLOR = "#22c55e";

export default function ScheduleImportModal({ isOpen, onClose }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [teacher, setTeacher] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const { data: categories } = useListCategories({ query: { enabled: isOpen, queryKey: getListCategoriesQueryKey() } });
  const createCategory = useCreateCategory();
  const createTask = useCreateTask();

  const reset = () => {
    setFile(null); setTeacher(""); setResult(null); setSelected(new Set());
    setError(null); setProgress(null); setIsParsing(false); setIsCreating(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleClose = () => { reset(); onClose(); };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    setError(null);
    if (!f) return;
    const lower = f.name.toLowerCase();
    if (!lower.endsWith(".docx") && !lower.endsWith(".pdf")) {
      setError("Только .docx или .pdf");
      setFile(null);
      return;
    }
    setFile(f);
    setResult(null);
  };

  const handleParse = async () => {
    if (!file || !teacher.trim()) return;
    setIsParsing(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("teacher", teacher.trim());
      const res = await fetch("/api/schedule-import/parse", { method: "POST", body: fd });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `Ошибка ${res.status}`);
      }
      const data = (await res.json()) as ParseResult;
      setResult(data);
      setSelected(new Set(data.lessons.map((_, i) => i)));
      if (data.lessons.length === 0) {
        toast({
          title: "Занятия не найдены",
          description: `Просмотрено строк: ${data.totalRows}. Проверьте фамилию преподавателя и формат файла.`,
          variant: "destructive",
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Не удалось разобрать файл";
      setError(msg);
    } finally {
      setIsParsing(false);
    }
  };

  const ensureCategory = async (): Promise<number> => {
    const existing = categories?.find(
      (c) => c.name.toLowerCase() === STUDY_CATEGORY_NAME.toLowerCase()
    );
    if (existing) return existing.id;
    const cat = await createCategory.mutateAsync({
      data: { name: STUDY_CATEGORY_NAME, color: STUDY_CATEGORY_COLOR },
    });
    queryClient.invalidateQueries({ queryKey: getListCategoriesQueryKey() });
    return cat.id;
  };

  const handleCreate = async () => {
    if (!result) return;
    const picks = result.lessons.filter((_, i) => selected.has(i));
    if (picks.length === 0) return;
    setIsCreating(true);
    setError(null);
    try {
      const categoryId = await ensureCategory();
      let done = 0;
      setProgress({ done: 0, total: picks.length });
      for (const lesson of picks) {
        const descParts: string[] = [];
        if (lesson.kind) descParts.push(lesson.kind);
        if (lesson.groups) {
          descParts.push(`Группы: ${lesson.groups}`);
        } else if (result.source) {
          descParts.push(result.source);
        }
        if (lesson.location) descParts.push(lesson.location);
        await createTask.mutateAsync({
          data: {
            name: lesson.discipline,
            description: descParts.join(" • "),
            assignee: lesson.teacher || teacher.trim(),
            dueDate: lesson.date,
            startTime: lesson.startTime,
            endTime: lesson.endTime,
            priority: "medium",
            categoryId,
          },
        });
        done++;
        setProgress({ done, total: picks.length });
      }
      queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetStatsQueryKey() });
      toast({ title: "Расписание загружено", description: `Создано задач: ${done}` });
      handleClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Не удалось создать задачи";
      setError(msg);
    } finally {
      setIsCreating(false);
      setProgress(null);
    }
  };

  const toggle = (i: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i); else next.add(i);
      return next;
    });
  };
  const toggleAll = () => {
    if (!result) return;
    if (selected.size === result.lessons.length) setSelected(new Set());
    else setSelected(new Set(result.lessons.map((_, i) => i)));
  };

  return (
    <Dialog open={isOpen} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent className="sm:max-w-[760px] max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Импорт расписания занятий</DialogTitle>
          <DialogDescription>
            Загрузите файл расписания (.docx или .pdf), укажите фамилию преподавателя — система найдёт его занятия и создаст задачи в категории «Учебные занятия».
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 overflow-hidden flex flex-col">
          {/* Step 1: file + teacher */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label className="mb-2 block">Файл расписания</Label>
              <div
                className={`border-2 border-dashed rounded-lg p-4 flex flex-col items-center justify-center text-center cursor-pointer transition-colors min-h-[110px] ${file ? "border-primary bg-primary/5" : "border-muted-foreground/25 hover:border-primary/50"}`}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={handleFileChange}
                />
                {file ? (
                  <>
                    {file.name.toLowerCase().endsWith(".pdf")
                      ? <FileText className="h-8 w-8 text-primary mb-1" />
                      : <FileSpreadsheet className="h-8 w-8 text-primary mb-1" />}
                    <p className="text-sm font-medium break-all px-2">{file.name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{(file.size / 1024).toFixed(1)} КБ</p>
                  </>
                ) : (
                  <>
                    <Upload className="h-8 w-8 text-muted-foreground mb-1" />
                    <p className="text-sm font-medium">Выберите .docx или .pdf</p>
                    <p className="text-xs text-muted-foreground mt-0.5">До 20 МБ</p>
                  </>
                )}
              </div>
            </div>
            <div>
              <Label htmlFor="teacher-input" className="mb-2 block">Фамилия преподавателя</Label>
              <Input
                id="teacher-input"
                placeholder="Например, Мирошниченко"
                value={teacher}
                onChange={(e) => setTeacher(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleParse(); } }}
              />
              <p className="text-xs text-muted-foreground mt-2">
                Достаточно фамилии. Поиск без учёта регистра, частичное совпадение.
              </p>
              <Button
                onClick={handleParse}
                disabled={!file || !teacher.trim() || isParsing}
                className="mt-3 w-full"
              >
                {isParsing ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Анализ...</> : "Найти занятия"}
              </Button>
            </div>
          </div>

          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Ошибка</AlertTitle>
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          )}

          {/* Step 2: preview */}
          {result && (
            <div className="flex-1 overflow-hidden flex flex-col border rounded-lg">
              <div className="px-3 py-2 border-b bg-muted/50 flex items-center justify-between gap-2 text-sm">
                <div className="min-w-0">
                  <div className="font-medium">
                    Найдено занятий: {result.lessons.length} <span className="text-muted-foreground">из {result.totalRows} строк</span>
                  </div>
                  {result.source && (
                    <div className="text-xs text-muted-foreground truncate" title={result.source}>
                      {result.source}
                    </div>
                  )}
                </div>
                {result.lessons.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={toggleAll}>
                    {selected.size === result.lessons.length ? "Снять всё" : "Выбрать всё"}
                  </Button>
                )}
              </div>

              {result.warning && (
                <div className="px-3 py-1.5 text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border-b">
                  {result.warning}
                </div>
              )}

              {result.lessons.length > 0 ? (
                <ScrollArea className="max-h-[320px]">
                  <div className="divide-y">
                    {result.lessons.map((l, i) => {
                      const checked = selected.has(i);
                      let dateLabel = l.date;
                      try { dateLabel = format(parseISO(l.date), "d MMMM, EEEE", { locale: ru }); } catch {}
                      return (
                        <label key={i} className={`flex items-start gap-3 px-3 py-2 cursor-pointer hover:bg-muted/40 ${checked ? "" : "opacity-60"}`}>
                          <Checkbox checked={checked} onCheckedChange={() => toggle(i)} className="mt-1" />
                          <div className="flex-1 min-w-0 text-sm">
                            <div className="font-medium truncate">{l.discipline}</div>
                            <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                              <span>📅 {dateLabel}</span>
                              <span>🕒 {l.startTime}–{l.endTime}</span>
                              {l.kind && <span>📚 {l.kind}</span>}
                              {l.groups && <span>👥 {l.groups}</span>}
                              {l.location && <span>📍 {l.location}</span>}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </ScrollArea>
              ) : (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  Занятия этого преподавателя не найдены. Проверьте написание фамилии.
                </div>
              )}
            </div>
          )}

          {progress && (
            <div className="text-sm text-muted-foreground flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Создание задач: {progress.done} / {progress.total}
            </div>
          )}
        </div>

        <DialogFooter className="pt-2">
          <Button type="button" variant="outline" onClick={handleClose} disabled={isCreating}>
            {isCreating ? "Отмена" : "Закрыть"}
          </Button>
          <Button
            onClick={handleCreate}
            disabled={!result || selected.size === 0 || isCreating}
          >
            {isCreating ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Создание...</> : `Создать задач: ${selected.size}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
