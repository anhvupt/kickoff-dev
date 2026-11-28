import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  selectImages: () => ipcRenderer.invoke('select-images'),
  selectSaveFolder: () => ipcRenderer.invoke('select-save-folder'),
  processImages: (data: {
    imagePaths: string[];
    ratio: number;
    quality: number;
  }) => ipcRenderer.invoke('process-images', data),
  saveImages: (data: { processedImages: any[]; saveFolder: string }) =>
    ipcRenderer.invoke('save-images', data),
  replaceImages: (data: { processedImages: any[] }) =>
    ipcRenderer.invoke('replace-images', data),
  selectVideos: () => ipcRenderer.invoke('select-videos'),
  processVideos: (data: {
    videoPaths: string[];
    ratio: number;
    quality: number;
  }) => ipcRenderer.invoke('process-videos', data),
  saveVideos: (data: { processedVideos: any[]; saveFolder: string }) =>
    ipcRenderer.invoke('save-videos', data),
  replaceVideos: (data: { processedVideos: any[] }) =>
    ipcRenderer.invoke('replace-videos', data),
  getVideoPreview: (videoPath: string) =>
    ipcRenderer.invoke('get-video-preview', videoPath),
  onVideoProgress: (
    callback: (data: {
      index: number;
      total: number;
      fileName: string;
      percent: number;
    }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: {
        index: number;
        total: number;
        fileName: string;
        percent: number;
      }
    ) => callback(data);
    ipcRenderer.on('video-progress', listener);
    return () => ipcRenderer.removeListener('video-progress', listener);
  },
  selectTranscriptMedia: () => ipcRenderer.invoke('select-transcript-media'),
  transcribeMedia: (data: { mediaPath: string }) =>
    ipcRenderer.invoke('transcribe-media', data),
  saveTranscriptSrt: (data: {
    srt: string;
    originalPath: string;
    saveFolder: string;
  }) => ipcRenderer.invoke('save-transcript-srt', data),
  onTranscriptProgress: (
    callback: (data: { step: 'extracting' | 'transcribing' }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { step: 'extracting' | 'transcribing' }
    ) => callback(data);
    ipcRenderer.on('transcript-progress', listener);
    return () => ipcRenderer.removeListener('transcript-progress', listener);
  },
  captureScreenshot: (data: {
    url: string;
    width?: number;
    height?: number;
    fullPage?: boolean;
    wait?: string;
    extraWait?: number;
    light?: boolean;
  }) => ipcRenderer.invoke('capture-screenshot', data),
  captureScreenshotsBatch: (data: {
    urls: string[];
    width?: number;
    height?: number;
    fullPage?: boolean;
    wait?: string;
    extraWait?: number;
    light?: boolean;
  }) => ipcRenderer.invoke('capture-screenshots-batch', data),
  captureScreenshotPresets: (data: {
    url: string;
    presets: string[];
    fullPage?: boolean;
    wait?: string;
    extraWait?: number;
    light?: boolean;
  }) => ipcRenderer.invoke('capture-screenshot-presets', data),
  saveScreenshot: (data: { buffer: ArrayBuffer; filename?: string }) =>
    ipcRenderer.invoke('save-screenshot', data),
  getImagePreview: (imagePath: string) =>
    ipcRenderer.invoke('get-image-preview', imagePath),
  getUrlCaptureSettings: () => ipcRenderer.invoke('get-url-capture-settings'),
  setUrlCaptureSettings: (settings: {
    defaultSizeMode?: 'custom' | 'presets';
    defaultPresets?: string[];
    defaultWidth?: number;
    defaultHeight?: number;
  }) => ipcRenderer.invoke('set-url-capture-settings', settings),
  getSavedUrlSets: () => ipcRenderer.invoke('get-saved-url-sets'),
  saveUrlSet: (data: { name: string; urls: string[] }) =>
    ipcRenderer.invoke('save-url-set', data),
  deleteUrlSet: (id: string) => ipcRenderer.invoke('delete-url-set', id),
  saveScreenshotsZip: (data: {
    entries: { filename: string; buffer: number[] }[];
  }) => ipcRenderer.invoke('save-screenshots-zip', data)
});
