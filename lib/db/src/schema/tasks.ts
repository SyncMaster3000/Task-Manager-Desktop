import { pgTable, serial, text, boolean, date, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const categoriesTable = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  color: text("color").notNull(),
  longTerm: boolean("long_term").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const tasksTable = pgTable("tasks", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  assignee: text("assignee").notNull().default(""),
  dueDate: date("due_date"),
  startTime: text("start_time"),
  endTime: text("end_time"),
  priority: text("priority").notNull().default("medium"),
  categoryId: integer("category_id"),
  longTerm: boolean("long_term").notNull().default(false),
  recurrence: text("recurrence").notNull().default("none"),
  completed: boolean("completed").notNull().default(false),
  completionNote: text("completion_note"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertTaskSchema = createInsertSchema(tasksTable).omit({
  id: true,
  completed: true,
  completionNote: true,
  completedAt: true,
  createdAt: true,
});

export type InsertTask = z.infer<typeof insertTaskSchema>;
export type Task = typeof tasksTable.$inferSelect;
export type Category = typeof categoriesTable.$inferSelect;
