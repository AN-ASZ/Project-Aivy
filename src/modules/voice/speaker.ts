import { spawn } from 'node:child_process';
import { config } from '../../config/env.js';

const TTS_TIMEOUT = 15_000;
const MAX_RETRIES = 2;

export function textToSpeech(text: string, attempt = 1): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proc = spawn('edge-tts', [
      '--voice', config.voice.name,
      '--text', text,
      '--write-media', '-',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    const chunks: Buffer[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        proc.kill();
        reject(new Error('TTS timeout'));
      }
    }, TTS_TIMEOUT);

    proc.stdout.on('data', (c: Buffer) => chunks.push(c));
    proc.stdout.on('error', (err) => {
      if (!settled) { settled = true; clearTimeout(timer); reject(err); }
    });

    proc.on('error', (err) => {
      if (!settled) { settled = true; clearTimeout(timer); reject(err); }
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      if (code !== 0 || chunks.length === 0) {
        settled = true;
        if (attempt < MAX_RETRIES) {
          resolve(textToSpeech(text, attempt + 1));
        } else {
          reject(new Error(`TTS failed after ${MAX_RETRIES} attempts (exit ${code})`));
        }
      } else {
        settled = true;
        resolve(Buffer.concat(chunks));
      }
    });

    proc.stderr.on('data', (d) => console.error(`[TTS] ${d.toString().trim()}`));
  });
}
