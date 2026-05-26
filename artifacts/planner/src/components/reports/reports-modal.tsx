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
import { Document, Packer, Paragraph, Table as DocxTable, TableRow as DocxTableRow, TableCell as DocxTableCell, WidthType, BorderStyle } from "docx";
import { saveAs } from "file-saver";
import { Printer, Download, FileText } from "lucide-react";

interface ReportsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function ReportsModal({ isOpen, onClose }: ReportsModalProps) {
  const [reportType, setReportType] = useState<"monthly" | "yearly">("monthly");
  const [selectedPeriod, setSelectedPeriod] = useState<string>("");
  
  const { data: periods } = useGetAvailablePeriods({ query: { enabled: isOpen, queryKey: ["getAvailablePeriods"] } });
  
  // Parse selected period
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

  // Auto-select first available period
  React.useEffect(() => {
    if (periods && !selectedPeriod) {
      if (reportType === "monthly" && periods.months.length > 0) {
        setSelectedPeriod(`${periods.months[0].year}-${periods.months[0].month}`);
      } else if (reportType === "yearly" && periods.years.length > 0) {
        setSelectedPeriod(`${periods.years[0]}`);
      }
    }
  }, [periods, reportType, selectedPeriod]);

  // Handle report type change
  const handleReportTypeChange = (val: "monthly" | "yearly") => {
    setReportType(val);
    setSelectedPeriod(""); // Reset selection to trigger auto-select for new type
  };

  const getReportData = () => {
    if (reportType === "monthly" && monthlyReport) {
      return {
        title: `Отчёт за ${monthlyReport.monthName} ${monthlyReport.year}`,
        stats: {
          completed: monthlyReport.completed,
          active: monthlyReport.inProgress,
          overdue: monthlyReport.overdue
        },
        tasks: monthlyReport.tasks
      };
    } else if (reportType === "yearly" && yearlyReport) {
      const allTasks = yearlyReport.months.flatMap(m => m.tasks);
      const completed = yearlyReport.months.reduce((sum, m) => sum + m.completed, 0);
      const active = yearlyReport.months.reduce((sum, m) => sum + m.inProgress, 0);
      const overdue = yearlyReport.months.reduce((sum, m) => sum + m.overdue, 0);
      return {
        title: `Отчёт за ${yearlyReport.year} год`,
        stats: { completed, active, overdue },
        tasks: allTasks
      };
    }
    return null;
  };

  const reportData = getReportData();

  const handlePrint = () => {
    window.print();
  };

  const handleExportExcel = () => {
    if (!reportData) return;

    const data = reportData.tasks.map((t, i) => ({
      "№": i + 1,
      "Задача": t.name,
      "Описание": t.description || "",
      "Исполнитель": t.assignee,
      "Срок": format(parseISO(t.dueDate), "dd.MM.yyyy"),
      "Статус": t.completed ? "Выполнено" : "В работе",
      "Информация о выполнении": t.completionNote || ""
    }));

    const worksheet = XLSX.utils.json_to_sheet(data);
    
    // Auto-width columns
    const cols = [
      { wch: 5 }, { wch: 40 }, { wch: 40 }, { wch: 20 }, { wch: 15 }, { wch: 15 }, { wch: 40 }
    ];
    worksheet["!cols"] = cols;

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Отчёт");
    XLSX.writeFile(workbook, `${reportData.title}.xlsx`);
  };

  const handleExportWord = async () => {
    if (!reportData) return;

    const createBorder = () => ({
      style: BorderStyle.SINGLE,
      size: 1,
      color: "000000"
    });

    const borders = {
      top: createBorder(),
      bottom: createBorder(),
      left: createBorder(),
      right: createBorder(),
    };

    const table = new DocxTable({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new DocxTableRow({
          children: ["№", "Задача", "Исполнитель", "Срок", "Статус", "Информация о выполнении"].map(text => 
            new DocxTableCell({
              children: [new Paragraph({ children: [{ text, bold: true } as any] })],
              borders
            })
          )
        }),
        ...reportData.tasks.map((t, i) => new DocxTableRow({
          children: [
            (i + 1).toString(),
            t.name,
            t.assignee,
            format(parseISO(t.dueDate), "dd.MM.yyyy"),
            t.completed ? "Выполнено" : "В работе",
            t.completionNote || ""
          ].map(text => new DocxTableCell({
            children: [new Paragraph({ text })],
            borders
          }))
        }))
      ]
    });

    const doc = new Document({
      sections: [{
        properties: {},
        children: [
          new Paragraph({ text: reportData.title, heading: "Heading1" }),
          new Paragraph({ text: "" }),
          table,
          new Paragraph({ text: "" }),
          new Paragraph({ text: `Выполнено: ${reportData.stats.completed} | В работе: ${reportData.stats.active} | Просрочено: ${reportData.stats.overdue}` }),
          new Paragraph({ text: "" }),
          new Paragraph({ text: "Дата: _____________________" }),
          new Paragraph({ text: "" }),
          new Paragraph({ text: "Подпись: __________________ Ф.И.О. ___________________" })
        ]
      }]
    });

    const blob = await Packer.toBlob(doc);
    saveAs(blob, `${reportData.title}.docx`);
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[900px] h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Отчёты</DialogTitle>
        </DialogHeader>
        
        <div className="flex gap-4 items-center mb-4 no-print">
          <Select value={reportType} onValueChange={handleReportTypeChange}>
            <SelectTrigger className="w-[200px]">
              <SelectValue placeholder="Тип отчёта" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="monthly">По месяцу</SelectItem>
              <SelectItem value="yearly">Годовой отчёт</SelectItem>
            </SelectContent>
          </Select>

          <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
            <SelectTrigger className="w-[200px]">
              <SelectValue placeholder="Выберите период" />
            </SelectTrigger>
            <SelectContent>
              {reportType === "monthly" ? (
                periods?.months.map(m => (
                  <SelectItem key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>
                    {m.label}
                  </SelectItem>
                ))
              ) : (
                periods?.years.map(y => (
                  <SelectItem key={y} value={y.toString()}>
                    {y} год
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>

        <div className="flex-1 overflow-hidden border rounded-md relative bg-white dark:bg-card text-black dark:text-foreground print-area" id="print-area">
          <ScrollArea className="h-full">
            {reportData ? (
              <div className="p-8">
                <h2 className="text-xl font-serif font-bold text-center mb-6">{reportData.title}</h2>
                
                <div className="flex justify-between text-sm mb-4 border-b pb-2">
                  <span>Выполнено: <strong>{reportData.stats.completed}</strong></span>
                  <span>В работе: <strong>{reportData.stats.active}</strong></span>
                  <span>Просрочено: <strong>{reportData.stats.overdue}</strong></span>
                </div>

                <Table className="mb-12 print-table">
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
                    {reportData.tasks.map((task, i) => (
                      <TableRow key={task.id}>
                        <TableCell className="text-center border-x">{i + 1}</TableCell>
                        <TableCell className="border-x font-medium">{task.name}</TableCell>
                        <TableCell className="border-x">{task.assignee}</TableCell>
                        <TableCell className="border-x text-sm">{format(parseISO(task.dueDate), "dd.MM.yyyy")}</TableCell>
                        <TableCell className="text-center border-x">
                          {task.completed ? "Выполнено" : "В работе"}
                        </TableCell>
                        <TableCell className="border-x text-sm">{task.completionNote || ""}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                <div className="flex justify-between items-end mt-16 pt-8">
                  <div>
                    <p className="mb-2">Дата: {format(new Date(), "dd.MM.yyyy")}</p>
                  </div>
                  <div className="flex gap-4">
                    <p>Подпись: ____________________</p>
                    <p>Ф.И.О.: ______________________</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center h-full text-muted-foreground">
                {(isLoadingMonthly || isLoadingYearly) ? "Загрузка..." : "Нет данных для отображения"}
              </div>
            )}
          </ScrollArea>
        </div>

        <DialogFooter className="mt-4 no-print flex sm:justify-between">
          <div className="flex gap-2">
            <Button variant="outline" onClick={handlePrint} disabled={!reportData}>
              <Printer className="w-4 h-4 mr-2" /> Печать / PDF
            </Button>
            <Button variant="outline" className="text-green-700 hover:text-green-800" onClick={handleExportExcel} disabled={!reportData}>
              <FileText className="w-4 h-4 mr-2" /> Excel
            </Button>
            <Button variant="outline" className="text-blue-700 hover:text-blue-800" onClick={handleExportWord} disabled={!reportData}>
              <Download className="w-4 h-4 mr-2" /> Word
            </Button>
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
