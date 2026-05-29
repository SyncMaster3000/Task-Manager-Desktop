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

**How to apply:** The `release/win-unpacked/` directory IS fully produced *before*
the signing step runs, so the app itself is complete. Just repackage it manually:

1. `cd artifacts/desktop && node build.mjs` (bundles frontend + main + preload)
2. `npx electron-builder --win zip --x64` (let it fail at signing — ignore the error)
3. Repackage:
   ```
   cd release && rm -f Планировщик-win-x64.zip && \
   /home/runner/workspace/node_modules/.pnpm/7zip-bin@5.2.0/node_modules/7zip-bin/linux/x64/7za \
     a -tzip -mx=5 Планировщик-win-x64.zip win-unpacked/
   ```

Verify desktop with `cd artifacts/desktop && npx tsc -p tsconfig.json --noEmit`
(not `build`, which needs workflow-provided PORT/BASE_PATH).
