import React, { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useGetAvailablePeriods, useGetMonthlyReport, useGetYearlyReport, useGetWeeklyReport, getGetMonthlyReportQueryKey, getGetYearlyReportQueryKey, getGetWeeklyReportQueryKey, useListCategories, getListCategoriesQueryKey } from "@workspace/api-client-react";
import { format, parseISO, startOfWeek, addWeeks, addDays } from "date-fns";
import { ru } from "date-fns/locale";
import ExcelJS from "exceljs";
import { Document, Packer, Paragraph, TextRun, Table as DocxTable, TableRow as DocxTableRow, TableCell as DocxTableCell, WidthType, BorderStyle, HeadingLevel, AlignmentType, ShadingType } from "docx";
import { saveAs } from "file-saver";
import { Printer, Download, FileText } from "lucide-react";

interface ReportsModalProps { isOpen: boolean; onClose: () => void; }

const MONTH_NAMES_RU = ["Январь","Февраль","Март","Апрель","Май","Июнь","Июль","Август","Сентябрь","Октябрь","Ноябрь","Декабрь"];

type ReportType = "weekly" | "monthly" | "yearly";

export default function ReportsModal({ isOpen, onClose }: ReportsModalProps) {
  const [reportType, setReportType] = useState<ReportType>("monthly");
  const [selectedPeriod, setSelectedPeriod] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<number>>(new Set());
  const [onlySelected, setOnlySelected] = useState(false);

  const { data: periods } = useGetAvailablePeriods({ query: { enabled: isOpen, queryKey: ["getAvailablePeriods"] } });
  const { data: categories } = useListCategories({ query: { enabled: isOpen, queryKey: getListCategoriesQueryKey() } });

  // Week options: last 12 weeks starting Monday
  const weekOptions = React.useMemo(() => {
    const opts: { value: string; label: string }[] = [];
    const thisMonday = startOfWeek(new Date(), { weekStartsOn: 1 });
    for (let i = 0; i < 12; i++) {
      const ws = addWeeks(thisMonday, -i);
      const we = addDays(ws, 6);
      opts.push({
        value: format(ws, "yyyy-MM-dd"),
        label: `${format(ws, "d MMM", { locale: ru })} — ${format(we, "d MMM yyyy", { locale: ru })}`,
      });
    }
    return opts;
  }, []);

  const [yearStr, monthStr] = selectedPeriod.split("-");
  const year = yearStr ? parseInt(yearStr) : undefined;
  const month = monthStr ? parseInt(monthStr) : undefined;

  const { data: monthlyReport, isLoading: isLoadingMonthly } = useGetMonthlyReport(
    { year: year!, month: month! },
    { query: { enabled: isOpen && reportType === "monthly" && !!year && !!month, queryKey: getGetMonthlyReportQueryKey({ year: year!, month: month! }) } }
  );
  const { data: yearlyReport, isLoading: isLoadingYearly } = useGetYearlyReport(
    { year: year! },
    { query: { enabled: isOpen && reportType === "yearly" && !!year, queryKey: getGetYearlyReportQueryKey({ year: year! }) } }
  );
  const { data: weeklyReport, isLoading: isLoadingWeekly } = useGetWeeklyReport(
    { start: selectedPeriod },
    { query: { enabled: isOpen && reportType === "weekly" && !!selectedPeriod, queryKey: getGetWeeklyReportQueryKey({ start: selectedPeriod }) } }
  );

  React.useEffect(() => {
    if (!selectedPeriod) {
      if (reportType === "weekly" && weekOptions.length > 0) {
        setSelectedPeriod(weekOptions[0].value);
      } else if (periods && reportType === "monthly" && periods.months.length > 0) {
        setSelectedPeriod(`${periods.months[0].year}-${periods.months[0].month}`);
      } else if (periods && reportType === "yearly" && periods.years.length > 0) {
        setSelectedPeriod(`${periods.years[0]}`);
      }
    }
  }, [periods, reportType, selectedPeriod, weekOptions]);

  const handleReportTypeChange = (val: ReportType) => { setReportType(val); setSelectedPeriod(""); setSelectedTaskIds(new Set()); setOnlySelected(false); };

  const todayStr = format(new Date(), "yyyy-MM-dd");
  type RTask = { id: number; name: string; assignee: string; dueDate: string; completed: boolean; completionNote?: string | null; description?: string | null; categoryId?: number | null };
  const filterTasks = <T extends RTask>(tasks: T[]): T[] => {
    let result = tasks;
    if (categoryFilter !== "all") {
      const cid = parseInt(categoryFilter);
      result = result.filter((t) => t.categoryId === cid);
    }
    if (onlySelected && selectedTaskIds.size > 0) {
      result = result.filter((t) => selectedTaskIds.has(t.id));
    }
    return result;
  };
  const toggleTaskSelect = (id: number) => {
    setSelectedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // ── Flat task list + filtered stats ─────────────────────────────────────────
  const allTasks: RTask[] = (() => {
    if (reportType === "monthly") return monthlyReport?.tasks ?? [];
    if (reportType === "weekly") return weeklyReport?.tasks ?? [];
    if (reportType === "yearly" && yearlyReport) return yearlyReport.months.flatMap((m) => m.tasks);
    return [];
  })();
  const filteredAll = filterTasks(allTasks);

  // ── Summary data ────────────────────────────────────────────────────────────
  const summaryStats = (() => {
    const stats = {
      completed: filteredAll.filter((t) => t.completed).length,
      active: filteredAll.filter((t) => !t.completed).length,
      overdue: filteredAll.filter((t) => !t.completed && t.dueDate < todayStr).length,
    };
    if (reportType === "monthly" && monthlyReport) return { ...stats, title: `Отчёт за ${monthlyReport.monthName} ${monthlyReport.year}` };
    if (reportType === "weekly" && weeklyReport) return { ...stats, title: `Отчёт за неделю ${format(parseISO(weeklyReport.start), "d MMM", { locale: ru })} — ${format(parseISO(weeklyReport.end), "d MMM yyyy", { locale: ru })}` };
    if (reportType === "yearly" && yearlyReport) return { ...stats, title: `Отчёт за ${yearlyReport.year} год` };
    return null;
  })();

  // ── Excel export (ExcelJS with styling) ─────────────────────────────────────
  const handleExportExcel = async () => {
    if (!summaryStats) return;
    const wb = new ExcelJS.Workbook();
    wb.creator = "Планировщик"; wb.created = new Date();

    const COLUMNS = [
      { header: "№", key: "n", width: 6 },
      { header: "Задача", key: "name", width: 38 },
      { header: "Описание", key: "desc", width: 38 },
      { header: "Исполнитель", key: "assignee", width: 22 },
      { header: "Срок", key: "due", width: 14 },
      { header: "Статус", key: "status", width: 14 },
      { header: "Информация о выполнении", key: "note", width: 38 },
    ];
    const BORDER = { style: "thin" as const, color: { argb: "FF808080" } };
    const ALL_BORDERS = { top: BORDER, left: BORDER, right: BORDER, bottom: BORDER };

    const styleHeader = (row: ExcelJS.Row) => {
      row.height = 22;
      row.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2563EB" } };
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
        cell.border = ALL_BORDERS;
      });
    };
    const styleDataRow = (row: ExcelJS.Row, zebra: boolean) => {
      row.eachCell((cell, col) => {
        cell.alignment = { vertical: "middle", horizontal: col === 1 || col === 5 || col === 6 ? "center" : "left", wrapText: true };
        cell.border = ALL_BORDERS;
        if (zebra) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };
      });
    };
    const styleStatus = (cell: ExcelJS.Cell, completed: boolean) => {
      cell.font = { bold: true, color: { argb: completed ? "FF15803D" : "FFB45309" } };
    };

    const addTitleBlock = (ws: ExcelJS.Worksheet, title: string, stats: { completed: number; active: number; overdue: number }) => {
      ws.mergeCells(1, 1, 1, COLUMNS.length);
      const titleCell = ws.getCell(1, 1);
      titleCell.value = title;
      titleCell.font = { bold: true, size: 16, color: { argb: "FF1E293B" } };
      titleCell.alignment = { horizontal: "center", vertical: "middle" };
      ws.getRow(1).height = 28;

      ws.mergeCells(2, 1, 2, COLUMNS.length);
      const sub = ws.getCell(2, 1);
      sub.value = `Выполнено: ${stats.completed}    В работе: ${stats.active}    Просрочено: ${stats.overdue}`;
      sub.font = { size: 11, color: { argb: "FF475569" } };
      sub.alignment = { horizontal: "center", vertical: "middle" };
      ws.getRow(2).height = 18;
    };

    const addTaskTable = (ws: ExcelJS.Worksheet, tasks: Array<{ name: string; description?: string | null; assignee: string; dueDate: string; completed: boolean; completionNote?: string | null }>, startRow: number) => {
      const headerRow = ws.getRow(startRow);
      COLUMNS.forEach((c, i) => { headerRow.getCell(i + 1).value = c.header; });
      styleHeader(headerRow);
      tasks.forEach((t, i) => {
        const r = ws.getRow(startRow + 1 + i);
        r.getCell(1).value = i + 1;
        r.getCell(2).value = t.name;
        r.getCell(3).value = t.description || "";
        r.getCell(4).value = t.assignee;
        r.getCell(5).value = format(parseISO(t.dueDate), "dd.MM.yyyy");
        r.getCell(6).value = t.completed ? "Выполнено" : "В работе";
        r.getCell(7).value = t.completionNote || "";
        styleDataRow(r, i % 2 === 1);
        styleStatus(r.getCell(6), t.completed);
      });
      return startRow + 1 + tasks.length;
    };

    if (reportType === "monthly" && monthlyReport) {
      const ws = wb.addWorksheet("Отчёт", { views: [{ state: "frozen", ySplit: 4 }] });
      ws.columns = COLUMNS.map((c) => ({ width: c.width }));
      addTitleBlock(ws, summaryStats.title, summaryStats);
      ws.getRow(3).height = 8;
      addTaskTable(ws, filterTasks(monthlyReport.tasks), 4);
    } else if (reportType === "weekly" && weeklyReport) {
      const ws = wb.addWorksheet("Отчёт", { views: [{ state: "frozen", ySplit: 4 }] });
      ws.columns = COLUMNS.map((c) => ({ width: c.width }));
      addTitleBlock(ws, summaryStats.title, summaryStats);
      ws.getRow(3).height = 8;
      addTaskTable(ws, filterTasks(weeklyReport.tasks), 4);
    } else if (reportType === "yearly" && yearlyReport) {
      // Summary sheet
      const ws = wb.addWorksheet("Годовой отчёт");
      ws.columns = COLUMNS.map((c) => ({ width: c.width }));
      addTitleBlock(ws, summaryStats.title, summaryStats);
      let cursor = 4;
      for (const m of yearlyReport.months) {
        const mt = filterTasks(m.tasks);
        if (mt.length === 0) continue;
        const mStats = { completed: mt.filter((t) => t.completed).length, active: mt.filter((t) => !t.completed).length, overdue: mt.filter((t) => !t.completed && t.dueDate < todayStr).length };
        ws.mergeCells(cursor, 1, cursor, COLUMNS.length);
        const hdr = ws.getCell(cursor, 1);
        hdr.value = `${m.monthName} ${m.year}  ·  Задач: ${mt.length}  ·  Выполнено: ${mStats.completed}  ·  В работе: ${mStats.active}${mStats.overdue > 0 ? `  ·  Просрочено: ${mStats.overdue}` : ""}`;
        hdr.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
        hdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E40AF" } };
        hdr.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
        ws.getRow(cursor).height = 22;
        cursor++;
        cursor = addTaskTable(ws, mt, cursor);
        cursor++;
      }

      // Per-month sheets
      for (const m of yearlyReport.months) {
        const mt = filterTasks(m.tasks);
        if (mt.length === 0) continue;
        const mStats = { completed: mt.filter((t) => t.completed).length, active: mt.filter((t) => !t.completed).length, overdue: mt.filter((t) => !t.completed && t.dueDate < todayStr).length };
        const sheetName = `${m.monthName} ${m.year}`.substring(0, 31);
        const ws2 = wb.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 4 }] });
        ws2.columns = COLUMNS.map((c) => ({ width: c.width }));
        addTitleBlock(ws2, `${m.monthName} ${m.year}`, mStats);
        ws2.getRow(3).height = 8;
        addTaskTable(ws2, mt, 4);
      }
    }

    const buf = await wb.xlsx.writeBuffer();
    saveAs(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${summaryStats.title}.xlsx`);
  };

  // ── Word export ──────────────────────────────────────────────────────────────
  const handleExportWord = async () => {
    if (!summaryStats) return;
    const B = () => ({ style: BorderStyle.SINGLE, size: 4, color: "808080" });
    const borders = { top: B(), bottom: B(), left: B(), right: B() };
    const HEADER_LABELS = ["№", "Задача", "Описание", "Исполнитель", "Срок", "Статус", "Информация о выполнении"];
    const HEADER_WIDTHS = [600, 2600, 2600, 1700, 1300, 1300, 2600];

    const headerCell = (text: string, w: number) => new DocxTableCell({
      width: { size: w, type: WidthType.DXA },
      shading: { type: ShadingType.CLEAR, color: "auto", fill: "2563EB" },
      borders,
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text, bold: true, color: "FFFFFF" })] })],
    });
    const dataCell = (text: string, w: number, opts: { center?: boolean; bold?: boolean; color?: string } = {}) => new DocxTableCell({
      width: { size: w, type: WidthType.DXA },
      borders,
      children: [new Paragraph({
        alignment: opts.center ? AlignmentType.CENTER : AlignmentType.LEFT,
        children: [new TextRun({ text, bold: opts.bold, color: opts.color })],
      })],
    });

    const makeTable = (tasks: Array<{ name: string; assignee: string; dueDate: string; completed: boolean; completionNote?: string | null; description?: string | null }>) => new DocxTable({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new DocxTableRow({ tableHeader: true, children: HEADER_LABELS.map((t, i) => headerCell(t, HEADER_WIDTHS[i])) }),
        ...tasks.map((t, i) => new DocxTableRow({ children: [
          dataCell(String(i + 1), HEADER_WIDTHS[0], { center: true }),
          dataCell(t.name, HEADER_WIDTHS[1]),
          dataCell(t.description || "", HEADER_WIDTHS[2]),
          dataCell(t.assignee, HEADER_WIDTHS[3]),
          dataCell(format(parseISO(t.dueDate), "dd.MM.yyyy"), HEADER_WIDTHS[4], { center: true }),
          dataCell(t.completed ? "Выполнено" : "В работе", HEADER_WIDTHS[5], { center: true, bold: true, color: t.completed ? "15803D" : "B45309" }),
          dataCell(t.completionNote || "", HEADER_WIDTHS[6]),
        ] })),
      ],
    });

    const children: (Paragraph | DocxTable)[] = [
      new Paragraph({ alignment: AlignmentType.CENTER, heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: summaryStats.title, bold: true })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `Выполнено: ${summaryStats.completed}    В работе: ${summaryStats.active}    Просрочено: ${summaryStats.overdue}`, color: "475569" })] }),
      new Paragraph({ children: [new TextRun({ text: "" })] }),
    ];

    if (reportType === "monthly" && monthlyReport) {
      children.push(makeTable(filterTasks(monthlyReport.tasks)));
    } else if (reportType === "weekly" && weeklyReport) {
      children.push(makeTable(filterTasks(weeklyReport.tasks)));
    } else if (reportType === "yearly" && yearlyReport) {
      for (const m of yearlyReport.months) {
        const mt = filterTasks(m.tasks);
        if (mt.length === 0) continue;
        const mStats = { completed: mt.filter((t) => t.completed).length, active: mt.filter((t) => !t.completed).length, overdue: mt.filter((t) => !t.completed && t.dueDate < todayStr).length };
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: `${m.monthName} ${m.year}`, bold: true, color: "1E40AF" })] }));
        children.push(new Paragraph({ children: [new TextRun({ text: `Задач: ${mt.length}  ·  Выполнено: ${mStats.completed}  ·  В работе: ${mStats.active}${mStats.overdue > 0 ? `  ·  Просрочено: ${mStats.overdue}` : ""}`, color: "475569", italics: true })] }));
        children.push(new Paragraph({ children: [new TextRun({ text: "" })] }));
        children.push(makeTable(mt));
        children.push(new Paragraph({ children: [new TextRun({ text: "" })] }));
      }
    }

    children.push(new Paragraph({ children: [new TextRun({ text: "" })] }));
    children.push(new Paragraph({ children: [new TextRun({ text: `Дата: ${format(new Date(), "dd.MM.yyyy")}                    Подпись: ____________________    Ф.И.О.: ____________________` })] }));

    const doc = new Document({ sections: [{ properties: {}, children }] });
    const blob = await Packer.toBlob(doc);
    saveAs(blob, `${summaryStats.title}.docx`);
  };

  const isLoading = (isLoadingMonthly && reportType === "monthly") || (isLoadingYearly && reportType === "yearly") || (isLoadingWeekly && reportType === "weekly");

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[960px] h-[90vh] flex flex-col">
        <DialogHeader><DialogTitle>Отчёты</DialogTitle></DialogHeader>

        <div className="flex gap-3 items-center mb-4 no-print flex-wrap">
          <Select value={reportType} onValueChange={(v) => handleReportTypeChange(v as ReportType)}>
            <SelectTrigger className="w-[170px]"><SelectValue placeholder="Тип отчёта" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="weekly">По неделе</SelectItem>
              <SelectItem value="monthly">По месяцу</SelectItem>
              <SelectItem value="yearly">Годовой отчёт</SelectItem>
            </SelectContent>
          </Select>
          <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
            <SelectTrigger className="w-[210px]"><SelectValue placeholder="Выберите период" /></SelectTrigger>
            <SelectContent>
              {reportType === "weekly" ? (
                weekOptions.map(w => <SelectItem key={w.value} value={w.value}>{w.label}</SelectItem>)
              ) : reportType === "monthly" ? (
                periods?.months.map(m => (
                  <SelectItem key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>{m.label}</SelectItem>
                ))
              ) : (
                periods?.years.map(y => <SelectItem key={y} value={y.toString()}>{y} год</SelectItem>)
              )}
            </SelectContent>
          </Select>
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="w-[190px]"><SelectValue placeholder="Категория" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все категории</SelectItem>
              {categories?.map(c => <SelectItem key={c.id} value={c.id.toString()}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
            <Checkbox checked={onlySelected} onCheckedChange={(v) => setOnlySelected(!!v)} disabled={selectedTaskIds.size === 0} />
            Только выбранные{selectedTaskIds.size > 0 ? ` (${selectedTaskIds.size})` : ""}
          </label>
        </div>

        <div className="flex-1 overflow-hidden border rounded-md relative bg-white dark:bg-card text-black dark:text-foreground print-area" id="print-area">
          <ScrollArea className="h-full">
            {isLoading ? (
              <div className="flex items-center justify-center h-full text-muted-foreground">Загрузка...</div>
            ) : summaryStats ? (
              <div className="p-8">
                <h2 className="text-xl font-serif font-bold text-center mb-6">{summaryStats.title}</h2>
                <div className="flex justify-between text-sm mb-6 border-b pb-2">
                  <span>Выполнено: <strong>{summaryStats.completed}</strong></span>
                  <span>В работе: <strong>{summaryStats.active}</strong></span>
                  <span>Просрочено: <strong>{summaryStats.overdue}</strong></span>
                </div>

                {/* Monthly report: single table */}
                {reportType === "monthly" && monthlyReport && (
                  <ReportTable tasks={filterTasks(monthlyReport.tasks)} selectedIds={selectedTaskIds} onToggle={toggleTaskSelect} />
                )}

                {/* Weekly report: single table */}
                {reportType === "weekly" && weeklyReport && (
                  <ReportTable tasks={filterTasks(weeklyReport.tasks)} selectedIds={selectedTaskIds} onToggle={toggleTaskSelect} />
                )}

                {/* Yearly report: grouped by month */}
                {reportType === "yearly" && yearlyReport && (() => {
                  const monthsView = yearlyReport.months.map(m => ({ m, mt: filterTasks(m.tasks) })).filter(x => x.mt.length > 0);
                  return (
                  <div className="space-y-8">
                    {monthsView.map(({ m, mt }) => {
                      const mStats = { completed: mt.filter(t => t.completed).length, active: mt.filter(t => !t.completed).length, overdue: mt.filter(t => !t.completed && t.dueDate < todayStr).length };
                      return (
                      <div key={`${m.year}-${m.month}`}>
                        <div className="flex items-baseline gap-3 mb-3 pb-1 border-b-2 border-primary/30">
                          <h3 className="text-base font-bold text-foreground capitalize">{m.monthName} {m.year}</h3>
                          <span className="text-xs text-muted-foreground">
                            {mt.length} задач · Выполнено: {mStats.completed} · В работе: {mStats.active}
                            {mStats.overdue > 0 && <span className="text-red-500"> · Просрочено: {mStats.overdue}</span>}
                          </span>
                        </div>
                        <ReportTable tasks={mt} selectedIds={selectedTaskIds} onToggle={toggleTaskSelect} />
                      </div>
                      );
                    })}
                    {monthsView.length === 0 && (
                      <p className="text-center text-muted-foreground py-12">Нет задач за {yearlyReport.year} год</p>
                    )}
                  </div>
                  );
                })()}

                <div className="flex justify-between items-end mt-16 pt-8">
                  <p className="mb-2">Дата: {format(new Date(), "dd.MM.yyyy")}</p>
                  <div className="flex gap-4">
                    <p>Подпись: ____________________</p>
                    <p>Ф.И.О.: ______________________</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center h-full text-muted-foreground">Нет данных для отображения</div>
            )}
          </ScrollArea>
        </div>

        <DialogFooter className="mt-4 no-print flex sm:justify-between">
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => window.print()} disabled={!summaryStats}><Printer className="w-4 h-4 mr-2" /> Печать / PDF</Button>
            <Button variant="outline" className="text-green-700 hover:text-green-800" onClick={handleExportExcel} disabled={!summaryStats}><FileText className="w-4 h-4 mr-2" /> Excel</Button>
            <Button variant="outline" className="text-blue-700 hover:text-blue-800" onClick={handleExportWord} disabled={!summaryStats}><Download className="w-4 h-4 mr-2" /> Word</Button>
          </div>
          <Button variant="ghost" onClick={onClose}>Закрыть</Button>
        </DialogFooter>
      </DialogContent>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          .print-area, .print-area * { visibility: visible; }
          .print-area { position: absolute; left: 0; top: 0; width: 100%; border: none !important; }
          .no-print { display: none !important; }
          .print-table th, .print-table td { border: 1px solid #000 !important; color: #000 !important; }
        }
      `}</style>
    </Dialog>
  );
}

// ── Reusable table component ───────────────────────────────────────────────────
function ReportTable({ tasks, selectedIds, onToggle }: { tasks: Array<{ id: number; name: string; assignee: string; dueDate: string; completed: boolean; completionNote?: string | null; description?: string | null }>; selectedIds?: Set<number>; onToggle?: (id: number) => void }) {
  return (
    <Table className="mb-4 print-table">
      <TableHeader>
        <TableRow>
          {onToggle && <TableHead className="w-10 border-x text-center text-black no-print"></TableHead>}
          <TableHead className="w-12 border-x text-center text-black">#</TableHead>
          <TableHead className="border-x text-black">Задача</TableHead>
          <TableHead className="border-x text-black">Описание</TableHead>
          <TableHead className="border-x text-black">Исполнитель</TableHead>
          <TableHead className="w-28 border-x text-black">Срок</TableHead>
          <TableHead className="w-24 border-x text-center text-black">Статус</TableHead>
          <TableHead className="border-x text-black">Информация о выполнении</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tasks.map((task, i) => (
          <TableRow key={task.id}>
            {onToggle && (
              <TableCell className="text-center border-x no-print">
                <Checkbox checked={selectedIds?.has(task.id) ?? false} onCheckedChange={() => onToggle(task.id)} />
              </TableCell>
            )}
            <TableCell className="text-center border-x">{i + 1}</TableCell>
            <TableCell className="border-x font-medium">{task.name}</TableCell>
            <TableCell className="border-x text-sm">{task.description || ""}</TableCell>
            <TableCell className="border-x">{task.assignee}</TableCell>
            <TableCell className="border-x text-sm">{format(parseISO(task.dueDate), "dd.MM.yyyy")}</TableCell>
            <TableCell className="text-center border-x">{task.completed ? "Выполнено" : "В работе"}</TableCell>
            <TableCell className="border-x text-sm">{task.completionNote || ""}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
