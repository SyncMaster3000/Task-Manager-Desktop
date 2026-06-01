---
name: Расписание .docx parsing (schedule-parser)
description: Non-obvious rules for parsing teacher schedule .docx into one-task-per-lesson, with correct hierarchical topic numbers.
---

# Schedule .docx → lessons (artifacts/desktop schedule-parser.ts)

## One pair = one task (merge rows by date+time+teacher)
**Rule:** schedules расписывают одну пару ОТДЕЛЬНОЙ СТРОКОЙ на каждую группу
(дата/время/преподаватель объединены через table `rowspan`). Naively this emits
one ParsedLesson per group → duplicate tasks.
**How to apply:** after collecting lessons, merge entries sharing
`date|startTime|endTime|teacher` into one, combining groups (dedup, keep order).
Done once at top level in `parseSchedule` (covers both docx & pdf).
**Why:** user expectation — «1 пара во времени = 1 задача», groups listed together.

## Dedicated «№ уч темы» column is authoritative for topic number
**Rule:** schedules often have a separate column «№ уч темы» = e.g. `2.7.17`, while
the discipline column «Учебная дисциплина, номер темы, наименование…» holds only
the (module-level) name. classifyHeader must detect the topic-number column BEFORE
the discipline column — both contain «тем».
**How to apply:** ColType `topicnum`, matched when header is NOT discipline-like
(`!/дисциплин|наименован|мероприят/`) AND matches `/(№|номер)\s*(уч\.?\s*)?тем/`
or `/^№?\s*т\.?\s*$/`. Prefer topicnum column for the number; fall back to
extractTopicNumber(discipline) only if absent.

## Hierarchical topic numbers must not be truncated
**Rule:** numbers are hierarchical (`2.7.17`). A greedy regex with a trailing
`[.)]` boundary backtracks and matches the prefix `2.7` (the internal dot). This
silently resolves the wrong plan name (module `2.7` instead of topic `2.7.17`).
**How to apply:** capture the full dotted token with a negative lookahead
`(\d{1,3}(?:\.\d{1,3}){0,5})(?!\.?\d)`; strip trailing dot. Same dotted-number
shape is used in study-plan.ts — keep both sides consistent.
