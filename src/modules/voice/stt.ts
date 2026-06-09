import { ChromiumSTT } from '../stt/stt-chromium.js';
import { config } from '../../config/env.js';

let chromiumInstance: ChromiumSTT | null = null;
let initialized = false;
let initPromise: Promise<ChromiumSTT> | null = null;

export function getChromiumSTT(): ChromiumSTT | null {
  return chromiumInstance;
}

export async function ensureSttReady(): Promise<ChromiumSTT> {
  if (initialized && chromiumInstance) {
    return chromiumInstance;
  }
  if (initPromise) {
    return initPromise;
  }
  initPromise = (async () => {
    chromiumInstance = new ChromiumSTT(
      config.stt.chromiumPort,
      config.stt.silenceMs,
      config.audioSink.sinkName + '.monitor',
    );
    await chromiumInstance.start();
    initialized = true;
    console.log(
      `[STT] Chromium STT pipeline ready on port ${config.stt.chromiumPort}`,
    );
    return chromiumInstance!;
  })();
  return initPromise;
}

export async function resetStt(): Promise<void> {
  if (initPromise) {
    await initPromise;
  }
  if (chromiumInstance) {
    await chromiumInstance.stop();
    chromiumInstance = null;
  }
  initialized = false;
  initPromise = null;
}

export async function transcribeAudio(): Promise<string> {
  try {
    await ensureSttReady();
    if (!chromiumInstance) throw new Error('STT not initialized');
    return await chromiumInstance.waitForSentence();
  } catch (error) {
    console.error('[STT] Error:', error);
    return '';
  }
}
