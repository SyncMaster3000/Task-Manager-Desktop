import mammoth from "mammoth";
import * as cheerio from "cheerio";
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
  discipline: string;  // topic + name
  kind: string;        // Лекция / Практическое / ...
  teacher: string;     // raw teacher cell text
  location: string;    // place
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
type ColType = "date" | "day" | "time" | "groups" | "discipline" | "kind" | "teacher" | "location" | "unknown";

function classifyHeader(text: string): ColType {
  const t = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (/(^|\W)дата(\W|$)/.test(t)) return "date";
  if (/день/.test(t)) return "day";
  if (/время/.test(t)) return "time";
  if (/групп/.test(t)) return "groups";
  if (/дисциплин|тем|мероприят/.test(t)) return "discipline";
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
  const source = titleParts.join(" ").slice(0, 500);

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

      const discipline = get("discipline") || "Занятие";
      const groups = get("groups").replace(/\s*\n\s*/g, ", ");
      const kind = get("kind");
      const location = get("location");

      lessons.push({
        date,
        startTime: time.start,
        endTime: time.end,
        groups: normalizeWS(groups),
        discipline: normalizeWS(discipline),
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
  const source = titleParts.join(" ").slice(0, 500);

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
    const re = new RegExp(`${q}[^\\s]*\\s*[А-ЯЁ]\\.[А-ЯЁ]\\.`, "u");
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

    lessons.push({
      date: currentDate,
      startTime: t.start,
      endTime: t.end,
      groups: (groupMatch || []).join(", "),
      discipline: discipline.slice(0, 300),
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

// ── public ─────────────────────────────────────────────────────────────────
export async function parseSchedule(
  buffer: Buffer,
  filename: string,
  teacher: string
): Promise<ParseResult> {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".docx")) return parseDocx(buffer, teacher);
  if (lower.endsWith(".pdf")) return parsePdf(buffer, teacher);
  throw new Error("Поддерживаются только файлы .docx и .pdf");
}
