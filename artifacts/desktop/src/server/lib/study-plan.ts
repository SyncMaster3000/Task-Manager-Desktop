import fs from "fs";
import path from "path";
import mammoth from "mammoth";
import * as cheerio from "cheerio";

/**
 * Хранилище учебно-тематических планов (.docx) и извлечение пар
 * «номер темы → корректное название» из таблиц этих планов.
 *
 * Файлы планов лежат в папке userData/study-plans. Распарсенные планы кешируются
 * в памяти на время сессии (ключ — имя файла + время модификации), чтобы не
 * перечитывать .docx при каждом импорте расписания.
 */

let plansDir: string | null = null;

/** Папка для хранения .docx планов задаётся из main-процесса (userData). */
export function setStudyPlansUserDataDir(dir: string): void {
  plansDir = path.join(dir, "study-plans");
  try {
    fs.mkdirSync(plansDir, { recursive: true });
  } catch {
    // Папку создадим лениво при первом обращении, если сейчас не удалось.
  }
}

function getDir(): string {
  if (!plansDir) {
    // Фолбэк на случай, если каталог не был задан (например, в тестах).
    plansDir = path.join(process.cwd(), "study-plans");
  }
  fs.mkdirSync(plansDir, { recursive: true });
  return plansDir;
}

function isDocx(name: string): boolean {
  return name.toLowerCase().endsWith(".docx");
}

/** Список доступных планов (имена .docx файлов). Никогда не бросает исключений. */
export function listStudyPlans(): string[] {
  try {
    return fs
      .readdirSync(getDir())
      .filter(isDocx)
      .sort((a, b) => a.localeCompare(b, "ru"));
  } catch {
    return [];
  }
}

/**
 * multer/Express декодируют имя файла из multipart-формы как latin1, поэтому
 * кириллические имена приходят «кракозябрами». Перекодируем обратно в UTF-8.
 * Если после перекодировки появляется символ замены (U+FFFD), значит исходное
 * имя уже было корректным UTF-8 — оставляем оригинал.
 */
function decodeOriginalName(name: string): string {
  try {
    const redecoded = Buffer.from(name, "latin1").toString("utf8");
    if (redecoded.includes("\uFFFD")) return name;
    return redecoded;
  } catch {
    return name;
  }
}

/** Сохраняет загруженный план. Возвращает фактическое имя файла. */
export function saveStudyPlan(buffer: Buffer, originalName: string): string {
  const safe = path
    .basename(decodeOriginalName(originalName))
    .replace(/[\\/:*?"<>|]/g, "_")
    .trim();
  if (!isDocx(safe)) {
    throw new Error("Учебный план должен быть в формате .docx");
  }
  const target = path.join(getDir(), safe);
  fs.writeFileSync(target, buffer);
  cache.delete(safe); // сбросить возможный устаревший кеш
  return safe;
}

/** Удаляет план по имени. */
export function deleteStudyPlan(name: string): void {
  const safe = path.basename(name);
  const target = path.join(getDir(), safe);
  if (fs.existsSync(target)) fs.unlinkSync(target);
  cache.delete(safe);
}

// ── Кеш распарсенных планов ──────────────────────────────────────────────────
interface CacheEntry {
  mtimeMs: number;
  topics: Record<string, string>;
}
const cache = new Map<string, CacheEntry>();

// ── Разбор таблиц .docx ──────────────────────────────────────────────────────
function normalizeWS(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

// Строит сетку ячеек таблицы с учётом объединённых ячеек (colspan/rowspan).
function buildGrid($: cheerio.CheerioAPI, table: cheerio.Cheerio<any>): string[][] {
  const rows = table.find("tr").toArray();
  if (rows.length === 0) return [];
  let numCols = 0;
  $(rows[0])
    .find("td,th")
    .each((_, el) => {
      numCols += Math.max(1, parseInt($(el).attr("colspan") || "1", 10) || 1);
    });
  if (numCols === 0) return [];

  const carry: { count: number; content: string }[] = Array.from(
    { length: numCols },
    () => ({ count: 0, content: "" }),
  );
  const grid: string[][] = [];
  for (const tr of rows) {
    const cells = $(tr).find("td,th").toArray();
    const rowOut: string[] = new Array(numCols).fill("");
    let cellIdx = 0;
    let col = 0;
    while (col < numCols) {
      if (carry[col].count > 0) {
        rowOut[col] = carry[col].content;
        carry[col].count--;
        col++;
        continue;
      }
      const cell = cells[cellIdx++];
      if (!cell) break;
      const content = normalizeWS($(cell).text());
      const cs = Math.max(1, parseInt($(cell).attr("colspan") || "1", 10) || 1);
      const rs = Math.max(1, parseInt($(cell).attr("rowspan") || "1", 10) || 1);
      for (let j = 0; j < cs && col + j < numCols; j++) {
        rowOut[col + j] = content;
        if (rs > 1) {
          carry[col + j].count = rs - 1;
          carry[col + j].content = content;
        }
      }
      col += cs;
    }
    grid.push(rowOut);
  }
  return grid;
}

// Номер темы может быть иерархическим: «1», «1.1», «1.1.1», «1.1.2.» (с
// завершающей точкой). Группа захватывает номер без хвостовой точки.
const NUM_CELL_RE = /^\s*(\d{1,3}(?:\.\d{1,3}){0,4})\.?\s*$/;
const COMBINED_RE = /^\s*(\d{1,3}(?:\.\d{1,3}){0,4})(?:\s*[.):]\s*|\s+)(\S.*)$/s;

/** Нормализует номер темы: убирает хвостовые точки и пробелы. */
function normalizeTopicNum(s: string): string {
  return s.trim().replace(/\.+$/, "");
}

// Иерархический номер с ХОТЯ БЫ одной точкой («2.7.17») — отличает столбец тем
// от столбцов с часами (там целые числа без точек).
const DOTTED_NUM_RE = /^\s*\d{1,3}(?:\.\d{1,3}){1,5}\.?\s*$/;

/**
 * Ищет название темы в строке после столбца с номером.
 *
 * Верстка планов НЕ единообразна: у одних строк номер занимает одну ячейку
 * (название в следующем столбце), у других — две объединённые (название через
 * столбец). Поэтому жёсткий nameCol ненадёжен — берём первую «текстовую» ячейку
 * в небольшом окне после номера. Окно не доходит до правых столбцов (часы,
 * «Кафедра»), чтобы не принять их за название.
 */
function findNameInRow(row: string[], numCol: number): string {
  const end = Math.min(row.length, numCol + 4);
  for (let c = numCol + 1; c < end; c++) {
    const v = normalizeWS(row[c] || "");
    if (
      v.length >= 4 &&
      /[А-Яа-яЁёA-Za-z]/.test(v) && // содержит буквы — это название, не число
      !NUM_CELL_RE.test(v) &&
      !/^[\d.\s]+$/.test(v)
    ) {
      return v;
    }
  }
  return "";
}

/**
 * Извлекает пары «номер темы → название» из всех таблиц документа.
 *
 * Поддерживает два варианта верстки плана:
 *  1) Номер и название в РАЗНЫХ столбцах (определяем числовой столбец и
 *     столбец с самым длинным текстом).
 *  2) Номер и название в ОДНОЙ ячейке вида «5. Название темы».
 *
 * Никогда не бросает исключений — при ошибке разбора возвращает пустую карту.
 */
export async function parseStudyPlanTopics(
  buffer: Buffer,
): Promise<Record<string, string>> {
  const topics: Record<string, string> = {};
  try {
    const { value: html } = await mammoth.convertToHtml({ buffer });
    const $ = cheerio.load(html);

    $("table").each((_, tbl) => {
      const grid = buildGrid($, $(tbl));
      if (grid.length === 0) return;
      const cols = grid[0].length;

      let numCol = -1;
      let nameCol = -1;
      let headerRowIdx = -1;

      // Шаг 1. Пытаемся определить колонки по ЗАГОЛОВКУ таблицы.
      // Структура планов: 1-й столбец «№ п/п», 2-й — «Наименования разделов,
      // дисциплин, тем и форм оценки знаний». Заголовок надёжнее эвристики, если
      // в строке есть другие длинные колонки (часы, примечания и т.п.).
      const headerScan = Math.min(grid.length, 6);
      for (let r = 0; r < headerScan; r++) {
        const row = grid[r];
        let nc = -1;
        let mc = -1;
        for (let c = 0; c < row.length; c++) {
          const h = (row[c] || "").toLowerCase().replace(/\s+/g, " ").trim();
          if (!h) continue;
          if (nc === -1 && (/№\s*п\s*\/?\s*п/.test(h) || /^№$/.test(h) || /^№\s/.test(h) || h === "n п/п")) nc = c;
          // Заголовок столбца названий: «Наименования…» / «Названия…» / «Название…»
          // разделов, модулей, тем, дисциплин (в разных формулировках планов).
          if (mc === -1 && /(наименован|назван)/.test(h) && /(тем|дисциплин|раздел|модул)/.test(h)) mc = c;
        }
        if (nc >= 0 && mc >= 0 && nc !== mc) {
          numCol = nc;
          nameCol = mc;
          headerRowIdx = r;
          break;
        }
      }

      // Шаг 2. Заголовок не распознан (напр. таблица-продолжение со 2-й
      // страницы — у неё нет строки заголовка) — откат на эвристику. Столбец
      // номеров определяем по ИЕРАРХИЧЕСКИМ номерам с точкой («2.7.17»), а не по
      // любым числам, иначе побеждают столбцы с часами (целые числа без точек).
      if (numCol < 0) {
        const dottedScore = new Array(cols).fill(0);
        const numericScore = new Array(cols).fill(0);
        for (const row of grid) {
          for (let c = 0; c < cols; c++) {
            const v = (row[c] || "").trim();
            if (DOTTED_NUM_RE.test(v)) dottedScore[c]++;
            else if (NUM_CELL_RE.test(v)) numericScore[c]++;
          }
        }
        const score = dottedScore.some((s) => s > 0) ? dottedScore : numericScore;
        let best = 0;
        numCol = -1;
        for (let c = 0; c < cols; c++) {
          if (score[c] > best) {
            best = score[c];
            numCol = c;
          }
        }
      }

      for (let r = 0; r < grid.length; r++) {
        if (r <= headerRowIdx) continue; // пропускаем строки заголовка
        const row = grid[r];
        // Вариант 1: номер и название в разных столбцах. Название ищем эвристикой
        // по строке (см. findNameInRow) — фиксированный nameCol ненадёжен из-за
        // неоднородных объединений ячеек номера (colspan 1 vs 2).
        if (numCol >= 0) {
          const numM = (row[numCol] || "").match(NUM_CELL_RE);
          const name = findNameInRow(row, numCol);
          if (numM && name) {
            const num = normalizeTopicNum(numM[1]);
            if (!topics[num]) topics[num] = name;
          }
        }
        // Вариант 2: «5. Название» / «1.1.3 Название» в одной ячейке.
        for (const cell of row) {
          const m = (cell || "").match(COMBINED_RE);
          if (m && m[2].trim().length >= 4 && !/^[\d.]+$/.test(m[2].trim())) {
            const num = normalizeTopicNum(m[1]);
            const name = normalizeWS(m[2]);
            if (!topics[num]) topics[num] = name;
          }
        }
      }
    });
  } catch {
    // Повреждённый или нечитаемый .docx — возвращаем то, что успели собрать.
  }
  const keys = Object.keys(topics);
  console.log(
    `[study-plan] Распознано тем: ${keys.length}` +
      (keys.length ? ` (например: ${keys.slice(0, 5).join(", ")})` : " — таблица тем не найдена"),
  );
  return topics;
}

/** Возвращает карту тем плана по имени файла, используя кеш по mtime. */
export async function getPlanTopics(
  name: string,
): Promise<Record<string, string>> {
  const safe = path.basename(name);
  const target = path.join(getDir(), safe);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch {
    throw new Error(`Учебный план не найден: ${safe}`);
  }
  const hit = cache.get(safe);
  if (hit && hit.mtimeMs === stat.mtimeMs) return hit.topics;

  const buffer = fs.readFileSync(target);
  const topics = await parseStudyPlanTopics(buffer);
  cache.set(safe, { mtimeMs: stat.mtimeMs, topics });
  return topics;
}

// ── Сопоставление плана с расписанием по имени ───────────────────────────────
function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/\.docx$/i, "")
    .replace(/[^a-zа-яё0-9 ]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Ищет планы, чьё имя совпадает с названием расписания или имеет общий префикс.
 * Возвращает список совпавших имён и полный список доступных планов, чтобы
 * фронтенд мог показать диалог выбора при 0 или нескольких совпадениях.
 */
export function matchPlans(source: string): { matches: string[]; all: string[] } {
  const all = listStudyPlans();
  const src = normalizeName(source || "");
  if (!src) return { matches: [], all };

  const matches: string[] = [];
  for (const plan of all) {
    const p = normalizeName(plan);
    if (!p) continue;
    let isMatch = false;
    if (src.includes(p) || p.includes(src)) {
      isMatch = true;
    } else {
      // Общий префикс не короче 6 значимых символов.
      let i = 0;
      const max = Math.min(src.length, p.length);
      while (i < max && src[i] === p[i]) i++;
      if (i >= 6) isMatch = true;
    }
    if (isMatch) matches.push(plan);
  }
  return { matches, all };
}
