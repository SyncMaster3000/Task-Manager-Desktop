import { Router } from "express";
import { z } from "zod";
import * as storage from "../storage";

const router = Router();

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const CreateCategorySchema = z.object({
  name: z.string().min(1).max(60),
  color: z.string().regex(COLOR_RE),
  longTerm: z.boolean().optional(),
});
const UpdateCategorySchema = z.object({
  name: z.string().min(1).max(60).optional(),
  color: z.string().regex(COLOR_RE).optional(),
  longTerm: z.boolean().optional(),
});

router.get("/categories", (_req, res) => {
  res.json(storage.getCategories());
});

router.post("/categories", (req, res) => {
  const parsed = CreateCategorySchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid input" }); return; }
  res.status(201).json(storage.createCategory(parsed.data));
});

router.patch("/categories/:id", (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const parsed = UpdateCategorySchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid input" }); return; }
  const cat = storage.updateCategory(id, parsed.data);
  if (!cat) { res.status(404).json({ error: "Not found" }); return; }
  res.json(cat);
});

router.delete("/categories/:id", (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const ok = storage.deleteCategory(id);
  if (!ok) { res.status(404).json({ error: "Not found" }); return; }
  res.status(204).end();
});

export default router;
