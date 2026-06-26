// Windows packaging orchestrator for Replit's Linux container.
//
// electron-builder cannot fully package for Windows here: its signing step
// shells out to wine (unavailable), so it exits non-zero AFTER populating
// release/win-unpacked but BEFORE embedding the exe icon (rcedit/wine) or
// producing the final zip. This script drives the whole flow deterministically:
//   1. run electron-builder (tolerate the expected wine/sign failure)
//   2. verify release/win-unpacked was produced
//   3. embed build/icon.ico into planner.exe via resedit (pure JS, no wine)
//   4. zip win-unpacked into release/Планировщик.zip via 7zip-bin
// Run AFTER build.mjs (the dist:win npm script does: node build.mjs && this).
import { execSync, spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import sevenBin from "7zip-bin";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const releaseDir = path.join(__dirname, "release");
const unpackedDir = path.join(releaseDir, "win-unpacked");
const exePath = path.join(unpackedDir, "planner.exe");

// 1. electron-builder — expected to exit non-zero at the wine signing step.
console.log("[package-win] running electron-builder (sign step may fail; that is expected on Linux)...");
const eb = spawnSync("npx", ["electron-builder", "--win", "zip", "--x64"], {
  cwd: __dirname,
  stdio: "inherit",
});
if (eb.status !== 0) {
  console.log(`[package-win] electron-builder exited ${eb.status} (likely the wine sign step). Continuing.`);
}

// 2. Verify the unpacked app was produced.
if (!fs.existsSync(exePath)) {
  console.error(`[package-win] FATAL: ${exePath} was not produced; cannot continue.`);
  process.exit(1);
}

// 3. Embed the app icon into the exe (pure-JS, no wine).
console.log("[package-win] embedding icon into planner.exe...");
execSync("node embed-icon.mjs", { cwd: __dirname, stdio: "inherit" });

// 4. Zip the unpacked app under a clear, branded name.
const zipPath = path.join(releaseDir, "Планировщик.zip");
if (fs.existsSync(zipPath)) fs.rmSync(zipPath);
console.log("[package-win] creating zip...");
const zip = spawnSync(
  sevenBin.path7za,
  ["a", "-tzip", "-mx=5", zipPath, "win-unpacked/"],
  { cwd: releaseDir, stdio: "inherit" }
);
if (zip.status !== 0) {
  console.error(`[package-win] FATAL: zip step failed (status ${zip.status}).`);
  process.exit(1);
}

console.log(`[package-win] done. Distributable: ${zipPath}`);
