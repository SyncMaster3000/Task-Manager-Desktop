import { Router } from "express";
import multer from "multer";
import { parseSchedule } from "../lib/schedule-parser";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
});

router.post("/schedule-import/parse", upload.single("file"), async (req, res) => {
  try {
    const file = (req as unknown as { file?: Express.Multer.File }).file;
    if (!file) {
      return res.status(400).json({ message: "Файл не загружен" });
    }
    const teacher = String(req.body?.teacher ?? "").trim();
    if (!teacher) {
      return res.status(400).json({ message: "Не указана фамилия преподавателя" });
    }
    const result = await parseSchedule(file.buffer, file.originalname, teacher);
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Ошибка обработки файла";
    res.status(500).json({ message: msg });
  }
});

export default router;
