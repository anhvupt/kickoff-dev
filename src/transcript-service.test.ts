import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import {
  buildExtractAudioArgs,
  buildWhisperArgs,
  srtToPlainText,
  transcribeMedia,
  WHISPER_LANGUAGE,
  WHISPER_MODEL,
  whisperVenvDisplayPath
} from './transcript-service';

describe('transcript-service', () => {
  it('TR-1: builds mlx_whisper command with turbo model, vi, and srt', () => {
    const args = buildWhisperArgs({
      audioPath: '/tmp/audio.wav',
      outputDir: '/tmp/out',
      outputName: 'meeting'
    });

    assert.equal(args[0], '/tmp/audio.wav');
    assert.ok(args.includes('--model'));
    assert.equal(args[args.indexOf('--model') + 1], WHISPER_MODEL);
    assert.equal(WHISPER_MODEL, 'mlx-community/whisper-large-v3-turbo');
    assert.ok(args.includes('--language'));
    assert.equal(args[args.indexOf('--language') + 1], WHISPER_LANGUAGE);
    assert.equal(WHISPER_LANGUAGE, 'vi');
    assert.ok(args.includes('--output-format'));
    assert.equal(args[args.indexOf('--output-format') + 1], 'srt');
    assert.ok(args.includes('--output-dir'));
    assert.equal(args[args.indexOf('--output-dir') + 1], '/tmp/out');
    assert.ok(args.includes('--output-name'));
    assert.equal(args[args.indexOf('--output-name') + 1], 'meeting');
  });

  it('TR-2: builds ffmpeg args for 16 kHz mono wav without video', () => {
    const args = buildExtractAudioArgs('/movies/meeting.mp4', '/tmp/audio.wav');

    assert.ok(args.includes('-vn'));
    assert.ok(args.includes('-ar'));
    assert.equal(args[args.indexOf('-ar') + 1], '16000');
    assert.ok(args.includes('-ac'));
    assert.equal(args[args.indexOf('-ac') + 1], '1');
    assert.equal(args[args.length - 1], '/tmp/audio.wav');
    assert.ok(args[args.length - 1].endsWith('.wav'));
  });

  it('TR-3: converts srt to plain text without cues or timestamps', () => {
    const srt = `1
00:00:00,000 --> 00:00:01,500
Xin chào

2
00:00:01,500 --> 00:00:03,000
mọi người
`;
    const text = srtToPlainText(srt);
    assert.equal(text, 'Xin chào\nmọi người');
    assert.ok(!text.includes('-->'));
    assert.ok(!/^\d+$/m.test(text));
  });

  it('TR-4: missing whisper binary errors with venv path and leaves no wav', async () => {
    const before = await fs.readdir(os.tmpdir());
    const missingBinary = path.join(
      os.tmpdir(),
      `missing-mlx-whisper-${Date.now()}`,
      'bin',
      'mlx_whisper'
    );

    const result = await transcribeMedia({
      inputPath: '/tmp/does-not-matter.mp4',
      whisperBinary: missingBinary
    });

    assert.ok(result.error);
    assert.ok(
      result.error.includes(whisperVenvDisplayPath()) ||
        result.error.includes('~/.venvs/mlx-whisper')
    );

    const after = await fs.readdir(os.tmpdir());
    const leftover = after.filter(
      (name) => name.startsWith('kickoff-transcript-') && !before.includes(name)
    );
    assert.deepEqual(leftover, []);
  });
});
