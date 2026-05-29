import fs from "fs";
import path from "path";
import defaultConfig from "./cleaner-config.json";

/**
 * Конфигурация очистки. Загружается один раз при инициализации модуля.
 * lineMarkers/rankMarkers — подстроки (без учёта регистра): строка, содержащая
 * любую из них, удаляется целиком. linePatterns — регулярные выражения: строка,
 * полностью совпадающая с любым из них, удаляется.
 */
interface CleanerConfig {
  regexFlags?: string;
  lineMarkers?: string[];
  rankMarkers?: string[];
  linePatterns?: string[];
}

let cachedMarkers: string[] | null = null;
let cachedPatterns: RegExp[] | null = null;

/**
 * Позволяет администратору переопределить конфиг, положив cleaner-config.json
 * в папку userData приложения. Если такого файла нет или он повреждён —
 * используется встроенная конфигурация. Никогда не бросает исключений.
 */
let userDataDir: string | null = null;
export function setCleanerUserDataDir(dir: string): void {
  userDataDir = dir;
  // Сбрасываем кеш, чтобы при следующей очистке перечитать конфиг.
  cachedMarkers = null;
  cachedPatterns = null;
}

function loadConfig(): CleanerConfig {
  if (userDataDir) {
    try {
      const override = path.join(userDataDir, "cleaner-config.json");
      if (fs.existsSync(override)) {
        const raw = fs.readFileSync(override, "utf-8");
        return JSON.parse(raw) as CleanerConfig;
      }
    } catch {
      // Повреждённый пользовательский конфиг — молча используем встроенный.
    }
  }
  return defaultConfig as CleanerConfig;
}

function ensureCompiled(): { markers: string[]; patterns: RegExp[] } {
  if (cachedMarkers && cachedPatterns) {
    return { markers: cachedMarkers, patterns: cachedPatterns };
  }
  const cfg = loadConfig();
  const flags = cfg.regexFlags || "iu";
  cachedMarkers = [
    ...(cfg.lineMarkers || []),
    ...(cfg.rankMarkers || []),
  ].map((m) => m.toLowerCase());
  cachedPatterns = [];
  for (const p of cfg.linePatterns || []) {
    try {
      cachedPatterns.push(new RegExp(p, flags));
    } catch {
      // Пропускаем некорректный паттерн, не роняя очистку.
    }
  }
  return { markers: cachedMarkers, patterns: cachedPatterns };
}

export interface CleanResult {
  cleaned: string;
  removed: number; // сколько строк было удалено как административный мусор
}

/**
 * Очищает сырой текст описания задачи от административного мусора (штампы
 * согласования, подписи, звания, даты под подписью и т.п.).
 *
 * Работает СТРОГО на уровне строк/абзацев: удаляется только целая строка, если
 * она содержит маркер или полностью совпадает с шумовым паттерном. Слова из
 * середины полезных фраз не вырезаются — легитимные названия тем вроде
 * «Согласование ведомственных приказов» сохраняются.
 *
 * Никогда не бросает исключений: при любом некорректном вводе возвращает
 * безопасный результат.
 */
export function cleanTaskDescription(rawText: unknown): CleanResult {
  if (typeof rawText !== "string" || rawText.length === 0) {
    return { cleaned: "", removed: 0 };
  }

  let markers: string[];
  let patterns: RegExp[];
  try {
    ({ markers, patterns } = ensureCompiled());
  } catch {
    return { cleaned: rawText.trim(), removed: 0 };
  }

  const lines = rawText.split(/\r?\n/);
  const kept: string[] = [];
  let removed = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "") {
      kept.push(""); // пустые строки пока сохраняем, схлопнем ниже
      continue;
    }
    const lower = trimmed.toLowerCase();
    const hasMarker = markers.some((m) => m && lower.includes(m));
    const matchesPattern = patterns.some((re) => re.test(trimmed));
    if (hasMarker || matchesPattern) {
      removed++;
      continue;
    }
    kept.push(trimmed);
  }

  // Схлопываем двойные и более пустые строки в одну, обрезаем края.
  const collapsed: string[] = [];
  for (const l of kept) {
    if (l === "" && (collapsed.length === 0 || collapsed[collapsed.length - 1] === "")) {
      continue;
    }
    collapsed.push(l);
  }
  while (collapsed.length && collapsed[collapsed.length - 1] === "") collapsed.pop();
  while (collapsed.length && collapsed[0] === "") collapsed.shift();

  const cleaned = collapsed.join("\n").trim();
  if (removed > 0) {
    // DEBUG-лог действия очистки (требование). В Electron main-процессе вывод
    // идёт в консоль/терминал; падать при логировании недопустимо.
    console.log(`DEBUG: Removed ${removed} admin lines from task description`);
  }
  return { cleaned, removed };
}
