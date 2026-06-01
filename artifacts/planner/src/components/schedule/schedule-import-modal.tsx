import React, { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Upload, FileText, AlertCircle, FileSpreadsheet, Loader2, BookOpen, Trash2, Plus } from "lucide-react";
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
  topicNumber: string;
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
const NO_PLAN = "__none__";

export default function ScheduleImportModal({ isOpen, onClose }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const planInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [teacher, setTeacher] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  // ── Учебные планы (.docx) ──────────────────────────────────────────────────
  const [availablePlans, setAvailablePlans] = useState<string[]>([]);
  const [planMatches, setPlanMatches] = useState<string[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<string>(""); // "" = план не выбран
  const [planTopics, setPlanTopics] = useState<Record<string, string> | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [uploadingPlan, setUploadingPlan] = useState(false);
  const [showPlanManager, setShowPlanManager] = useState(false);

  const { data: categories } = useListCategories({ query: { enabled: isOpen, queryKey: getListCategoriesQueryKey() } });
  const createCategory = useCreateCategory();
  const createTask = useCreateTask();

  // Загружаем список доступных планов при открытии окна.
  const refreshPlans = async (): Promise<string[]> => {
    try {
      const res = await fetch("/api/study-plans");
      if (!res.ok) return [];
      const data = (await res.json()) as { plans: string[] };
      setAvailablePlans(data.plans || []);
      return data.plans || [];
    } catch {
      return [];
    }
  };

  useEffect(() => {
    if (isOpen) refreshPlans();
  }, [isOpen]);

  const reset = () => {
    setFile(null); setTeacher(""); setResult(null); setSelected(new Set());
    setError(null); setProgress(null); setIsParsing(false); setIsCreating(false);
    setPlanMatches([]); setSelectedPlan(""); setPlanTopics(null); setShowPlanManager(false);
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

  // Загружает карту тем выбранного плана (или очищает её).
  const loadTopics = async (planName: string) => {
    if (!planName) { setPlanTopics(null); return; }
    setPlanLoading(true);
    try {
      const res = await fetch(`/api/study-plans/topics?name=${encodeURIComponent(planName)}`);
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { topics: Record<string, string> };
      setPlanTopics(data.topics || {});
      const count = Object.keys(data.topics || {}).length;
      if (count === 0) {
        toast({ title: "Темы не распознаны", description: "В выбранном плане не удалось найти таблицу с темами.", variant: "destructive" });
      }
    } catch {
      setPlanTopics({});
      toast({ title: "Не удалось прочитать план", variant: "destructive" });
    } finally {
      setPlanLoading(false);
    }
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

      // Автоматический подбор учебного плана по названию расписания.
      try {
        const mres = await fetch(`/api/study-plans/match?source=${encodeURIComponent(data.source || "")}`);
        if (mres.ok) {
          const md = (await mres.json()) as { matches: string[]; all: string[] };
          setAvailablePlans(md.all || []);
          setPlanMatches(md.matches || []);
          // Ровно одно совпадение — выбираем автоматически. Иначе ждём выбора пользователя.
          if ((md.matches || []).length === 1) {
            setSelectedPlan(md.matches[0]);
            loadTopics(md.matches[0]);
          } else {
            setSelectedPlan("");
            setPlanTopics(null);
          }
        }
      } catch {
        // Подбор плана не критичен — продолжаем без него.
      }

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

  // Сопоставляет занятие с корректным названием темы из выбранного плана.
  // found === true  → название взято из плана.
  // found === false → план выбран, но номер темы в нём не найден (нужен флаг).
  // found === null  → план не выбран, используем оригинальное название.
  const resolveLesson = (lesson: ParsedLesson): { name: string; found: boolean | null } => {
    if (!selectedPlan || !planTopics) return { name: lesson.discipline, found: null };
    if (lesson.topicNumber && planTopics[lesson.topicNumber]) {
      return { name: planTopics[lesson.topicNumber], found: true };
    }
    return { name: lesson.discipline, found: false };
  };

  const handlePlanUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (planInputRef.current) planInputRef.current.value = "";
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".docx")) {
      toast({ title: "Учебный план должен быть .docx", variant: "destructive" });
      return;
    }
    setUploadingPlan(true);
    try {
      const fd = new FormData();
      fd.append("file", f);
      const res = await fetch("/api/study-plans/upload", { method: "POST", body: fd });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || "Ошибка загрузки");
      }
      const data = (await res.json()) as { name: string; plans: string[] };
      setAvailablePlans(data.plans || []);
      toast({ title: "Учебный план добавлен", description: data.name });
      // Если расписание уже разобрано — обновим подбор.
      if (result) {
        const mres = await fetch(`/api/study-plans/match?source=${encodeURIComponent(result.source || "")}`);
        if (mres.ok) {
          const md = (await mres.json()) as { matches: string[]; all: string[] };
          setPlanMatches(md.matches || []);
        }
      }
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : "Ошибка загрузки", variant: "destructive" });
    } finally {
      setUploadingPlan(false);
    }
  };

  const handlePlanDelete = async (name: string) => {
    try {
      const res = await fetch(`/api/study-plans/${encodeURIComponent(name)}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { plans: string[] };
      setAvailablePlans(data.plans || []);
      setPlanMatches((prev) => prev.filter((p) => p !== name));
      if (selectedPlan === name) { setSelectedPlan(""); setPlanTopics(null); }
      toast({ title: "План удалён", description: name });
    } catch {
      toast({ title: "Не удалось удалить план", variant: "destructive" });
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
        const resolved = resolveLesson(lesson);
        // Итоговая задача: дата, время, аудитория, преподаватель, номер темы и
        // корректное название темы.
        const descParts: string[] = [];
        if (lesson.topicNumber) descParts.push(`Тема №${lesson.topicNumber}`);
        if (lesson.kind) descParts.push(lesson.kind);
        if (lesson.groups) descParts.push(`Группы: ${lesson.groups}`);
        else if (result.source) descParts.push(result.source);
        if (lesson.location) descParts.push(`Аудитория: ${lesson.location}`);
        if (resolved.found === false) descParts.push("⚠️ название не найдено");
        // В названии задачи оставляем и номер темы, и её название.
        const taskName = lesson.topicNumber
          ? `${lesson.topicNumber} ${resolved.name}`
          : resolved.name;
        await createTask.mutateAsync({
          data: {
            name: taskName,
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

  // Сколько занятий получат флаг «название не найдено» при текущем выборе плана.
  const unmatchedCount = result && selectedPlan && planTopics
    ? result.lessons.filter((l) => !(l.topicNumber && planTopics[l.topicNumber])).length
    : 0;

  return (
    <Dialog open={isOpen} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent className="sm:max-w-[760px] max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Импорт расписания занятий</DialogTitle>
          <DialogDescription>
            Загрузите файл расписания (.docx или .pdf), укажите фамилию преподавателя — система найдёт его занятия и создаст задачи в категории «Учебные занятия». При наличии учебно-тематического плана названия тем подставятся по их номерам.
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

          {/* Учебные планы: управление + выбор */}
          <div className="border rounded-lg">
            <div className="px-3 py-2 flex items-center justify-between gap-2 bg-muted/40">
              <div className="flex items-center gap-2 text-sm font-medium">
                <BookOpen className="w-4 h-4 text-primary" /> Учебно-тематические планы
                <span className="text-xs text-muted-foreground font-normal">({availablePlans.length})</span>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setShowPlanManager((v) => !v)}>
                {showPlanManager ? "Скрыть" : "Управление"}
              </Button>
            </div>

            {showPlanManager && (
              <div className="px-3 py-2 border-t space-y-2">
                <input ref={planInputRef} type="file" accept=".docx" className="hidden" onChange={handlePlanUpload} />
                <Button variant="outline" size="sm" onClick={() => planInputRef.current?.click()} disabled={uploadingPlan}>
                  {uploadingPlan ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Загрузка...</> : <><Plus className="w-3.5 h-3.5 mr-1.5" /> Добавить план (.docx)</>}
                </Button>
                {availablePlans.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Планов пока нет. Добавьте .docx с таблицей тем.</p>
                ) : (
                  <div className="divide-y border rounded-md max-h-[140px] overflow-auto">
                    {availablePlans.map((p) => (
                      <div key={p} className="flex items-center justify-between gap-2 px-2 py-1.5 text-sm">
                        <span className="truncate" title={p}>{p}</span>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30" onClick={() => handlePlanDelete(p)} title="Удалить">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Выбор плана для текущего расписания (после разбора) */}
            {result && (
              <div className="px-3 py-2 border-t space-y-1.5">
                <Label className="text-xs">Учебный план для подстановки названий тем</Label>
                <Select
                  value={selectedPlan || NO_PLAN}
                  onValueChange={(v) => {
                    const plan = v === NO_PLAN ? "" : v;
                    setSelectedPlan(plan);
                    loadTopics(plan);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Без учебного плана" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_PLAN}>Без учебного плана (оригинальные названия)</SelectItem>
                    {availablePlans.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}{planMatches.includes(p) ? "  ✓ совпадение" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {planMatches.length === 0 && availablePlans.length > 0 && (
                  <p className="text-xs text-amber-600">Точного совпадения по названию не найдено — выберите план вручную.</p>
                )}
                {planMatches.length > 1 && (
                  <p className="text-xs text-amber-600">Найдено несколько подходящих планов — выберите нужный.</p>
                )}
                {planLoading && <p className="text-xs text-muted-foreground flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Чтение плана...</p>}
                {!planLoading && selectedPlan && planTopics && (
                  <p className="text-xs text-muted-foreground">
                    Тем в плане: {Object.keys(planTopics).length}. {unmatchedCount > 0 && <span className="text-amber-600">Без названия по номеру: {unmatchedCount}.</span>}
                  </p>
                )}
              </div>
            )}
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
                      const resolved = resolveLesson(l);
                      let dateLabel = l.date;
                      try { dateLabel = format(parseISO(l.date), "d MMMM, EEEE", { locale: ru }); } catch {}
                      return (
                        <label key={i} className={`flex items-start gap-3 px-3 py-2 cursor-pointer hover:bg-muted/40 ${checked ? "" : "opacity-60"}`}>
                          <Checkbox checked={checked} onCheckedChange={() => toggle(i)} className="mt-1" />
                          <div className="flex-1 min-w-0 text-sm">
                            <div className="font-medium truncate">
                              {l.topicNumber && <span className="text-muted-foreground mr-1">№{l.topicNumber}</span>}
                              {resolved.name}
                              {resolved.found === false && <span className="ml-2 text-amber-600 text-xs whitespace-nowrap">⚠️ название не найдено</span>}
                              {resolved.found === true && <span className="ml-2 text-emerald-600 text-xs whitespace-nowrap">✓ из плана</span>}
                            </div>
                            <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                              <span>📅 {dateLabel}</span>
                              <span>🕒 {l.startTime}–{l.endTime}</span>
                              {l.kind && <span>📚 {l.kind}</span>}
                              {l.groups && <span>👥 {l.groups}</span>}
                              {l.location && <span>📍 {l.location}</span>}
                              {l.teacher && <span>👤 {l.teacher}</span>}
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
