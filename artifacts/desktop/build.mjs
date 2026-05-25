import { execSync } from "child_process";
import { build } from "esbuild";
import { fileURLToPath } from "url";
import path from "path";
import fs from "fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..", "..");

// Step 1: Build the React frontend
console.log("Building frontend...");
execSync("pnpm --filter @workspace/planner run build:desktop", {
  stdio: "inherit",
  cwd: root,
});
console.log("Frontend built.\n");

// Ensure dist directory exists
fs.mkdirSync(path.join(__dirname, "dist"), { recursive: true });

// Step 2: Bundle Electron main process + server
console.log("Bundling main process + server...");
await build({
  entryPoints: [path.join(__dirname, "src/main.ts")],
  bundle: true,
  platform: "node",
  target: "node20",
  outfile: path.join(__dirname, "dist/main.js"),
  external: ["electron"],
  format: "cjs",
  sourcemap: false,
  minify: false,
  define: { "process.env.NODE_ENV": '"production"' },
  tsconfig: path.join(__dirname, "tsconfig.json"),
});
console.log("Main process bundled.\n");

// Step 3: Bundle preload script
console.log("Bundling preload...");
await build({
  entryPoints: [path.join(__dirname, "src/preload.ts")],
  bundle: true,
  platform: "node",
  target: "node20",
  outfile: path.join(__dirname, "dist/preload.js"),
  external: ["electron"],
  format: "cjs",
  sourcemap: false,
  tsconfig: path.join(__dirname, "tsconfig.json"),
});
console.log("Preload bundled.\n");

console.log("All builds complete!");
console.log("Run 'pnpm dist:win' to package for Windows.");
console.log("Run 'pnpm dist:linux' to package for Linux.");
