import { Router } from "express";
import { z } from "zod";
import * as storage from "../storage";

const router = Router();

const RECURRENCE = z.enum(["none", "daily", "weekly", "monthly", "yearly"]);

const CreateTaskSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional().nullable(),
  assignee: z.string().optional().nullable(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  startTime: z.string().optional().nullable(),
  endTime: z.string().optional().nullable(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  categoryId: z.number().int().nullable().optional(),
  longTerm: z.boolean().optional(),
  recurrence: RECURRENCE.optional(),
});

const UpdateTaskSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional().nullable(),
  assignee: z.string().optional().nullable(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  startTime: z.string().optional().nullable(),
  endTime: z.string().optional().nullable(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  categoryId: z.number().int().nullable().optional(),
  longTerm: z.boolean().optional(),
  recurrence: RECURRENCE.optional(),
});

const CompleteTaskSchema = z.object({
  note: z.string().optional().nullable(),
});

const ImportSchema = z.object({
  tasks: z.array(
    z.object({
      name: z.string(),
      description: z.string().optional().nullable(),
      assignee: z.string().optional().nullable(),
      dueDate: z.string().optional().nullable(),
      startTime: z.string().optional().nullable(),
      endTime: z.string().optional().nullable(),
      priority: z.enum(["low", "medium", "high"]).optional(),
      categoryId: z.number().int().nullable().optional(),
      longTerm: z.boolean().optional(),
    })
  ),
});

router.get("/tasks", (req, res) => {
  const status = req.query.status as string | undefined;
  const validStatus =
    status === "active" || status === "completed" ? status : "all";
  const scope = req.query.scope as string | undefined;
  const validScope =
    scope === "regular" || scope === "longterm" ? scope : "all";
  res.json(storage.getTasks(validStatus, validScope));
});

router.post("/tasks", (req, res) => {
  const parsed = CreateTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const task = storage.createTask(parsed.data);
  res.status(201).json(task);
});

router.post("/tasks/import", (req, res) => {
  const parsed = ImportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const imported = storage.importTasks(parsed.data.tasks);
  res.json({ imported, total: parsed.data.tasks.length });
});

router.get("/tasks/:id", (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const task = storage.getTask(id);
  if (!task) { res.status(404).json({ error: "Not found" }); return; }
  res.json(task);
});

router.patch("/tasks/:id", (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const parsed = UpdateTaskSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid input" }); return; }
  const task = storage.updateTask(id, parsed.data);
  if (!task) { res.status(404).json({ error: "Not found" }); return; }
  res.json(task);
});

router.delete("/tasks/:id", (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const ok = storage.deleteTask(id);
  if (!ok) { res.status(404).json({ error: "Not found" }); return; }
  res.status(204).end();
});

router.post("/tasks/:id/complete", (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const parsed = CompleteTaskSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid input" }); return; }
  const task = storage.completeTask(id, parsed.data.note ?? undefined);
  if (!task) { res.status(404).json({ error: "Not found" }); return; }
  res.json(task);
});

router.post("/tasks/:id/reopen", (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const task = storage.reopenTask(id);
  if (!task) { res.status(404).json({ error: "Not found" }); return; }
  res.json(task);
});

export default router;
