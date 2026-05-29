---
name: Timezone-safe date-only arithmetic
description: Avoid local-time Date round-trips for yyyy-mm-dd fields in the planner backends
---

# Date-only fields must use UTC arithmetic, not local-time round-trips

For yyyy-mm-dd string fields (task dueDate, recurrence occurrences, weekly report ranges),
never do `new Date(dateStr + "T00:00:00")` then `.toISOString().split("T")[0]`.

**Why:** `new Date("2026-05-29T00:00:00")` is parsed in LOCAL time; `.toISOString()` converts
to UTC. For users ahead of UTC (e.g. Moscow UTC+3, which the desktop app targets) the date
shifts back one day. The desktop Electron app runs in the user's timezone, so this silently
corrupts generated recurrence dates and week boundaries.

**How to apply:** Build dates with `Date.UTC(y, m-1, d)` and mutate via `setUTCDate`/`setUTCMonth`/
`setUTCFullYear`, then `.toISOString().split("T")[0]`. Applies to both api-server and desktop
backends — keep them in lockstep.
