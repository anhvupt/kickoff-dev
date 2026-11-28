import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import * as path from 'path';
import * as fs from 'fs/promises';
import { createWriteStream } from 'fs';
import archiver from 'archiver';
import Store from 'electron-store';
import sharp from 'sharp';
import { captureScreenshot, closeBrowser } from './screenshot-service';
import {
  VIDEO_EXTENSIONS,
  compressVideo,
  extractPoster,
  prepareVideoSession,
  probeDuration,
  replaceProcessedVideos,
  resolveFfmpegPath,
  saveProcessedVideos
} from './video-service';
import {
  TRANSCRIPT_MEDIA_EXTENSIONS,
  saveTranscriptSrt,
  transcribeMedia
} from './transcript-service';

const store = new Store<{
  urlCapture?: {
    defaultSizeMode?: 'custom' | 'presets';
    defaultPresets?: string[];
    defaultWidth?: number;
    defaultHeight?: number;
    savedUrlSets?: {
      id: string;
      name: string;
      urls: string[];
      createdAt?: number;
    }[];
  };
}>();

let mainWindow: BrowserWindow | null = null;

/** Base path for app resources: app dir when packaged, project root when dev */
function getAppResourcePath(...segments: string[]): string {
  const base = app.isPackaged ? app.getAppPath() : path.join(__dirname, '..');
  return path.join(base, ...segments);
}

function createWindow() {
  const preloadPath = app.isPackaged
    ? path.join(app.getAppPath(), 'dist', 'preload.js')
    : path.join(__dirname, 'preload.js');
  const indexPath = getAppResourcePath('src', 'renderer', 'index.html');

  mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      preload: preloadPath,
      nodeIntegration: false,
      contextIsolation: true
    },
    backgroundColor: '#0a0e27'
  });

  mainWindow.loadFile(indexPath);

  // Open DevTools in development
  if (process.env.NODE_ENV === 'development') {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', async () => {
  await closeBrowser();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async () => {
  await closeBrowser();
});

// IPC Handlers
ipcMain.handle('select-images', async () => {
  if (!mainWindow) return null;

  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: 'Images',
        extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp']
      }
    ]
  });

  if (result.canceled) return null;
  return result.filePaths;
});

ipcMain.handle('select-save-folder', async () => {
  if (!mainWindow) return null;

  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });

  if (result.canceled) return null;
  return result.filePaths[0];
});

ipcMain.handle(
  'process-images',
  async (event, { imagePaths, ratio, quality }) => {
    const results = [];

    for (const imagePath of imagePaths) {
      try {
        const image = sharp(imagePath);
        const metadata = await image.metadata();

        // Calculate new dimensions based on ratio
        const newWidth = Math.round((metadata.width || 0) * ratio);
        const newHeight = Math.round((metadata.height || 0) * ratio);

        // Process image
        const buffer = await image
          .resize(newWidth, newHeight, {
            fit: 'inside',
            withoutEnlargement: true
          })
          .jpeg({ quality: quality || 85 })
          .toBuffer();

        results.push({
          originalPath: imagePath,
          buffer: buffer,
          width: newWidth,
          height: newHeight,
          size: buffer.length,
          originalSize: (await fs.stat(imagePath)).size
        });
      } catch (error) {
        results.push({
          originalPath: imagePath,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }

    return results;
  }
);

ipcMain.handle(
  'save-images',
  async (event, { processedImages, saveFolder }) => {
    const savedPaths = [];

    for (let i = 0; i < processedImages.length; i++) {
      const image = processedImages[i];
      if (image.error) continue;

      const originalName = path.basename(
        image.originalPath,
        path.extname(image.originalPath)
      );
      const savePath = path.join(saveFolder, `${originalName}_minimized.jpg`);

      await fs.writeFile(savePath, image.buffer);
      savedPaths.push(savePath);
    }

    return savedPaths;
  }
);

ipcMain.handle('select-videos', async () => {
  if (!mainWindow) return null;

  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: 'Videos',
        extensions: VIDEO_EXTENSIONS
      }
    ]
  });

  if (result.canceled) return null;
  return result.filePaths;
});

ipcMain.handle(
  'process-videos',
  async (event, { videoPaths, ratio, quality }) => {
    const sessionDir = await prepareVideoSession();
    const results = [];

    for (let i = 0; i < videoPaths.length; i++) {
      const videoPath = videoPaths[i] as string;
      const base = path.basename(videoPath, path.extname(videoPath));
      const outputPath = path.join(sessionDir, `${i}_${base}_minimized.mp4`);
      const fileName = path.basename(videoPath);

      try {
        const processed = await compressVideo({
          input: videoPath,
          outputPath,
          ratio,
          quality,
          onProgress: (percent) => {
            event.sender.send('video-progress', {
              index: i,
              total: videoPaths.length,
              fileName,
              percent
            });
          }
        });
        results.push(processed);
      } catch (error) {
        results.push({
          originalPath: videoPath,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }

    return results;
  }
);

ipcMain.handle(
  'save-videos',
  async (_event, { processedVideos, saveFolder }) => {
    return saveProcessedVideos(processedVideos, saveFolder);
  }
);

ipcMain.handle('replace-videos', async (_event, { processedVideos }) => {
  return replaceProcessedVideos(processedVideos);
});

ipcMain.handle('get-video-preview', async (_event, videoPath: string) => {
  try {
    const [stat, duration, dataUrl] = await Promise.all([
      fs.stat(videoPath),
      probeDuration(resolveFfmpegPath(), videoPath),
      extractPoster(videoPath)
    ]);
    return { dataUrl, size: stat.size, duration };
  } catch (error) {
    console.error('Error reading video preview:', error);
    return null;
  }
});

ipcMain.handle('select-transcript-media', async () => {
  if (!mainWindow) return null;

  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      {
        name: 'Media',
        extensions: TRANSCRIPT_MEDIA_EXTENSIONS
      }
    ]
  });

  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle(
  'transcribe-media',
  async (event, { mediaPath }: { mediaPath: string }) => {
    return transcribeMedia({
      inputPath: mediaPath,
      onProgress: (step) => {
        event.sender.send('transcript-progress', { step });
      }
    });
  }
);

ipcMain.handle(
  'save-transcript-srt',
  async (
    _event,
    {
      srt,
      originalPath,
      saveFolder
    }: { srt: string; originalPath: string; saveFolder: string }
  ) => {
    return saveTranscriptSrt({ srt, originalPath, saveFolder });
  }
);

ipcMain.handle('replace-images', async (event, { processedImages }) => {
  const replacedPaths = [];

  for (const image of processedImages) {
    if (image.error) continue;

    const originalPath = image.originalPath;
    const ext = path.extname(originalPath);
    const backupPath = originalPath.replace(ext, `_backup${ext}`);

    // Create backup
    await fs.copyFile(originalPath, backupPath);

    // Replace original
    await fs.writeFile(originalPath, image.buffer);
    replacedPaths.push(originalPath);
  }

  return replacedPaths;
});

// Screenshot IPC Handlers
ipcMain.handle(
  'capture-screenshot',
  async (event, { url, width, height, fullPage, wait, extraWait, light }) => {
    try {
      // Validate URL
      if (!url) {
        throw new Error('URL is required');
      }

      try {
        new URL(url);
      } catch {
        throw new Error('Invalid URL format');
      }

      const buffer = await captureScreenshot(url, {
        width: width || 1200,
        height: height || 630,
        fullPage: fullPage || false,
        wait: wait || 'load',
        extraWait: extraWait || 0,
        light: light || false
      });

      // Convert buffer to base64 for data URL and array for IPC
      const base64 = buffer.toString('base64');
      const bufferArray = Array.from(buffer);

      return {
        success: true,
        buffer: bufferArray,
        dataUrl: `data:image/png;base64,${base64}`
      };
    } catch (error) {
      console.error('Screenshot error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
);

ipcMain.handle(
  'capture-screenshots-batch',
  async (event, { urls, width, height, fullPage, wait, extraWait, light }) => {
    const results = [];

    for (let i = 0; i < urls.length; i++) {
      const url = urls[i].trim();
      if (!url) continue;

      try {
        new URL(url);
      } catch {
        results.push({
          url,
          success: false,
          error: 'Invalid URL format'
        });
        continue;
      }

      try {
        const buffer = await captureScreenshot(url, {
          width: width || 1200,
          height: height || 630,
          fullPage: fullPage || false,
          wait: wait || 'load',
          extraWait: extraWait || 0,
          light: light || false
        });

        const base64 = buffer.toString('base64');
        const bufferArray = Array.from(buffer);

        results.push({
          url,
          success: true,
          buffer: bufferArray,
          dataUrl: `data:image/png;base64,${base64}`
        });
      } catch (error) {
        results.push({
          url,
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }

    return results;
  }
);

// Preset screen sizes
const PRESET_SCREEN_SIZES = {
  mobile: { name: 'Mobile', width: 375, height: 667 },
  tablet: { name: 'Tablet', width: 768, height: 1024 },
  laptop: { name: 'Laptop', width: 1366, height: 768 },
  desktop: { name: 'Desktop', width: 1920, height: 1080 }
};

ipcMain.handle(
  'capture-screenshot-presets',
  async (event, { url, presets, fullPage, wait, extraWait, light }) => {
    const results = [];

    // Validate URL
    if (!url) {
      return [{ success: false, error: 'URL is required' }];
    }

    try {
      new URL(url);
    } catch {
      return [{ success: false, error: 'Invalid URL format' }];
    }

    for (let i = 0; i < presets.length; i++) {
      const presetKey = presets[i];
      const preset =
        PRESET_SCREEN_SIZES[presetKey as keyof typeof PRESET_SCREEN_SIZES];

      if (!preset) {
        results.push({
          preset: presetKey,
          success: false,
          error: 'Invalid preset key'
        });
        continue;
      }

      try {
        const buffer = await captureScreenshot(url, {
          width: preset.width,
          height: preset.height,
          fullPage: fullPage || false,
          wait: wait || 'load',
          extraWait: extraWait || 0,
          light: light || false
        });

        const base64 = buffer.toString('base64');
        const bufferArray = Array.from(buffer);

        results.push({
          preset: presetKey,
          presetName: preset.name,
          success: true,
          buffer: bufferArray,
          dataUrl: `data:image/png;base64,${base64}`
        });
      } catch (error) {
        results.push({
          preset: presetKey,
          presetName: preset.name,
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }

    return results;
  }
);

ipcMain.handle('save-screenshot', async (event, { buffer, filename }) => {
  if (!mainWindow) return null;

  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: filename || `screenshot-${Date.now()}.png`,
    filters: [{ name: 'PNG Images', extensions: ['png'] }]
  });

  if (result.canceled || !result.filePath) return null;

  // Convert array back to buffer
  const bufferData = Buffer.from(buffer);
  await fs.writeFile(result.filePath, bufferData);
  return result.filePath;
});

// URL capture settings (electron-store)
ipcMain.handle('get-url-capture-settings', async () => {
  const urlCapture = store.get('urlCapture', {});
  return {
    defaultSizeMode: urlCapture.defaultSizeMode ?? 'custom',
    defaultPresets: urlCapture.defaultPresets ?? [],
    defaultWidth: urlCapture.defaultWidth ?? 1200,
    defaultHeight: urlCapture.defaultHeight ?? 630,
    savedUrlSets: urlCapture.savedUrlSets ?? []
  };
});

ipcMain.handle('set-url-capture-settings', async (event, settings) => {
  const current = store.get('urlCapture', {});
  if (settings.defaultSizeMode !== undefined)
    current.defaultSizeMode = settings.defaultSizeMode;
  if (settings.defaultPresets !== undefined)
    current.defaultPresets = settings.defaultPresets;
  if (settings.defaultWidth !== undefined)
    current.defaultWidth = settings.defaultWidth;
  if (settings.defaultHeight !== undefined)
    current.defaultHeight = settings.defaultHeight;
  store.set('urlCapture', current);
  return store.get('urlCapture');
});

// Saved URL sets
ipcMain.handle('get-saved-url-sets', async () => {
  const urlCapture = store.get('urlCapture', {});
  return urlCapture.savedUrlSets ?? [];
});

ipcMain.handle(
  'save-url-set',
  async (event, { name, urls }: { name: string; urls: string[] }) => {
    try {
      if (!name || !name.trim()) {
        throw new Error('Name is required');
      }
      if (!urls || !Array.isArray(urls) || urls.length === 0) {
        throw new Error('At least one URL is required');
      }

      const urlCapture = store.get('urlCapture', {});
      const sets = urlCapture.savedUrlSets ?? [];
      const id = Date.now().toString();
      sets.push({ id, name: name.trim(), urls, createdAt: Date.now() });
      store.set('urlCapture', { ...urlCapture, savedUrlSets: sets });
      console.log('URL set saved:', {
        id,
        name: name.trim(),
        urlCount: urls.length
      });
      return sets;
    } catch (error) {
      console.error('Error saving URL set:', error);
      throw error;
    }
  }
);

ipcMain.handle('delete-url-set', async (event, id: string) => {
  const urlCapture = store.get('urlCapture', {});
  const sets = (urlCapture.savedUrlSets ?? []).filter((s) => s.id !== id);
  store.set('urlCapture', { ...urlCapture, savedUrlSets: sets });
  return sets;
});

ipcMain.handle(
  'save-screenshots-zip',
  async (
    event,
    { entries }: { entries: { filename: string; buffer: number[] }[] }
  ) => {
    if (!mainWindow || !entries?.length) {
      return { success: false, error: 'No images to save' };
    }
    const result = await dialog.showSaveDialog(mainWindow, {
      defaultPath: 'screenshots.zip',
      filters: [{ name: 'ZIP Archives', extensions: ['zip'] }]
    });
    if (result.canceled || !result.filePath) {
      return { success: true, canceled: true };
    }
    return new Promise<{ success: boolean; path?: string; error?: string }>(
      (resolve) => {
        const out = createWriteStream(result.filePath!);
        const archive = archiver('zip', { zlib: { level: 9 } });
        out.on('close', () =>
          resolve({ success: true, path: result.filePath! })
        );
        archive.on('error', (err: Error) =>
          resolve({ success: false, error: err.message })
        );
        archive.pipe(out);
        for (const e of entries) {
          archive.append(Buffer.from(e.buffer), { name: e.filename });
        }
        archive.finalize();
      }
    );
  }
);

ipcMain.handle('get-image-preview', async (event, imagePath) => {
  try {
    const buffer = await fs.readFile(imagePath);
    const base64 = buffer.toString('base64');
    const ext = path.extname(imagePath).toLowerCase().slice(1);
    const mimeType =
      {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp',
        gif: 'image/gif',
        bmp: 'image/bmp'
      }[ext] || 'image/jpeg';

    return `data:${mimeType};base64,${base64}`;
  } catch (error) {
    console.error('Error reading image preview:', error);
    return null;
  }
});
