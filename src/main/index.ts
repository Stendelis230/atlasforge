import { app, BrowserWindow, ipcMain, dialog, Menu, shell } from 'electron';
import { Worker } from 'worker_threads';
import path from 'path';
import fs from 'fs';
import { runPipeline, PipelineOptions } from './pipeline';

const IMAGE_EXT = /\.(png|jpg|jpeg|webp)$/i;

function collectImages(dirPath: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) results.push(...collectImages(full));
    else if (IMAGE_EXT.test(entry.name)) results.push(full);
  }
  return results;
}

// --- Modo CLI ---
function parseCliArgs(): PipelineOptions | null {
  const args = process.argv.slice(2);
  if (!args.includes('--cli')) return null;

  const get = (flag: string) => {
    const i = args.indexOf(flag);
    return i !== -1 ? args[i + 1] : undefined;
  };

  const input = get('--input');
  if (!input) { process.stderr.write('--input required\n'); process.exit(1); }

  const output   = get('--output') ?? input;
  const VALID_SIZES = [512, 1024, 2048, 4096];
  const rawW = parseInt(get('--width') ?? get('--size') ?? '2048', 10);
  const rawH = parseInt(get('--height') ?? get('--size') ?? '2048', 10);
  const canvasW = VALID_SIZES.includes(rawW) ? rawW : 2048;
  const canvasH = VALID_SIZES.includes(rawH) ? rawH : 2048;
  const padding  = parseInt(get('--padding') ?? '2', 10);
  const trim     = !args.includes('--no-trim');
  const godot    = args.includes('--godot');

  return {
    imagePaths: collectImages(input),
    outputDir: output,
    canvasW,
    canvasH,
    padding,
    trim,
    godot,
  };
}

const cliOpts = parseCliArgs();

if (cliOpts) {
  app.whenReady().then(async () => {
    try {
      const result = await runPipeline(cliOpts);
      process.stdout.write(JSON.stringify({
        ok: true,
        sprites: result.spriteCount,
        unpacked: result.unpackedCount,
        ms: result.elapsedMs,
      }) + '\n');
    } catch (e) {
      process.stderr.write((e as Error).message + '\n');
      process.exit(1);
    }
    app.quit();
  });
} else {
  // --- Modo GUI ---
  function buildMenu(win: BrowserWindow): void {
    const isDev = !app.isPackaged;
    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: 'File',
        submenu: [
          {
            label: 'Open Folder…',
            accelerator: 'CmdOrCtrl+O',
            click: async () => {
              const { canceled, filePaths } = await dialog.showOpenDialog(win, {
                title: 'Select sprites folder',
                properties: ['openDirectory'],
              });
              if (!canceled && filePaths[0]) win.webContents.send('menu:openFolder', filePaths[0]);
            },
          },
          {
            label: 'Export Atlas',
            accelerator: 'CmdOrCtrl+E',
            click: () => win.webContents.send('menu:export'),
          },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      {
        label: 'View',
        submenu: [
          { role: 'zoomIn',    accelerator: 'CmdOrCtrl+=' },
          { role: 'zoomOut',   accelerator: 'CmdOrCtrl+-' },
          { role: 'resetZoom', accelerator: 'CmdOrCtrl+0' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          ...(isDev ? [
            { type: 'separator' as const },
            { role: 'toggleDevTools' as const },
          ] : []),
        ],
      },
      {
        label: 'Help',
        submenu: [
          {
            label: 'Getting Started Guide',
            accelerator: 'CmdOrCtrl+Shift+H',
            click: () => win.webContents.send('menu:guide', 'overview'),
          },
          { type: 'separator' },
          {
            label: 'About AtlasForge',
            click: () => {
              dialog.showMessageBox(win, {
                type: 'info',
                title: 'About AtlasForge',
                message: 'AtlasForge',
                detail: `Version ${app.getVersion()}\n\n2D Sprite Atlas Packer for Godot and other game engines.\n\nMaxRects algorithm with 90° rotation optimization.\nSupports PNG, JPG, WEBP.`,
                buttons: ['OK'],
              });
            },
          },
          {
            label: 'View on GitHub',
            click: () => shell.openExternal('https://github.com/joaquinstendelis/atlasforge'),
          },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  function createWindow(): BrowserWindow {
    const win = new BrowserWindow({
      width: 1200,
      height: 800,
      webPreferences: {
        contextIsolation: true,
        preload: path.join(__dirname, 'preload.js'),
      },
    });
    win.loadFile(path.join(__dirname, '..', '..', 'src', 'renderer', 'index.html'));
    buildMenu(win);
    return win;
  }

  app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  ipcMain.handle('pipeline:run', (_event, options: PipelineOptions) => {
    return new Promise((resolve, reject) => {
      const worker = new Worker(path.join(__dirname, 'pipeline.worker.js'), {
        workerData: { ...options, resourcesPath: process.resourcesPath ?? '' },
      });
      worker.once('message', ({ ok, result, error }) => {
        worker.terminate();
        if (ok) resolve(result); else reject(new Error(error));
      });
      worker.once('error', (err) => { worker.terminate(); reject(err); });
    });
  });

  ipcMain.handle('dialog:selectOutputFolder', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Select output folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    return canceled ? null : filePaths[0];
  });

  ipcMain.handle('folder:getImages', (_event, inputPath: string) => {
    try {
      const stat = fs.statSync(inputPath);
      if (stat.isDirectory()) return { paths: collectImages(inputPath), error: null };
      if (IMAGE_EXT.test(inputPath)) return { paths: [inputPath], error: null };
      return { paths: [], error: null };
    } catch (e) {
      return { paths: [], error: (e as Error).message };
    }
  });
}
