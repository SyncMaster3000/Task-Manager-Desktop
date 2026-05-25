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

function formatTask(task: typeof tasksTable.$inferSelect) {
  return {
    id: task.id,
    name: task.name,
    description: task.description ?? null,
    assignee: task.assignee,
    dueDate: task.dueDate,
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

  let rows;
  if (status === "active") {
    rows = await db.select().from(tasksTable).where(eq(tasksTable.completed, false)).orderBy(tasksTable.dueDate);
  } else if (status === "completed") {
    rows = await db.select().from(tasksTable).where(eq(tasksTable.completed, true)).orderBy(sql`${tasksTable.dueDate} desc`);
  } else {
    rows = await db.select().from(tasksTable).orderBy(tasksTable.dueDate);
  }

  res.json(rows.map(formatTask));
});

// POST /tasks
router.post("/tasks", async (req, res) => {
  const parsed = CreateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
    return;
  }

  const { name, description, assignee, dueDate } = parsed.data;
  const dueDateStr = dueDate instanceof Date ? dueDate.toISOString().split("T")[0] : String(dueDate);
  const [task] = await db
    .insert(tasksTable)
    .values({ name, description: description || null, assignee, dueDate: dueDateStr })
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
      const tDueDate = t.dueDate instanceof Date ? t.dueDate.toISOString().split("T")[0] : String(t.dueDate);
      await db.insert(tasksTable).values({
        name: t.name,
        description: t.description || null,
        assignee: t.assignee,
        dueDate: tDueDate,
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

  const updates: Partial<typeof tasksTable.$inferInsert> = {};
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.description !== undefined) updates.description = parsed.data.description || null;
  if (parsed.data.assignee !== undefined) updates.assignee = parsed.data.assignee;
  if (parsed.data.dueDate !== undefined) {
    updates.dueDate = parsed.data.dueDate instanceof Date
      ? parsed.data.dueDate.toISOString().split("T")[0]
      : String(parsed.data.dueDate);
  }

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
