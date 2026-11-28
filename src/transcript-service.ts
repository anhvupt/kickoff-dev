import { spawn } from 'child_process';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { resolveFfmpegPath, VIDEO_EXTENSIONS } from './video-service';

export const WHISPER_MODEL = 'mlx-community/whisper-large-v3-turbo';
export const WHISPER_LANGUAGE = 'vi';
export const WHISPER_VENV_RELATIVE = path.join('.venvs', 'mlx-whisper');

export const TRANSCRIPT_MEDIA_EXTENSIONS = [
  ...VIDEO_EXTENSIONS,
  'mp3',
  'm4a',
  'wav'
];

export type TranscriptProgressStep = 'extracting' | 'transcribing';

export interface TranscriptResult {
  originalPath: string;
  text: string;
  srt: string;
  error?: string;
}

export function whisperVenvDir(homeDir: string = os.homedir()): string {
  return path.join(homeDir, WHISPER_VENV_RELATIVE);
}

export function resolveWhisperBinary(homeDir: string = os.homedir()): string {
  return path.join(whisperVenvDir(homeDir), 'bin', 'mlx_whisper');
}

/** Display path used in user-facing errors (tilde form). */
export function whisperVenvDisplayPath(): string {
  return `~/${WHISPER_VENV_RELATIVE.split(path.sep).join('/')}`;
}

export function buildExtractAudioArgs(
  inputPath: string,
  outputWavPath: string
): string[] {
  return [
    '-y',
    '-hide_banner',
    '-i',
    inputPath,
    '-vn',
    '-acodec',
    'pcm_s16le',
    '-ar',
    '16000',
    '-ac',
    '1',
    outputWavPath
  ];
}

export function buildWhisperArgs(options: {
  audioPath: string;
  outputDir: string;
  outputName: string;
}): string[] {
  return [
    options.audioPath,
    '--model',
    WHISPER_MODEL,
    '--language',
    WHISPER_LANGUAGE,
    '--output-format',
    'srt',
    '--output-dir',
    options.outputDir,
    '--output-name',
    options.outputName,
    '--verbose',
    'False'
  ];
}

export function srtToPlainText(srt: string): string {
  const lines = srt.replace(/^\uFEFF/, '').split(/\r?\n/);
  const spoken: string[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\d+$/.test(line)) continue;
    if (
      /^\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(
        line
      )
    ) {
      continue;
    }
    spoken.push(line);
  }

  return spoken.join('\n');
}

export async function assertWhisperAvailable(
  whisperBinary: string = resolveWhisperBinary()
): Promise<void> {
  try {
    await fs.access(whisperBinary);
  } catch {
    throw new Error(
      `mlx-whisper is not installed at ${whisperVenvDisplayPath()}. Install it on this Mac, then try again.`
    );
  }
}

function runProcess(
  command: string,
  args: string[],
  label: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';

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
      reject(new Error(tail || `${label} exited with code ${code}`));
    });
  });
}

export async function transcribeMedia(options: {
  inputPath: string;
  whisperBinary?: string;
  ffmpegPath?: string;
  onProgress?: (step: TranscriptProgressStep) => void;
}): Promise<TranscriptResult> {
  const whisperBinary = options.whisperBinary ?? resolveWhisperBinary();
  let tempDir: string | null = null;

  try {
    await assertWhisperAvailable(whisperBinary);

    const ffmpegPath = options.ffmpegPath ?? resolveFfmpegPath();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kickoff-transcript-'));
    const wavPath = path.join(tempDir, 'audio.wav');
    const outputName = 'transcript';

    options.onProgress?.('extracting');
    await runProcess(
      ffmpegPath,
      buildExtractAudioArgs(options.inputPath, wavPath),
      'ffmpeg'
    );

    options.onProgress?.('transcribing');
    await runProcess(
      whisperBinary,
      buildWhisperArgs({
        audioPath: wavPath,
        outputDir: tempDir,
        outputName
      }),
      'mlx_whisper'
    );

    const srtPath = path.join(tempDir, `${outputName}.srt`);
    const srt = await fs.readFile(srtPath, 'utf8');
    const text = srtToPlainText(srt);

    return {
      originalPath: options.inputPath,
      text,
      srt
    };
  } catch (error) {
    return {
      originalPath: options.inputPath,
      text: '',
      srt: '',
      error: error instanceof Error ? error.message : 'Unknown error'
    };
  } finally {
    if (tempDir) {
      await fs
        .rm(tempDir, { recursive: true, force: true })
        .catch(() => undefined);
    }
  }
}

export async function saveTranscriptSrt(options: {
  srt: string;
  originalPath: string;
  saveFolder: string;
}): Promise<string> {
  const base = path.basename(
    options.originalPath,
    path.extname(options.originalPath)
  );
  const savePath = path.join(options.saveFolder, `${base}.srt`);
  await fs.writeFile(savePath, options.srt, 'utf8');
  return savePath;
}
