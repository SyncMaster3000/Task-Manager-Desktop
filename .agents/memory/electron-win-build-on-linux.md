---
name: Electron Windows build on Replit Linux
description: How to produce a Windows zip for the desktop artifact when electron-builder's signing step fails on Linux
---

# Building the Windows desktop zip on Replit (Linux)

`electron-builder --win zip --x64` **always fails at the signing step on Replit**
with `wine is required ... ERR_ELECTRON_BUILDER_CANNOT_EXECUTE`. This is EXPECTED,
not a real failure.

**Why:** electron-builder tries to code-sign the Windows binary, which needs wine;
wine is unavailable in the Replit Linux container.

**How to apply:** The whole flow is now automated by `pnpm --filter @workspace/desktop run dist:win`,
which runs `node build.mjs && node package-win.mjs`. `package-win.mjs` runs electron-builder,
tolerates the expected non-zero sign exit, then embeds the icon and zips — so just run `dist:win`
and collect `release/Планировщик.zip`. Do NOT re-introduce manual repackaging steps.

**The exe icon needs a separate embed step.** electron-builder embeds the Windows exe icon via
rcedit through wine, which is unavailable here, so the packaged `planner.exe` keeps the default
Electron icon unless you run `embed-icon.mjs` (pure-JS via `resedit`) AFTER electron-builder.
`package-win.mjs` already calls it. `resedit` v3 has NAMED exports only (`NtExecutable`,
`NtExecutableResource`, `Resource`, `Data`) — there is no default export.

**Why a fresh zip name / folder matters:** users extract over an existing folder and see stale
files. Keep the branded zip name and verify inner exe size changed before delivering.

Verify desktop with `cd artifacts/desktop && npx tsc -p tsconfig.json --noEmit`
(not `build`, which needs workflow-provided PORT/BASE_PATH). Background `nohup ... &` builds do
NOT survive across bash tool calls here — run builds synchronously; the frontend vite build is
~25s and the whole pipeline fits within one ~120s call when split (frontend, then main+preload).
