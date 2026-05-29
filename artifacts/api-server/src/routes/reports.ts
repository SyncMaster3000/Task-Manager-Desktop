import { Router } from "express";
import { db, tasksTable } from "@workspace/db";
import { GetMonthlyReportQueryParams, GetYearlyReportQueryParams, GetWeeklyReportQueryParams } from "@workspace/api-zod";
import { sql } from "drizzle-orm";

const router = Router();

const MONTH_NAMES = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];

function formatReportTask(task: typeof tasksTable.$inferSelect) {
  return {
    id: task.id,
    name: task.name,
    description: task.description ?? null,
    assignee: task.assignee,
    dueDate: task.dueDate ?? "",
    categoryId: task.categoryId ?? null,
    completed: task.completed,
    completionNote: task.completionNote ?? null,
    completedAt: task.completedAt ? task.completedAt.toISOString() : null,
  };
}

function calcStats(tasks: typeof tasksTable.$inferSelect[], today: string) {
  let completed = 0, inProgress = 0, overdue = 0;
  for (const t of tasks) {
    if (t.completed) completed++;
    else if (t.dueDate && t.dueDate < today) overdue++;
    else inProgress++;
  }
  return { completed, inProgress, overdue };
}

// GET /reports/stats
router.get("/reports/stats", async (_req, res) => {
  const today = new Date().toISOString().split("T")[0];
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split("T")[0];

  const allTasks = await db.select().from(tasksTable);
  const total = allTasks.length;
  const active = allTasks.filter((t) => !t.completed).length;
  const completedCount = allTasks.filter((t) => t.completed).length;
  const overdue = allTasks.filter((t) => !t.completed && !!t.dueDate && t.dueDate < today).length;
  const dueToday = allTasks.filter((t) => !t.completed && t.dueDate === today).length;
  const dueTomorrow = allTasks.filter((t) => !t.completed && t.dueDate === tomorrowStr).length;

  res.json({ total, active, completed: completedCount, overdue, dueToday, dueTomorrow });
});

// GET /reports/monthly
router.get("/reports/monthly", async (req, res) => {
  const parsed = GetMonthlyReportQueryParams.safeParse({
    year: Number(req.query.year),
    month: Number(req.query.month),
  });
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid params" });
    return;
  }

  const { year, month } = parsed.data;
  const today = new Date().toISOString().split("T")[0];

  const tasks = await db
    .select()
    .from(tasksTable)
    .where(
      sql`EXTRACT(YEAR FROM ${tasksTable.dueDate}::date) = ${year} AND EXTRACT(MONTH FROM ${tasksTable.dueDate}::date) = ${month}`
    )
    .orderBy(tasksTable.dueDate);

  const stats = calcStats(tasks, today);
  const monthName = MONTH_NAMES[month - 1];

  res.json({
    year,
    month,
    monthName,
    tasks: tasks.map(formatReportTask),
    ...stats,
  });
});

// GET /reports/weekly
router.get("/reports/weekly", async (req, res) => {
  const parsed = GetWeeklyReportQueryParams.safeParse({ start: req.query.start });
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid params" });
    return;
  }
  const start = parsed.data.start;
  const [sy, sm, sd] = start.split("-").map(Number);
  const endDate = new Date(Date.UTC(sy, sm - 1, sd));
  endDate.setUTCDate(endDate.getUTCDate() + 6);
  const end = endDate.toISOString().split("T")[0];
  const today = new Date().toISOString().split("T")[0];

  const tasks = await db
    .select()
    .from(tasksTable)
    .where(sql`${tasksTable.dueDate} >= ${start} AND ${tasksTable.dueDate} <= ${end}`)
    .orderBy(tasksTable.dueDate);

  res.json({
    start,
    end,
    tasks: tasks.map(formatReportTask),
    ...calcStats(tasks, today),
  });
});

// GET /reports/yearly
router.get("/reports/yearly", async (req, res) => {
  const parsed = GetYearlyReportQueryParams.safeParse({
    year: Number(req.query.year),
  });
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid params" });
    return;
  }

  const { year } = parsed.data;
  const today = new Date().toISOString().split("T")[0];

  const tasks = await db
    .select()
    .from(tasksTable)
    .where(sql`EXTRACT(YEAR FROM ${tasksTable.dueDate}::date) = ${year}`)
    .orderBy(tasksTable.dueDate);

  const byMonth: Record<number, typeof tasks> = {};
  for (const t of tasks) {
    if (!t.dueDate) continue;
    const m = new Date(t.dueDate + "T00:00:00").getMonth() + 1;
    if (!byMonth[m]) byMonth[m] = [];
    byMonth[m].push(t);
  }

  const months = [];
  for (let m = 1; m <= 12; m++) {
    if (!byMonth[m] || byMonth[m].length === 0) continue;
    const stats = calcStats(byMonth[m], today);
    months.push({
      monthName: MONTH_NAMES[m - 1],
      year,
      month: m,
      tasks: byMonth[m].map(formatReportTask),
      ...stats,
    });
  }

  res.json({ year, months });
});

// GET /reports/available-periods
router.get("/reports/available-periods", async (_req, res) => {
  const tasks = await db
    .select({ dueDate: tasksTable.dueDate })
    .from(tasksTable);

  const yearSet = new Set<number>();
  const monthMap = new Map<string, { year: number; month: number; label: string }>();

  for (const { dueDate } of tasks) {
    if (!dueDate) continue;
    const d = new Date(dueDate + "T00:00:00");
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    yearSet.add(y);
    const key = `${y}-${String(m).padStart(2, "0")}`;
    if (!monthMap.has(key)) {
      monthMap.set(key, {
        year: y,
        month: m,
        label: `${MONTH_NAMES[m - 1]} ${y}`,
      });
    }
  }

  const years = Array.from(yearSet).sort((a, b) => b - a);
  const months = Array.from(monthMap.values()).sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year;
    return b.month - a.month;
  });

  res.json({ years, months });
});

export default router;
