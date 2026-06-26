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

// 64x64 calming sky-blue rounded-square app icon (calendar + checklist glyph),
// embedded as a data URL so there are no packaging/path concerns across dev and
// production. Used for both the system tray and the window icon.
const APP_ICON_DATA_URL =
  "data:image/png;base64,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";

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
  const icon = nativeImage.createFromDataURL(APP_ICON_DATA_URL);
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
    icon: nativeImage.createFromDataURL(APP_ICON_DATA_URL),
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

// Ensure only one instance of the app runs. A second launch (e.g. the user
// double-clicks the exe again while it is hidden in the tray) must not spawn a
// duplicate window — instead we focus the already-running window.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

app.on("second-instance", () => {
  restoreWindow();
});

if (gotSingleInstanceLock) app.whenReady().then(async () => {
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
