import fs from "fs";
import path from "path";

export type Recurrence = "none" | "daily" | "weekly" | "monthly" | "yearly";

export interface Task {
  id: number;
  name: string;
  description: string | null;
  assignee: string;
  dueDate: string | null;
  startTime: string | null;
  endTime: string | null;
  priority: "low" | "medium" | "high";
  categoryId: number | null;
  longTerm: boolean;
  recurrence: Recurrence;
  completed: boolean;
  completionNote: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface Category {
  id: number;
  name: string;
  color: string;
  longTerm: boolean;
  createdAt: string;
}

interface StorageData {
  tasks: Task[];
  nextId: number;
  categories?: Category[];
  nextCategoryId?: number;
}

let data: StorageData = { tasks: [], nextId: 1, categories: [], nextCategoryId: 1 };
let dbPath: string;

export function initStorage(dataDir: string): void {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  dbPath = path.join(dataDir, "planner.json");
  if (fs.existsSync(dbPath)) {
    try {
      data = JSON.parse(fs.readFileSync(dbPath, "utf-8")) as StorageData;
    } catch {
      data = { tasks: [], nextId: 1, categories: [], nextCategoryId: 1 };
    }
  }
  if (!data.categories) data.categories = [];
  if (!data.nextCategoryId) data.nextCategoryId = 1;
  for (const t of data.tasks) {
    if (t.categoryId === undefined) (t as Task).categoryId = null;
    if (!t.priority) (t as Task).priority = "medium";
    if (t.longTerm === undefined) (t as Task).longTerm = false;
    if (t.recurrence === undefined) (t as Task).recurrence = "none";
    if (t.dueDate === undefined) (t as Task).dueDate = null;
  }
  for (const c of data.categories) {
    if (c.longTerm === undefined) (c as Category).longTerm = false;
  }
}

function save(): void {
  fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), "utf-8");
}

const RECUR_HORIZON: Record<Recurrence, number> = { none: 1, daily: 30, weekly: 26, monthly: 12, yearly: 3 };

function addRecurrence(dateStr: string, kind: Recurrence, n: number): string {
  const [y, m, day] = dateStr.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1, day));
  if (kind === "daily") d.setUTCDate(d.getUTCDate() + n);
  else if (kind === "weekly") d.setUTCDate(d.getUTCDate() + n * 7);
  else if (kind === "monthly") d.setUTCMonth(d.getUTCMonth() + n);
  else if (kind === "yearly") d.setUTCFullYear(d.getUTCFullYear() + n);
  return d.toISOString().split("T")[0];
}

export function getTasks(
  status: "active" | "completed" | "all" = "all",
  scope: "all" | "regular" | "longterm" = "all",
): Task[] {
  let tasks = [...data.tasks];
  if (status === "active") tasks = tasks.filter((t) => !t.completed);
  else if (status === "completed") tasks = tasks.filter((t) => t.completed);
  if (scope === "regular") tasks = tasks.filter((t) => !t.longTerm);
  else if (scope === "longterm") tasks = tasks.filter((t) => t.longTerm);
  tasks.sort((a, b) => {
    const da = a.dueDate ?? "";
    const db = b.dueDate ?? "";
    return status === "completed" ? db.localeCompare(da) : da.localeCompare(db);
  });
  return tasks;
}

export function getTask(id: number): Task | undefined {
  return data.tasks.find((t) => t.id === id);
}

export function createTask(input: {
  name: string;
  description?: string | null;
  assignee?: string | null;
  dueDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  priority?: "low" | "medium" | "high";
  categoryId?: number | null;
  longTerm?: boolean;
  recurrence?: Recurrence;
}): Task {
  const longTerm = input.longTerm ?? false;
  const recurrence: Recurrence = input.recurrence ?? "none";
  const baseDate = longTerm ? null : (input.dueDate ?? null);

  const make = (dueDate: string | null): Task => ({
    id: data.nextId++,
    name: input.name,
    description: input.description ?? null,
    assignee: input.assignee ?? "",
    dueDate,
    startTime: input.startTime ?? null,
    endTime: input.endTime ?? null,
    priority: input.priority ?? "medium",
    categoryId: input.categoryId ?? null,
    longTerm,
    recurrence,
    completed: false,
    completionNote: null,
    completedAt: null,
    createdAt: new Date().toISOString(),
  });

  let first: Task;
  if (!longTerm && baseDate && recurrence !== "none") {
    const count = RECUR_HORIZON[recurrence];
    first = make(baseDate);
    data.tasks.push(first);
    for (let i = 1; i < count; i++) {
      data.tasks.push(make(addRecurrence(baseDate, recurrence, i)));
    }
  } else {
    first = make(baseDate);
    data.tasks.push(first);
  }
  save();
  return first;
}

export function updateTask(
  id: number,
  updates: Partial<{
    name: string;
    description: string | null;
    assignee: string | null;
    dueDate: string | null;
    startTime: string | null;
    endTime: string | null;
    priority: "low" | "medium" | "high";
    categoryId: number | null;
    longTerm: boolean;
    recurrence: Recurrence;
  }>
): Task | undefined {
  const task = data.tasks.find((t) => t.id === id);
  if (!task) return undefined;
  if (updates.name !== undefined) task.name = updates.name;
  if (updates.description !== undefined) task.description = updates.description ?? null;
  if (updates.assignee !== undefined) task.assignee = updates.assignee ?? "";
  if (updates.dueDate !== undefined) task.dueDate = updates.dueDate ?? null;
  if (updates.startTime !== undefined) task.startTime = updates.startTime ?? null;
  if (updates.endTime !== undefined) task.endTime = updates.endTime ?? null;
  if (updates.priority !== undefined) task.priority = updates.priority;
  if (updates.categoryId !== undefined) task.categoryId = updates.categoryId ?? null;
  if (updates.longTerm !== undefined) task.longTerm = updates.longTerm;
  if (updates.recurrence !== undefined) task.recurrence = updates.recurrence;
  if (task.longTerm) task.dueDate = null;
  save();
  return task;
}

export function completeTask(id: number, note?: string): Task | undefined {
  const task = data.tasks.find((t) => t.id === id);
  if (!task) return undefined;
  task.completed = true;
  task.completionNote = note ?? null;
  task.completedAt = new Date().toISOString();
  save();
  return task;
}

export function reopenTask(id: number): Task | undefined {
  const task = data.tasks.find((t) => t.id === id);
  if (!task) return undefined;
  task.completed = false;
  task.completionNote = null;
  task.completedAt = null;
  save();
  return task;
}

export function deleteTask(id: number): boolean {
  const idx = data.tasks.findIndex((t) => t.id === id);
  if (idx === -1) return false;
  data.tasks.splice(idx, 1);
  save();
  return true;
}

export function importTasks(
  tasks: Array<{
    name: string;
    description?: string | null;
    assignee?: string | null;
    dueDate?: string | null;
    startTime?: string | null;
    endTime?: string | null;
    priority?: "low" | "medium" | "high";
    categoryId?: number | null;
    longTerm?: boolean;
    recurrence?: Recurrence;
  }>
): number {
  let imported = 0;
  for (const t of tasks) {
    try {
      createTask({ ...t, recurrence: "none" });
      imported++;
    } catch {
    }
  }
  return imported;
}

// ── Categories ───────────────────────────────────────────────────────────────
export function getCategories(): Category[] {
  return [...(data.categories ?? [])].sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

export function createCategory(input: { name: string; color: string; longTerm?: boolean }): Category {
  const cat: Category = {
    id: (data.nextCategoryId ?? 1),
    name: input.name,
    color: input.color,
    longTerm: input.longTerm ?? false,
    createdAt: new Date().toISOString(),
  };
  data.nextCategoryId = (data.nextCategoryId ?? 1) + 1;
  data.categories = data.categories ?? [];
  data.categories.push(cat);
  save();
  return cat;
}

export function updateCategory(id: number, updates: { name?: string; color?: string; longTerm?: boolean }): Category | undefined {
  const cat = (data.categories ?? []).find((c) => c.id === id);
  if (!cat) return undefined;
  if (updates.name !== undefined) cat.name = updates.name;
  if (updates.color !== undefined) cat.color = updates.color;
  if (updates.longTerm !== undefined) cat.longTerm = updates.longTerm;
  save();
  return cat;
}

export function deleteCategory(id: number): boolean {
  const cats = data.categories ?? [];
  const idx = cats.findIndex((c) => c.id === id);
  if (idx === -1) return false;
  cats.splice(idx, 1);
  // Detach from tasks
  for (const t of data.tasks) {
    if (t.categoryId === id) t.categoryId = null;
  }
  save();
  return true;
}
