import { app, BrowserWindow, dialog, Tray, Menu, nativeImage } from "electron";
import { createServer } from "http";
import path from "path";
import { initStorage } from "./server/storage";
import { createApp } from "./server/index";
import { setCleanerUserDataDir } from "./server/lib/clean-description";
import { setStudyPlansUserDataDir } from "./server/lib/study-plan";

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
// Distinguishes a real quit (menu "Выйти полностью" / app.quit) from a window
// close that should only hide the window to the system tray.
let isQuitting = false;

// 32x32 indigo rounded-square tray icon with a white checkmark, embedded as a
// data URL so there are no packaging/path concerns across dev and production.
const TRAY_ICON_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAhUlEQVR4nO3TsQ2AMAxE0UxHy/4DMAe0UTDk7LONRHxSWv4rTGu1yfbtOJn3SZTCRMUhRHR8ilgbkBV/RBTgd4B+6YBxqQBpaQA0rgYgH9TEKYD0YW2cBvQBS9x0A+jQezEdoVec+gs84hQAOcpwgMe7ATIRYrwAWYjXeDQCintjTNGldgH2/nVamIgKRgAAAABJRU5ErkJggg==";

async function startServer(frontendPath: string): Promise<number> {
  const userData = app.getPath("userData");
  initStorage(userData);
  // Point the description cleaner and study-plan store at the app's userData dir.
  setCleanerUserDataDir(userData);
  setStudyPlansUserDataDir(userData);
  const expressApp = createApp(frontendPath);
  return new Promise((resolve, reject) => {
    const server = createServer(expressApp);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        resolve(addr.port);
      } else {
        reject(new Error("Failed to get server port"));
      }
    });
    server.on("error", reject);
  });
}

// Restores the window from the tray, preserving its previous size and position
// (hide/show keeps the BrowserWindow bounds intact — no manual save/restore needed).
function restoreWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// Creates the system tray icon with a context menu. The tray lets the user bring
// the app back ("Развернуть") or quit for real ("Выйти полностью") after the
// window has been hidden by the close button.
function createTray(): void {
  if (tray) return;
  const icon = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL);
  tray = new Tray(icon);
  tray.setToolTip("Планировщик");

  const contextMenu = Menu.buildFromTemplate([
    { label: "Развернуть", click: () => restoreWindow() },
    { type: "separator" },
    {
      label: "Выйти полностью",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(contextMenu);

  // Single click on the tray icon restores the window.
  tray.on("click", () => restoreWindow());
}

function createWindow(port: number): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
    title: "Планировщик",
    show: false,
  });

  mainWindow.maximize();
  mainWindow.show();

  mainWindow.loadURL(`http://127.0.0.1:${port}`);

  // Intercept the window close button: instead of quitting, hide the window to
  // the tray. Only an explicit quit (isQuitting) is allowed to close it.
  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  // Remove the default application menu bar (File / Edit / View / Window / Help).
  Menu.setApplicationMenu(null);

  try {
    const frontendPath = app.isPackaged
      ? path.join(process.resourcesPath, "frontend")
      : path.join(__dirname, "..", "resources", "frontend");

    const port = await startServer(frontendPath);
    createWindow(port);
    createTray();
  } catch (err) {
    dialog.showErrorBox(
      "Ошибка запуска",
      `Не удалось запустить сервер:\n\n${err instanceof Error ? err.message : String(err)}`
    );
    app.quit();
  }

  app.on("activate", () => {
    // On reactivation, restore the hidden window if it still exists; otherwise
    // relaunch the app.
    if (mainWindow) {
      restoreWindow();
    } else if (BrowserWindow.getAllWindows().length === 0) {
      app.relaunch();
      app.quit();
    }
  });
});

// Mark a real quit so the close handler lets the window close.
app.on("before-quit", () => {
  isQuitting = true;
});

// With minimize-to-tray, closing the window must NOT quit the app — the app keeps
// running in the tray until the user explicitly chooses "Выйти полностью".
app.on("window-all-closed", () => {
  // Intentionally left empty: do not quit when the window is hidden/closed.
});
