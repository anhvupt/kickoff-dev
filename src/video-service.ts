import { spawn } from 'child_process';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import ffmpegStatic from 'ffmpeg-static';

export const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'];

export interface ProcessedVideo {
  originalPath: string;
  outputPath?: string;
  size?: number;
  originalSize?: number;
  error?: string;
}

export function resolveFfmpegPath(): string {
  if (!ffmpegStatic) {
    throw new Error('ffmpeg binary is missing. Reinstall dependencies.');
  }
  return ffmpegStatic.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked');
}

/** Map the 50–100 quality slider onto an x264 CRF (18 = high, 32 = small). */
export function qualityToCrf(quality: number): number {
  const q = Math.min(100, Math.max(50, quality));
  return Math.round(32 - ((q - 50) / 50) * 14);
}

function scaleFilter(ratio: number): string {
  const r = Math.min(1, Math.max(0.1, ratio));
  return `scale=trunc(iw*${r}/2)*2:trunc(ih*${r}/2)*2`;
}

function parseTimestamp(value: string): number {
  const match = value.trim().match(/(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function runFfmpeg(
  ffmpegPath: string,
  args: string[],
  onStdout?: (chunk: string) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';

    proc.stdout.on('data', (chunk: Buffer) => onStdout?.(chunk.toString()));
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 12000) stderr = stderr.slice(-12000);
    });
    proc.on('error', (error) => reject(error));
    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      const tail = stderr.trim().split('\n').slice(-3).join(' ').trim();
      reject(new Error(tail || `ffmpeg exited with code ${code}`));
    });
  });
}

export function probeDuration(ffmpegPath: string, input: string): Promise<number> {
  return new Promise((resolve) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-i', input], {
      stdio: ['ignore', 'ignore', 'pipe']
    });
    let stderr = '';
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const finish = () => {
      const match = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (!match) {
        resolve(0);
        return;
      }
      resolve(Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]));
    };
    proc.on('error', () => resolve(0));
    proc.on('close', finish);
  });
}

let sessionDir: string | null = null;

export async function prepareVideoSession(): Promise<string> {
  if (sessionDir) {
    await fs.rm(sessionDir, { recursive: true, force: true }).catch(() => undefined);
  }
  sessionDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kickoff-video-'));
  return sessionDir;
}

export async function compressVideo(options: {
  input: string;
  outputPath: string;
  ratio: number;
  quality: number;
  onProgress?: (percent: number) => void;
}): Promise<ProcessedVideo> {
  const ffmpegPath = resolveFfmpegPath();
  const originalSize = (await fs.stat(options.input)).size;
  const duration = await probeDuration(ffmpegPath, options.input);
  const crf = qualityToCrf(options.quality);

  let progressBuffer = '';
  await runFfmpeg(
    ffmpegPath,
    [
      '-y',
      '-hide_banner',
      '-i',
      options.input,
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-vf',
      scaleFilter(options.ratio),
      '-c:v',
      'libx264',
      '-crf',
      String(crf),
      '-preset',
      'fast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      '-progress',
      'pipe:1',
      '-nostats',
      options.outputPath
    ],
    (chunk) => {
      progressBuffer += chunk;
      const lines = progressBuffer.split(/\r?\n/);
      progressBuffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line.startsWith('out_time=') && duration > 0) {
          const current = parseTimestamp(line.slice('out_time='.length));
          options.onProgress?.(Math.min(99, (current / duration) * 100));
        } else if (line === 'progress=end') {
          options.onProgress?.(100);
        }
      }
    }
  );

  const size = (await fs.stat(options.outputPath)).size;
  return {
    originalPath: options.input,
    outputPath: options.outputPath,
    size,
    originalSize
  };
}

export async function extractPoster(input: string): Promise<string | null> {
  const ffmpegPath = resolveFfmpegPath();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kickoff-poster-'));
  const posterPath = path.join(dir, 'poster.jpg');
  try {
    await runFfmpeg(ffmpegPath, [
      '-y',
      '-hide_banner',
      '-ss',
      '0',
      '-i',
      input,
      '-frames:v',
      '1',
      '-vf',
      'scale=320:-2',
      posterPath
    ]);
    const buffer = await fs.readFile(posterPath);
    return `data:image/jpeg;base64,${buffer.toString('base64')}`;
  } catch {
    return null;
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function saveProcessedVideos(
  videos: ProcessedVideo[],
  saveFolder: string
): Promise<string[]> {
  const saved: string[] = [];
  for (const video of videos) {
    if (video.error || !video.outputPath) continue;
    const savePath = path.join(saveFolder, path.basename(video.outputPath));
    await fs.copyFile(video.outputPath, savePath);
    saved.push(savePath);
    await fs.unlink(video.outputPath).catch(() => undefined);
  }
  return saved;
}

export async function replaceProcessedVideos(
  videos: ProcessedVideo[]
): Promise<string[]> {
  const replaced: string[] = [];
  for (const video of videos) {
    if (video.error || !video.outputPath) continue;

    const ext = path.extname(video.originalPath);
    const backupPath = video.originalPath.replace(ext, `_backup${ext}`);
    await fs.copyFile(video.originalPath, backupPath);

    const dir = path.dirname(video.originalPath);
    const base = path.basename(video.originalPath, ext);
    const dest =
      ext.toLowerCase() === '.mp4'
        ? video.originalPath
        : path.join(dir, `${base}.mp4`);
    const tempDest = `${dest}.minimizing`;

    await fs.copyFile(video.outputPath, tempDest);
    if (dest !== video.originalPath) {
      await fs.unlink(video.originalPath);
    }
    await fs.rename(tempDest, dest);
    await fs.unlink(video.outputPath).catch(() => undefined);
    replaced.push(dest);
  }
  return replaced;
}
