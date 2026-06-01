import mammoth from "mammoth";
import * as cheerio from "cheerio";
import { cleanTaskDescription } from "./clean-description";
// pdf-parse v1: import lib path directly to skip the index.js test-mode side effect.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require("pdf-parse/lib/pdf-parse.js") as (
  buffer: Buffer,
) => Promise<{ text: string }>;

export interface ParsedLesson {
  date: string;        // ISO yyyy-mm-dd
  startTime: string;   // HH:MM
  endTime: string;     // HH:MM
  groups: string;      // e.g. "I-14, I-15, VI-8"
  discipline: string;  // topic + name (cleaned of admin junk)
  topicNumber: string; // extracted topic number, "" if none found
  kind: string;        // Лекция / Практическое / ...
  teacher: string;     // raw teacher cell text
  location: string;    // place (аудитория)
}

// Извлекает номер темы из текста дисциплины расписания.
// Поддерживает «Тема 2.7.17», «Тема № 2.7.17», «Т. 2.7.17», ведущее «2.7.17».
// Номера ИЕРАРХИЧЕСКИЕ — критично захватить номер ЦЕЛИКОМ: негативный
// просмотр вперёд (?!\.?\d) не даёт регулярке оборвать «2.7.17» до «2.7».
function extractTopicNumber(text: string): string {
  if (!text) return "";
  const num = "(\\d{1,3}(?:\\.\\d{1,3}){0,5})(?!\\.?\\d)";
  const m =
    text.match(new RegExp(`(?:тема|тему|темы|т\\.|№)\\s*\\.?\\s*№?\\s*${num}`, "i")) ||
    text.match(new RegExp(`^\\s*${num}`));
  return m ? m[1].replace(/\.+$/, "") : "";
}

// Нормализует номер темы из выделенной колонки «№ уч темы» («2.7.17.» → «2.7.17»).
function normalizeTopicNum(s: string): string {
  const m = s.match(/(\d{1,3}(?:\.\d{1,3}){0,5})/);
  return m ? m[1].replace(/\.+$/, "") : "";
}

// Очищает текст от административного мусора, сохраняя оригинал как фолбэк, если
// после очистки ничего полезного не осталось.
function cleanOrKeep(raw: string): string {
  const cleaned = cleanTaskDescription(raw).cleaned;
  return cleaned || raw.trim();
}

export interface ParseResult {
  source: string;          // schedule title (paragraphs before first table)
  totalRows: number;       // total data rows scanned
  lessons: ParsedLesson[]; // lessons matching teacher
  warning?: string;
}

// ── helpers ────────────────────────────────────────────────────────────────
function normalizeWS(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function parseDate(s: string): string | null {
  const m = s.match(/(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})/);
  if (!m) return null;
  const dd = m[1].padStart(2, "0");
  const mm = m[2].padStart(2, "0");
  const yy = m[3];
  return `${yy}-${mm}-${dd}`;
}

function parseTimeRange(s: string): { start: string; end: string } | null {
  // matches "8.40-10.05", "8:40 - 10:05", "08.40—10.05", etc.
  const m = s.match(/(\d{1,2})[.:](\d{2})\s*[-–—]\s*(\d{1,2})[.:](\d{2})/);
  if (!m) return null;
  const start = `${m[1].padStart(2, "0")}:${m[2]}`;
  const end = `${m[3].padStart(2, "0")}:${m[4]}`;
  return { start, end };
}

function teacherMatches(cell: string, query: string): boolean {
  if (!cell || !query) return false;
  const q = query.trim().toLowerCase();
  if (!q) return false;
  return cell.toLowerCase().includes(q);
}

// ── DOCX ───────────────────────────────────────────────────────────────────
type ColType = "date" | "day" | "time" | "groups" | "topicnum" | "discipline" | "kind" | "teacher" | "location" | "unknown";

function classifyHeader(text: string): ColType {
  const t = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (/(^|\W)дата(\W|$)/.test(t)) return "date";
  if (/день/.test(t)) return "day";
  if (/время/.test(t)) return "time";
  if (/групп/.test(t)) return "groups";
  // Выделенная колонка номера темы: «№ уч темы», «№ темы», «номер темы», «№ т.»
  // — короткий заголовок, но без «дисциплин/наименован/мероприят» (иначе это
  // основная колонка с названием, где «номер темы» — часть длинного заголовка).
  const disciplineLike = /дисциплин|наименован|мероприят/.test(t);
  if (!disciplineLike && (/(№|номер)\s*(уч\.?\s*)?тем/.test(t) || /^№?\s*т\.?\s*$/.test(t))) return "topicnum";
  if (/дисциплин|наименован|мероприят|тем/.test(t)) return "discipline";
  if (/вид/.test(t)) return "kind";
  if (/преподават/.test(t)) return "teacher";
  if (/мест/.test(t)) return "location";
  return "unknown";
}

function parseTableWithRowspan($: cheerio.CheerioAPI, table: cheerio.Cheerio<any>): string[][] {
  const rows = table.find("tr").toArray();
  if (rows.length === 0) return [];

  // Determine column count from first row, expanding colspans
  let numCols = 0;
  $(rows[0]).find("td,th").each((_, el) => {
    const cs = parseInt($(el).attr("colspan") || "1", 10) || 1;
    numCols += cs;
  });
  if (numCols === 0) return [];

  const carry: { count: number; content: string }[] = Array.from({ length: numCols }, () => ({ count: 0, content: "" }));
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

function findHeaderRowIdx(grid: string[][]): number {
  for (let i = 0; i < Math.min(grid.length, 5); i++) {
    const row = grid[i];
    const types = row.map(classifyHeader);
    const known = types.filter((t) => t !== "unknown").length;
    if (known >= 4) return i;
  }
  return -1;
}

async function parseDocx(buffer: Buffer, teacher: string): Promise<ParseResult> {
  const { value: html } = await mammoth.convertToHtml({ buffer });
  const $ = cheerio.load(html);

  // Title = paragraph text before the first table
  const titleParts: string[] = [];
  const firstTable = $("table").first();
  if (firstTable.length) {
    firstTable.prevAll("p").each((_, el) => {
      const t = normalizeWS($(el).text());
      if (t) titleParts.unshift(t);
    });
  } else {
    $("p").each((_, el) => {
      const t = normalizeWS($(el).text());
      if (t) titleParts.push(t);
    });
  }
  // Очищаем заголовок построчно (штампы УТВЕРЖДАЮ/СОГЛАСОВАНО, подписи, звания,
  // даты) ДО склейки в одну строку.
  const rawTitle = titleParts.join("\n");
  const source = (cleanTaskDescription(rawTitle).cleaned || rawTitle)
    .replace(/\s*\n\s*/g, " ")
    .slice(0, 500);

  const lessons: ParsedLesson[] = [];
  let totalRows = 0;

  $("table").each((_, tbl) => {
    const grid = parseTableWithRowspan($, $(tbl));
    if (grid.length < 2) return;
    const headerIdx = findHeaderRowIdx(grid);
    if (headerIdx === -1) return;
    const colMap = grid[headerIdx].map(classifyHeader);

    for (let r = headerIdx + 1; r < grid.length; r++) {
      const row = grid[r];
      if (row.every((c) => !c.trim())) continue;
      totalRows++;

      const get = (t: ColType): string => {
        const idx = colMap.indexOf(t);
        return idx >= 0 ? (row[idx] || "").trim() : "";
      };

      const teacherCell = get("teacher");
      if (!teacherMatches(teacherCell, teacher)) continue;

      const dateStr = get("date");
      const timeStr = get("time");
      const date = parseDate(dateStr);
      const time = parseTimeRange(timeStr);
      if (!date || !time) continue;

      const rawDiscipline = get("discipline") || "Занятие";
      const discipline = cleanOrKeep(normalizeWS(rawDiscipline)) || "Занятие";
      // Номер темы: сначала из выделенной колонки «№ уч темы», иначе пытаемся
      // вытащить из текста дисциплины.
      const topicNumCell = get("topicnum");
      const topicNumber = topicNumCell
        ? normalizeTopicNum(topicNumCell)
        : extractTopicNumber(rawDiscipline);
      const groups = get("groups").replace(/\s*\n\s*/g, ", ");
      const kind = get("kind");
      const location = get("location");

      lessons.push({
        date,
        startTime: time.start,
        endTime: time.end,
        groups: normalizeWS(groups),
        discipline: normalizeWS(discipline),
        topicNumber,
        kind: normalizeWS(kind),
        teacher: normalizeWS(teacherCell),
        location: normalizeWS(location),
      });
    }
  });

  return { source, totalRows, lessons };
}

// ── PDF (best-effort, table structure lost) ────────────────────────────────
async function parsePdf(buffer: Buffer, teacher: string): Promise<ParseResult> {
  const { text } = await pdfParse(buffer);
  const lines = text.split(/\r?\n/).map((l) => normalizeWS(l)).filter(Boolean);

  // Source: first few lines until a date line appears
  const titleParts: string[] = [];
  let i = 0;
  for (; i < lines.length; i++) {
    if (parseDate(lines[i])) break;
    titleParts.push(lines[i]);
    if (titleParts.length >= 6) break;
  }
  const rawTitle = titleParts.join("\n");
  const source = (cleanTaskDescription(rawTitle).cleaned || rawTitle)
    .replace(/\s*\n\s*/g, " ")
    .slice(0, 500);

  const lessons: ParsedLesson[] = [];
  let totalRows = 0;
  let currentDate: string | null = null;

  // Sliding window of recent lines so we can capture multi-line cells
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const d = parseDate(line);
    if (d) currentDate = d;
    const t = parseTimeRange(line);
    if (!t || !currentDate) continue;
    totalRows++;

    // Gather context: the line itself plus next 3-4 lines, until next time/date
    const ctx: string[] = [line];
    for (let k = 1; k <= 5 && li + k < lines.length; k++) {
      const nxt = lines[li + k];
      if (parseDate(nxt) || parseTimeRange(nxt)) break;
      ctx.push(nxt);
    }
    const blob = ctx.join(" ");
    if (!teacherMatches(blob, teacher)) continue;

    // Heuristic field extraction
    const kindMatch = blob.match(/\b(Лекция|Практическое|Семинар|Зачет|Зачёт|Экзамен|Самоподготовка|Консультация|Контрольная)\b/i);
    const groupMatch = blob.match(/[IVX]+-\d+(?:\s*,\s*[IVX]+-\d+)*/g);
    const locationMatch = blob.match(/(Учебная аудитория[^,;]*|Аудитория[^,;]*|ауд\.[^,;]*)/i);
    // Teacher: try to extract a fragment containing the surname
    const q = teacher.trim();
    let teacherCell = "";
    // Экранируем ввод пользователя — фамилия может содержать спецсимволы regex
    // (дефис, точку и т.п.), иначе RegExp бросит исключение и сорвёт разбор.
    const qEsc = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`${qEsc}[^\\s]*\\s*[А-ЯЁ]\\.[А-ЯЁ]\\.`, "u");
    const tm = blob.match(re);
    if (tm) teacherCell = tm[0]; else teacherCell = q;

    // Discipline: blob minus matched fragments
    let discipline = blob
      .replace(line, "")
      .replace(teacherCell, "")
      .replace(kindMatch?.[0] ?? "", "")
      .replace(locationMatch?.[0] ?? "", "");
    if (groupMatch) for (const g of groupMatch) discipline = discipline.replace(g, "");
    discipline = normalizeWS(discipline) || "Занятие";
    const topicNumber = extractTopicNumber(discipline);
    discipline = cleanOrKeep(discipline) || "Занятие";

    lessons.push({
      date: currentDate,
      startTime: t.start,
      endTime: t.end,
      groups: (groupMatch || []).join(", "),
      discipline: discipline.slice(0, 300),
      topicNumber,
      kind: kindMatch?.[0] ?? "",
      teacher: teacherCell,
      location: locationMatch?.[0] ?? "",
    });
  }

  return {
    source,
    totalRows,
    lessons,
    warning: "PDF parsing is heuristic — please review fields before creating tasks.",
  };
}

// Одна пара (дата + время + преподаватель) — это ОДНО занятие, даже если в
// расписании оно расписано по строке на каждую группу. Сливаем такие строки в
// одну задачу, объединяя список групп.
function mergeLessons(lessons: ParsedLesson[]): ParsedLesson[] {
  const map = new Map<string, ParsedLesson>();
  const order: string[] = [];
  const splitGroups = (g: string) =>
    g.split(/\s*,\s*/).map((x) => x.trim()).filter(Boolean);

  for (const l of lessons) {
    const key = `${l.date}|${l.startTime}|${l.endTime}|${l.teacher.toLowerCase()}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { ...l });
      order.push(key);
      continue;
    }
    // Объединяем группы без дублей, сохраняя порядок появления.
    const seen = new Set(splitGroups(existing.groups));
    const merged = [...splitGroups(existing.groups)];
    for (const g of splitGroups(l.groups)) {
      if (!seen.has(g)) { seen.add(g); merged.push(g); }
    }
    existing.groups = merged.join(", ");
    // Заполняем недостающие поля из дублирующей строки.
    if ((!existing.discipline || existing.discipline === "Занятие") && l.discipline) existing.discipline = l.discipline;
    if (!existing.topicNumber && l.topicNumber) existing.topicNumber = l.topicNumber;
    if (!existing.location && l.location) existing.location = l.location;
    if (!existing.kind && l.kind) existing.kind = l.kind;
  }
  return order.map((k) => map.get(k)!);
}

// ── public ─────────────────────────────────────────────────────────────────
export async function parseSchedule(
  buffer: Buffer,
  filename: string,
  teacher: string
): Promise<ParseResult> {
  const lower = filename.toLowerCase();
  let result: ParseResult;
  if (lower.endsWith(".docx")) result = await parseDocx(buffer, teacher);
  else if (lower.endsWith(".pdf")) result = await parsePdf(buffer, teacher);
  else throw new Error("Поддерживаются только файлы .docx и .pdf");

  result.lessons = mergeLessons(result.lessons);
  return result;
}
