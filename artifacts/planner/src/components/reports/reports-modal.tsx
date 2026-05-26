import React, { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useGetAvailablePeriods, useGetMonthlyReport, useGetYearlyReport, getGetMonthlyReportQueryKey, getGetYearlyReportQueryKey } from "@workspace/api-client-react";
import { format, parseISO } from "date-fns";
import { ru } from "date-fns/locale";
import ExcelJS from "exceljs";
import { Document, Packer, Paragraph, TextRun, Table as DocxTable, TableRow as DocxTableRow, TableCell as DocxTableCell, WidthType, BorderStyle, HeadingLevel, AlignmentType, ShadingType } from "docx";
import { saveAs } from "file-saver";
import { Printer, Download, FileText } from "lucide-react";

interface ReportsModalProps { isOpen: boolean; onClose: () => void; }

const MONTH_NAMES_RU = ["Январь","Февраль","Март","Апрель","Май","Июнь","Июль","Август","Сентябрь","Октябрь","Ноябрь","Декабрь"];

export default function ReportsModal({ isOpen, onClose }: ReportsModalProps) {
  const [reportType, setReportType] = useState<"monthly" | "yearly">("monthly");
  const [selectedPeriod, setSelectedPeriod] = useState<string>("");

  const { data: periods } = useGetAvailablePeriods({ query: { enabled: isOpen, queryKey: ["getAvailablePeriods"] } });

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

  React.useEffect(() => {
    if (periods && !selectedPeriod) {
      if (reportType === "monthly" && periods.months.length > 0) {
        setSelectedPeriod(`${periods.months[0].year}-${periods.months[0].month}`);
      } else if (reportType === "yearly" && periods.years.length > 0) {
        setSelectedPeriod(`${periods.years[0]}`);
      }
    }
  }, [periods, reportType, selectedPeriod]);

  const handleReportTypeChange = (val: "monthly" | "yearly") => { setReportType(val); setSelectedPeriod(""); };

  // ── Summary data ────────────────────────────────────────────────────────────
  const summaryStats = (() => {
    if (reportType === "monthly" && monthlyReport) return { completed: monthlyReport.completed, active: monthlyReport.inProgress, overdue: monthlyReport.overdue, title: `Отчёт за ${monthlyReport.monthName} ${monthlyReport.year}` };
    if (reportType === "yearly" && yearlyReport) return {
      completed: yearlyReport.months.reduce((s, m) => s + m.completed, 0),
      active: yearlyReport.months.reduce((s, m) => s + m.inProgress, 0),
      overdue: yearlyReport.months.reduce((s, m) => s + m.overdue, 0),
      title: `Отчёт за ${yearlyReport.year} год`,
    };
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
      addTaskTable(ws, monthlyReport.tasks, 4);
    } else if (reportType === "yearly" && yearlyReport) {
      // Summary sheet
      const ws = wb.addWorksheet("Годовой отчёт");
      ws.columns = COLUMNS.map((c) => ({ width: c.width }));
      addTitleBlock(ws, summaryStats.title, summaryStats);
      let cursor = 4;
      for (const m of yearlyReport.months) {
        if (m.tasks.length === 0) continue;
        ws.mergeCells(cursor, 1, cursor, COLUMNS.length);
        const hdr = ws.getCell(cursor, 1);
        hdr.value = `${m.monthName} ${m.year}  ·  Задач: ${m.tasks.length}  ·  Выполнено: ${m.completed}  ·  В работе: ${m.inProgress}${m.overdue > 0 ? `  ·  Просрочено: ${m.overdue}` : ""}`;
        hdr.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
        hdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E40AF" } };
        hdr.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
        ws.getRow(cursor).height = 22;
        cursor++;
        cursor = addTaskTable(ws, m.tasks, cursor);
        cursor++;
      }

      // Per-month sheets
      for (const m of yearlyReport.months) {
        if (m.tasks.length === 0) continue;
        const sheetName = `${m.monthName} ${m.year}`.substring(0, 31);
        const ws2 = wb.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 4 }] });
        ws2.columns = COLUMNS.map((c) => ({ width: c.width }));
        addTitleBlock(ws2, `${m.monthName} ${m.year}`, { completed: m.completed, active: m.inProgress, overdue: m.overdue });
        ws2.getRow(3).height = 8;
        addTaskTable(ws2, m.tasks, 4);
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
    const HEADER_LABELS = ["№", "Задача", "Исполнитель", "Срок", "Статус", "Информация о выполнении"];
    const HEADER_WIDTHS = [600, 2800, 1800, 1400, 1400, 2800];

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

    const makeTable = (tasks: Array<{ name: string; assignee: string; dueDate: string; completed: boolean; completionNote?: string | null }>) => new DocxTable({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new DocxTableRow({ tableHeader: true, children: HEADER_LABELS.map((t, i) => headerCell(t, HEADER_WIDTHS[i])) }),
        ...tasks.map((t, i) => new DocxTableRow({ children: [
          dataCell(String(i + 1), HEADER_WIDTHS[0], { center: true }),
          dataCell(t.name, HEADER_WIDTHS[1]),
          dataCell(t.assignee, HEADER_WIDTHS[2]),
          dataCell(format(parseISO(t.dueDate), "dd.MM.yyyy"), HEADER_WIDTHS[3], { center: true }),
          dataCell(t.completed ? "Выполнено" : "В работе", HEADER_WIDTHS[4], { center: true, bold: true, color: t.completed ? "15803D" : "B45309" }),
          dataCell(t.completionNote || "", HEADER_WIDTHS[5]),
        ] })),
      ],
    });

    const children: (Paragraph | DocxTable)[] = [
      new Paragraph({ alignment: AlignmentType.CENTER, heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: summaryStats.title, bold: true })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `Выполнено: ${summaryStats.completed}    В работе: ${summaryStats.active}    Просрочено: ${summaryStats.overdue}`, color: "475569" })] }),
      new Paragraph({ children: [new TextRun({ text: "" })] }),
    ];

    if (reportType === "monthly" && monthlyReport) {
      children.push(makeTable(monthlyReport.tasks));
    } else if (reportType === "yearly" && yearlyReport) {
      for (const m of yearlyReport.months) {
        if (m.tasks.length === 0) continue;
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: `${m.monthName} ${m.year}`, bold: true, color: "1E40AF" })] }));
        children.push(new Paragraph({ children: [new TextRun({ text: `Задач: ${m.tasks.length}  ·  Выполнено: ${m.completed}  ·  В работе: ${m.inProgress}${m.overdue > 0 ? `  ·  Просрочено: ${m.overdue}` : ""}`, color: "475569", italics: true })] }));
        children.push(new Paragraph({ children: [new TextRun({ text: "" })] }));
        children.push(makeTable(m.tasks));
        children.push(new Paragraph({ children: [new TextRun({ text: "" })] }));
      }
    }

    children.push(new Paragraph({ children: [new TextRun({ text: "" })] }));
    children.push(new Paragraph({ children: [new TextRun({ text: `Дата: ${format(new Date(), "dd.MM.yyyy")}                    Подпись: ____________________    Ф.И.О.: ____________________` })] }));

    const doc = new Document({ sections: [{ properties: {}, children }] });
    const blob = await Packer.toBlob(doc);
    saveAs(blob, `${summaryStats.title}.docx`);
  };

  const isLoading = (isLoadingMonthly && reportType === "monthly") || (isLoadingYearly && reportType === "yearly");

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[960px] h-[90vh] flex flex-col">
        <DialogHeader><DialogTitle>Отчёты</DialogTitle></DialogHeader>

        <div className="flex gap-4 items-center mb-4 no-print">
          <Select value={reportType} onValueChange={handleReportTypeChange}>
            <SelectTrigger className="w-[200px]"><SelectValue placeholder="Тип отчёта" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="monthly">По месяцу</SelectItem>
              <SelectItem value="yearly">Годовой отчёт</SelectItem>
            </SelectContent>
          </Select>
          <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
            <SelectTrigger className="w-[200px]"><SelectValue placeholder="Выберите период" /></SelectTrigger>
            <SelectContent>
              {reportType === "monthly" ? (
                periods?.months.map(m => (
                  <SelectItem key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>{m.label}</SelectItem>
                ))
              ) : (
                periods?.years.map(y => <SelectItem key={y} value={y.toString()}>{y} год</SelectItem>)
              )}
            </SelectContent>
          </Select>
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
                  <ReportTable tasks={monthlyReport.tasks} />
                )}

                {/* Yearly report: grouped by month */}
                {reportType === "yearly" && yearlyReport && (
                  <div className="space-y-8">
                    {yearlyReport.months.filter(m => m.tasks.length > 0).map(m => (
                      <div key={`${m.year}-${m.month}`}>
                        <div className="flex items-baseline gap-3 mb-3 pb-1 border-b-2 border-primary/30">
                          <h3 className="text-base font-bold text-foreground capitalize">{m.monthName} {m.year}</h3>
                          <span className="text-xs text-muted-foreground">
                            {m.tasks.length} задач · Выполнено: {m.completed} · В работе: {m.inProgress}
                            {m.overdue > 0 && <span className="text-red-500"> · Просрочено: {m.overdue}</span>}
                          </span>
                        </div>
                        <ReportTable tasks={m.tasks} />
                      </div>
                    ))}
                    {yearlyReport.months.every(m => m.tasks.length === 0) && (
                      <p className="text-center text-muted-foreground py-12">Нет задач за {yearlyReport.year} год</p>
                    )}
                  </div>
                )}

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
function ReportTable({ tasks }: { tasks: Array<{ id: number; name: string; assignee: string; dueDate: string; completed: boolean; completionNote?: string | null; description?: string | null }> }) {
  return (
    <Table className="mb-4 print-table">
      <TableHeader>
        <TableRow>
          <TableHead className="w-12 border-x text-center text-black">#</TableHead>
          <TableHead className="border-x text-black">Задача</TableHead>
          <TableHead className="border-x text-black">Исполнитель</TableHead>
          <TableHead className="w-28 border-x text-black">Срок</TableHead>
          <TableHead className="w-24 border-x text-center text-black">Статус</TableHead>
          <TableHead className="border-x text-black">Информация о выполнении</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tasks.map((task, i) => (
          <TableRow key={task.id}>
            <TableCell className="text-center border-x">{i + 1}</TableCell>
            <TableCell className="border-x font-medium">{task.name}</TableCell>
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
