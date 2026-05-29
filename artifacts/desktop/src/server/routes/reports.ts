import { Router } from "express";
import * as storage from "../storage";
import type { Task } from "../storage";

const router = Router();

const MONTH_NAMES = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];

function calcStats(tasks: Task[], today: string) {
  let completed = 0, inProgress = 0, overdue = 0;
  for (const t of tasks) {
    if (t.completed) completed++;
    else if (t.dueDate && t.dueDate < today) overdue++;
    else inProgress++;
  }
  return { completed, inProgress, overdue };
}

function datedTasks(): Task[] {
  return storage.getTasks("all").filter((t) => !!t.dueDate);
}

router.get("/reports/stats", (_req, res) => {
  const today = new Date().toISOString().split("T")[0];
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split("T")[0];

  const all = storage.getTasks("all");
  res.json({
    total: all.length,
    active: all.filter((t) => !t.completed).length,
    completed: all.filter((t) => t.completed).length,
    overdue: all.filter((t) => !t.completed && !!t.dueDate && t.dueDate < today).length,
    dueToday: all.filter((t) => !t.completed && t.dueDate === today).length,
    dueTomorrow: all.filter((t) => !t.completed && t.dueDate === tomorrowStr).length,
  });
});

router.get("/reports/monthly", (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  if (!year || !month || month < 1 || month > 12) {
    res.status(400).json({ error: "Invalid params" });
    return;
  }
  const today = new Date().toISOString().split("T")[0];
  const tasks = datedTasks().filter((t) => {
    const d = new Date(t.dueDate + "T00:00:00");
    return d.getFullYear() === year && d.getMonth() + 1 === month;
  });
  res.json({
    year, month,
    monthName: MONTH_NAMES[month - 1],
    tasks,
    ...calcStats(tasks, today),
  });
});

router.get("/reports/yearly", (req, res) => {
  const year = Number(req.query.year);
  if (!year) { res.status(400).json({ error: "Invalid params" }); return; }

  const today = new Date().toISOString().split("T")[0];
  const all = datedTasks().filter(
    (t) => new Date(t.dueDate + "T00:00:00").getFullYear() === year
  );

  const byMonth: Record<number, Task[]> = {};
  for (const t of all) {
    const m = new Date(t.dueDate + "T00:00:00").getMonth() + 1;
    if (!byMonth[m]) byMonth[m] = [];
    byMonth[m].push(t);
  }

  const months = [];
  for (let m = 1; m <= 12; m++) {
    if (!byMonth[m]?.length) continue;
    months.push({
      monthName: MONTH_NAMES[m - 1],
      year, month: m,
      tasks: byMonth[m],
      ...calcStats(byMonth[m], today),
    });
  }

  res.json({ year, months });
});

router.get("/reports/weekly", (req, res) => {
  const start = req.query.start as string | undefined;
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    res.status(400).json({ error: "Invalid params" });
    return;
  }
  const [sy, sm, sd] = start.split("-").map(Number);
  const endDate = new Date(Date.UTC(sy, sm - 1, sd));
  endDate.setUTCDate(endDate.getUTCDate() + 6);
  const end = endDate.toISOString().split("T")[0];
  const today = new Date().toISOString().split("T")[0];
  const tasks = datedTasks().filter((t) => t.dueDate! >= start && t.dueDate! <= end);
  res.json({ start, end, tasks, ...calcStats(tasks, today) });
});

router.get("/reports/available-periods", (_req, res) => {
  const tasks = datedTasks();
  const yearSet = new Set<number>();
  const monthMap = new Map<string, { year: number; month: number; label: string }>();

  for (const t of tasks) {
    const d = new Date(t.dueDate + "T00:00:00");
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    yearSet.add(y);
    const key = `${y}-${String(m).padStart(2, "0")}`;
    if (!monthMap.has(key)) {
      monthMap.set(key, { year: y, month: m, label: `${MONTH_NAMES[m - 1]} ${y}` });
    }
  }

  const years = Array.from(yearSet).sort((a, b) => b - a);
  const months = Array.from(monthMap.values()).sort((a, b) =>
    b.year !== a.year ? b.year - a.year : b.month - a.month
  );

  res.json({ years, months });
});

export default router;
