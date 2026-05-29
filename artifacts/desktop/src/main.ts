import { app, BrowserWindow, dialog } from "electron";
import { createServer } from "http";
import path from "path";
import { initStorage } from "./server/storage";
import { createApp } from "./server/index";

let mainWindow: BrowserWindow | null = null;

async function startServer(frontendPath: string): Promise<number> {
  initStorage(app.getPath("userData"));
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

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  try {
    const frontendPath = app.isPackaged
      ? path.join(process.resourcesPath, "frontend")
      : path.join(__dirname, "..", "resources", "frontend");

    const port = await startServer(frontendPath);
    createWindow(port);
  } catch (err) {
    dialog.showErrorBox(
      "Ошибка запуска",
      `Не удалось запустить сервер:\n\n${err instanceof Error ? err.message : String(err)}`
    );
    app.quit();
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      app.relaunch();
      app.quit();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
