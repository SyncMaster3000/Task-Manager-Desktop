import React, { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useGetAvailablePeriods, useGetMonthlyReport, useGetYearlyReport, getGetMonthlyReportQueryKey, getGetYearlyReportQueryKey } from "@workspace/api-client-react";
import { format, parseISO } from "date-fns";
import { ru } from "date-fns/locale";
import * as XLSX from "xlsx";
import { Document, Packer, Paragraph, Table as DocxTable, TableRow as DocxTableRow, TableCell as DocxTableCell, WidthType, BorderStyle, HeadingLevel } from "docx";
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

  // ── Excel export ─────────────────────────────────────────────────────────────
  const handleExportExcel = () => {
    if (!summaryStats) return;
    const workbook = XLSX.utils.book_new();

    if (reportType === "monthly" && monthlyReport) {
      const data = monthlyReport.tasks.map((t, i) => ({
        "№": i + 1, "Задача": t.name, "Описание": t.description || "", "Исполнитель": t.assignee,
        "Срок": format(parseISO(t.dueDate), "dd.MM.yyyy"), "Статус": t.completed ? "Выполнено" : "В работе", "Информация о выполнении": t.completionNote || "",
      }));
      const ws = XLSX.utils.json_to_sheet(data);
      ws["!cols"] = [{ wch: 5 }, { wch: 40 }, { wch: 40 }, { wch: 20 }, { wch: 15 }, { wch: 15 }, { wch: 40 }];
      XLSX.utils.book_append_sheet(workbook, ws, "Отчёт");
    } else if (reportType === "yearly" && yearlyReport) {
      // All months on one sheet with month header rows
      const rows: Record<string, string | number>[] = [];
      yearlyReport.months.forEach(m => {
        if (m.tasks.length === 0) return;
        rows.push({ "№": "", "Задача": `── ${m.monthName} ${m.year} (${m.tasks.length} задач) ──`, "Описание": "", "Исполнитель": "", "Срок": "", "Статус": "", "Информация о выполнении": "" });
        m.tasks.forEach((t, i) => {
          rows.push({ "№": i + 1, "Задача": t.name, "Описание": t.description || "", "Исполнитель": t.assignee, "Срок": format(parseISO(t.dueDate), "dd.MM.yyyy"), "Статус": t.completed ? "Выполнено" : "В работе", "Информация о выполнении": t.completionNote || "" });
        });
        rows.push({ "№": "", "Задача": `Выполнено: ${m.completed} | В работе: ${m.inProgress} | Просрочено: ${m.overdue}`, "Описание": "", "Исполнитель": "", "Срок": "", "Статус": "", "Информация о выполнении": "" });
        rows.push({ "№": "", "Задача": "", "Описание": "", "Исполнитель": "", "Срок": "", "Статус": "", "Информация о выполнении": "" });
      });
      const ws = XLSX.utils.json_to_sheet(rows);
      ws["!cols"] = [{ wch: 5 }, { wch: 40 }, { wch: 40 }, { wch: 20 }, { wch: 15 }, { wch: 15 }, { wch: 40 }];
      XLSX.utils.book_append_sheet(workbook, ws, "Годовой отчёт");

      // Also one sheet per month
      yearlyReport.months.forEach(m => {
        if (m.tasks.length === 0) return;
        const data = m.tasks.map((t, i) => ({ "№": i + 1, "Задача": t.name, "Описание": t.description || "", "Исполнитель": t.assignee, "Срок": format(parseISO(t.dueDate), "dd.MM.yyyy"), "Статус": t.completed ? "Выполнено" : "В работе", "Информация о выполнении": t.completionNote || "" }));
        const ws2 = XLSX.utils.json_to_sheet(data);
        ws2["!cols"] = [{ wch: 5 }, { wch: 40 }, { wch: 40 }, { wch: 20 }, { wch: 15 }, { wch: 15 }, { wch: 40 }];
        XLSX.utils.book_append_sheet(workbook, ws2, m.monthName.substring(0, 31));
      });
    }
    XLSX.writeFile(workbook, `${summaryStats.title}.xlsx`);
  };

  // ── Word export ──────────────────────────────────────────────────────────────
  const handleExportWord = async () => {
    if (!summaryStats) return;
    const createBorder = () => ({ style: BorderStyle.SINGLE, size: 1, color: "000000" });
    const borders = { top: createBorder(), bottom: createBorder(), left: createBorder(), right: createBorder() };

    const makeTable = (rows: Array<string[]>) => new DocxTable({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new DocxTableRow({
          children: ["№", "Задача", "Исполнитель", "Срок", "Статус", "Информация о выполнении"].map(text =>
            new DocxTableCell({ children: [new Paragraph({ children: [{ text, bold: true } as any] })], borders })
          )
        }),
        ...rows.map(row => new DocxTableRow({
          children: row.map(text => new DocxTableCell({ children: [new Paragraph({ text })], borders }))
        }))
      ]
    });

    const children: (Paragraph | DocxTable)[] = [
      new Paragraph({ text: summaryStats.title, heading: HeadingLevel.HEADING_1 }),
      new Paragraph({ text: "" }),
      new Paragraph({ text: `Выполнено: ${summaryStats.completed} | В работе: ${summaryStats.active} | Просрочено: ${summaryStats.overdue}` }),
      new Paragraph({ text: "" }),
    ];

    if (reportType === "monthly" && monthlyReport) {
      const rows = monthlyReport.tasks.map((t, i) => [
        (i + 1).toString(), t.name, t.assignee, format(parseISO(t.dueDate), "dd.MM.yyyy"),
        t.completed ? "Выполнено" : "В работе", t.completionNote || "",
      ]);
      children.push(makeTable(rows));
    } else if (reportType === "yearly" && yearlyReport) {
      for (const m of yearlyReport.months) {
        if (m.tasks.length === 0) continue;
        children.push(new Paragraph({ text: `${m.monthName} ${m.year}`, heading: HeadingLevel.HEADING_2 }));
        children.push(new Paragraph({ text: `Задач: ${m.tasks.length} | Выполнено: ${m.completed} | В работе: ${m.inProgress} | Просрочено: ${m.overdue}` }));
        children.push(new Paragraph({ text: "" }));
        const rows = m.tasks.map((t, i) => [
          (i + 1).toString(), t.name, t.assignee, format(parseISO(t.dueDate), "dd.MM.yyyy"),
          t.completed ? "Выполнено" : "В работе", t.completionNote || "",
        ]);
        children.push(makeTable(rows));
        children.push(new Paragraph({ text: "" }));
      }
    }

    children.push(new Paragraph({ text: "" }));
    children.push(new Paragraph({ text: "Дата: _____________________" }));
    children.push(new Paragraph({ text: "" }));
    children.push(new Paragraph({ text: "Подпись: __________________ Ф.И.О. ___________________" }));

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
