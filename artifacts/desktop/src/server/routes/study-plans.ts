import { Router } from "express";
import multer from "multer";
import {
  listStudyPlans,
  saveStudyPlan,
  deleteStudyPlan,
  getPlanTopics,
  matchPlans,
} from "../lib/study-plan";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
});

// Список доступных учебных планов.
router.get("/study-plans", (_req, res) => {
  res.json({ plans: listStudyPlans() });
});

// Загрузка нового учебного плана (.docx).
router.post("/study-plans/upload", upload.single("file"), (req, res) => {
  try {
    const file = (req as unknown as { file?: Express.Multer.File }).file;
    if (!file) return res.status(400).json({ message: "Файл не загружен" });
    const name = saveStudyPlan(file.buffer, file.originalname);
    res.json({ name, plans: listStudyPlans() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Не удалось сохранить план";
    res.status(400).json({ message: msg });
  }
});

// Удаление учебного плана.
router.delete("/study-plans/:name", (req, res) => {
  try {
    deleteStudyPlan(req.params.name);
    res.json({ plans: listStudyPlans() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Не удалось удалить план";
    res.status(400).json({ message: msg });
  }
});

// Поиск планов, подходящих под название расписания (для авто-сопоставления).
router.get("/study-plans/match", (req, res) => {
  const source = String(req.query.source ?? "");
  res.json(matchPlans(source));
});

// Карта «номер темы → корректное название» для выбранного плана.
router.get("/study-plans/topics", async (req, res) => {
  try {
    const name = String(req.query.name ?? "");
    if (!name) return res.status(400).json({ message: "Не указан план" });
    const topics = await getPlanTopics(name);
    res.json({ topics });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Не удалось разобрать план";
    res.status(500).json({ message: msg });
  }
});

export default router;
