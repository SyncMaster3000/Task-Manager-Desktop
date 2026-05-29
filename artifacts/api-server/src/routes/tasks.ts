import { Router } from "express";
import { db, tasksTable } from "@workspace/db";
import {
  ListTasksQueryParams,
  CreateTaskBody,
  UpdateTaskBody,
  CompleteTaskBody,
  ImportTasksBody,
} from "@workspace/api-zod";
import { eq, sql } from "drizzle-orm";

const router = Router();

const RECUR_HORIZON: Record<string, number> = { daily: 30, weekly: 26, monthly: 12, yearly: 3 };

function addRecurrence(dateStr: string, kind: string, n: number): string {
  const [y, m, day] = dateStr.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1, day));
  if (kind === "daily") d.setUTCDate(d.getUTCDate() + n);
  else if (kind === "weekly") d.setUTCDate(d.getUTCDate() + n * 7);
  else if (kind === "monthly") d.setUTCMonth(d.getUTCMonth() + n);
  else if (kind === "yearly") d.setUTCFullYear(d.getUTCFullYear() + n);
  return d.toISOString().split("T")[0];
}

function recurrenceDates(startDate: string, kind: string): string[] {
  const count = RECUR_HORIZON[kind] ?? 1;
  const dates: string[] = [];
  for (let i = 0; i < count; i++) dates.push(addRecurrence(startDate, kind, i));
  return dates;
}

function formatTask(task: typeof tasksTable.$inferSelect) {
  return {
    id: task.id,
    name: task.name,
    description: task.description ?? null,
    assignee: task.assignee,
    dueDate: task.dueDate,
    startTime: task.startTime ?? null,
    endTime: task.endTime ?? null,
    priority: task.priority,
    categoryId: task.categoryId ?? null,
    longTerm: task.longTerm,
    recurrence: task.recurrence,
    completed: task.completed,
    completionNote: task.completionNote ?? null,
    completedAt: task.completedAt ? task.completedAt.toISOString() : null,
    createdAt: task.createdAt.toISOString(),
  };
}

// GET /tasks
router.get("/tasks", async (req, res) => {
  const parsed = ListTasksQueryParams.safeParse(req.query);
  const status = parsed.success ? parsed.data.status : "all";
  const scope = parsed.success ? parsed.data.scope : "all";

  let rows = await db.select().from(tasksTable);
  if (status === "active") rows = rows.filter((t) => !t.completed);
  else if (status === "completed") rows = rows.filter((t) => t.completed);
  if (scope === "regular") rows = rows.filter((t) => !t.longTerm);
  else if (scope === "longterm") rows = rows.filter((t) => t.longTerm);

  rows.sort((a, b) => {
    const da = a.dueDate ?? "";
    const db_ = b.dueDate ?? "";
    return status === "completed" ? db_.localeCompare(da) : da.localeCompare(db_);
  });

  res.json(rows.map(formatTask));
});

// POST /tasks
router.post("/tasks", async (req, res) => {
  const parsed = CreateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
    return;
  }

  const { name, description, assignee, dueDate, startTime, endTime, priority, categoryId, longTerm, recurrence } = parsed.data;
  const isLongTerm = longTerm ?? false;
  const dueDateStr = isLongTerm || dueDate == null
    ? null
    : dueDate instanceof Date ? dueDate.toISOString().split("T")[0] : String(dueDate);
  const recur = recurrence ?? "none";

  const base = {
    name,
    description: description || null,
    assignee: assignee ?? "",
    startTime: startTime ?? null,
    endTime: endTime ?? null,
    priority: priority ?? "medium",
    categoryId: categoryId ?? null,
    longTerm: isLongTerm,
    recurrence: recur,
  };

  if (!isLongTerm && dueDateStr && recur !== "none") {
    const dates = recurrenceDates(dueDateStr, recur);
    const inserted = await db
      .insert(tasksTable)
      .values(dates.map((d) => ({ ...base, dueDate: d })))
      .returning();
    res.status(201).json(formatTask(inserted[0]));
    return;
  }

  const [task] = await db
    .insert(tasksTable)
    .values({ ...base, dueDate: dueDateStr })
    .returning();

  res.status(201).json(formatTask(task));
});

// POST /tasks/import — keep before /:id
router.post("/tasks/import", async (req, res) => {
  const parsed = ImportTasksBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }

  const { tasks } = parsed.data;
  let imported = 0;

  for (const t of tasks) {
    try {
      const tLong = t.longTerm ?? false;
      const tDueDate = tLong || t.dueDate == null
        ? null
        : t.dueDate instanceof Date ? t.dueDate.toISOString().split("T")[0] : String(t.dueDate);
      await db.insert(tasksTable).values({
        name: t.name,
        description: t.description || null,
        assignee: t.assignee ?? "",
        dueDate: tDueDate,
        startTime: t.startTime ?? null,
        endTime: t.endTime ?? null,
        priority: t.priority ?? "medium",
        categoryId: t.categoryId ?? null,
        longTerm: tLong,
        recurrence: t.recurrence ?? "none",
      });
      imported++;
    } catch {
      // skip invalid rows
    }
  }

  res.json({ imported, total: tasks.length });
});

// GET /tasks/:id
router.get("/tasks/:id", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const [task] = await db.select().from(tasksTable).where(eq(tasksTable.id, id));
  if (!task) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  res.json(formatTask(task));
});

// PATCH /tasks/:id
router.patch("/tasks/:id", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const parsed = UpdateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
    return;
  }

  const d = parsed.data;
  const updates: Partial<typeof tasksTable.$inferInsert> = {};
  if (d.name !== undefined) updates.name = d.name;
  if (d.description !== undefined) updates.description = d.description || null;
  if (d.assignee !== undefined) updates.assignee = d.assignee ?? "";
  if (d.startTime !== undefined) updates.startTime = d.startTime || null;
  if (d.endTime !== undefined) updates.endTime = d.endTime || null;
  if (d.priority !== undefined) updates.priority = d.priority;
  if (d.categoryId !== undefined) updates.categoryId = d.categoryId ?? null;
  if (d.longTerm !== undefined) updates.longTerm = d.longTerm;
  if (d.recurrence !== undefined) updates.recurrence = d.recurrence;
  if (d.dueDate !== undefined) {
    updates.dueDate = d.dueDate == null
      ? null
      : d.dueDate instanceof Date
        ? d.dueDate.toISOString().split("T")[0]
        : String(d.dueDate);
  }
  if (updates.longTerm === true) updates.dueDate = null;

  const [task] = await db
    .update(tasksTable)
    .set(updates)
    .where(eq(tasksTable.id, id))
    .returning();

  if (!task) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(formatTask(task));
});

// DELETE /tasks/:id
router.delete("/tasks/:id", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const [deleted] = await db.delete(tasksTable).where(eq(tasksTable.id, id)).returning();
  if (!deleted) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  res.status(204).end();
});

// POST /tasks/:id/complete
router.post("/tasks/:id/complete", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const parsed = CompleteTaskBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }

  const [task] = await db
    .update(tasksTable)
    .set({
      completed: true,
      completionNote: parsed.data.note || null,
      completedAt: new Date(),
    })
    .where(eq(tasksTable.id, id))
    .returning();

  if (!task) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(formatTask(task));
});

// POST /tasks/:id/reopen
router.post("/tasks/:id/reopen", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const [task] = await db
    .update(tasksTable)
    .set({
      completed: false,
      completionNote: null,
      completedAt: null,
    })
    .where(eq(tasksTable.id, id))
    .returning();

  if (!task) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(formatTask(task));
});

export default router;
