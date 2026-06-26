// Embeds build/icon.ico into the packaged planner.exe using resedit (pure JS,
// no wine required). electron-builder's own icon embedding relies on rcedit via
// wine, which is unavailable on Replit's Linux container, so the exe would
// otherwise keep the default Electron icon. Run this AFTER electron-builder.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { NtExecutable, NtExecutableResource, Resource, Data } from "resedit";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const exePath = path.join(__dirname, "release", "win-unpacked", "planner.exe");
const icoPath = path.join(__dirname, "build", "icon.ico");

if (!fs.existsSync(exePath)) {
  console.error(`[embed-icon] exe not found: ${exePath}`);
  process.exit(1);
}
if (!fs.existsSync(icoPath)) {
  console.error(`[embed-icon] ico not found: ${icoPath}`);
  process.exit(1);
}

const exe = NtExecutable.from(fs.readFileSync(exePath));
const res = NtExecutableResource.from(exe);
const iconFile = Data.IconFile.from(fs.readFileSync(icoPath));
const icons = iconFile.icons.map((i) => i.data);

// Replace every existing icon group in place (keeping its id/lang) so Windows
// Explorer — which shows the lowest-id group — picks up the new icon. If none
// exist, create group id 1 (en-US).
const existing = Resource.IconGroupEntry.fromEntries(res.entries);
if (existing.length > 0) {
  for (const g of existing) {
    Resource.IconGroupEntry.replaceIconsForResource(
      res.entries,
      g.id,
      g.lang,
      icons
    );
  }
  console.log(`[embed-icon] replaced ${existing.length} existing icon group(s)`);
} else {
  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    1,
    1033,
    icons
  );
  console.log("[embed-icon] no existing icon group; created group id 1");
}

res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log(`[embed-icon] icon embedded into ${exePath}`);
