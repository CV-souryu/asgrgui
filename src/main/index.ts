import { app, BrowserWindow } from "electron";
import path from "path";

const devServerUrl = process.env.VITE_DEV_SERVER_URL ?? "http://localhost:5173";

const originalStderrWrite = process.stderr.write.bind(process.stderr);
type StderrCallback = (err?: Error | null) => void;
process.stderr.write = ((
  chunk: string | Uint8Array,
  encoding?: BufferEncoding | StderrCallback,
  cb?: StderrCallback
) => {
  const text = chunk instanceof Buffer ? chunk.toString() : String(chunk);
  if (text.includes("libpng warning: iCCP")) {
    return true;
  }

  if (typeof encoding === "function") {
    return originalStderrWrite(chunk, encoding);
  }

  return originalStderrWrite(chunk, encoding, cb);
}) as typeof process.stderr.write;

const createWindow = () => {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  if (app.isPackaged) {
    const rendererPath = path.join(__dirname, "..", "renderer", "index.html");
    win.loadFile(rendererPath);
  } else {
    win.loadURL(devServerUrl);
  }
};

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
