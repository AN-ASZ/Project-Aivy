import type { WebSocket as WSWebSocket, WebSocketServer as WSServer, Data } from 'ws';
import { WebSocketServer } from 'ws';
import puppeteer from 'puppeteer';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const FORCE_FLUSH_MS = 3000;

export interface STTResult {
  text: string;
  confidence: number;
  isFinal: boolean;
  time: number;
}

export class ChromiumSTT extends EventEmitter {
  private wss: WSServer | null = null;
  private browser: import('puppeteer').Browser | null = null;
  private page: import('puppeteer').Page | null = null;
  private pageWs: WSWebSocket | null = null;
  private closing = false;

  private currentSentence = '';
  private interimText = '';
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private forceFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private resolveSentence: ((text: string) => void) | null = null;
  private silenceMs: number;
  private port: number;
  private monitorSource: string;

  constructor(port = 8765, silenceMs = 300, monitorSource = 'ivy_virtual.monitor') {
    super();
    this.port = port;
    this.silenceMs = silenceMs;
    this.monitorSource = monitorSource;
  }

  async start(): Promise<void> {
    await this.startWebSocketServer();
    await this.launchBrowser();
    await this.navigate();
  }

  private startWebSocketServer(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.wss = new WebSocketServer({ port: this.port });
      console.log(`[STT:Chromium] WebSocket server listening on port ${this.port}`);

      this.wss.on('connection', (ws: WSWebSocket) => {
        this.pageWs = ws;
        console.log('[STT:Chromium] STT page connected');

        ws.on('message', (raw: Data) => {
          try {
            const data = JSON.parse(raw.toString());

            if (data.type === 'result' && data.text) {
              if (data.isFinal) {
                this.clearTimers();
                this.currentSentence += data.text;
                this.interimText = '';
                this.startTimers();
              } else {
                this.interimText = data.text;
              }
            }

            if (data.type === 'error') {
              console.warn(`[STT:Chromium] Browser error: ${data.error}`);
            }
          } catch (err) {
            console.error('[STT:Chromium] Failed to parse message:', err);
          }
        });

        ws.on('close', () => {
          this.pageWs = null;
          if (this.closing) return;
          console.log('[STT:Chromium] STT page disconnected — restarting...');
          this.restartPage();
        });

        ws.on('error', (err) => {
          console.error('[STT:Chromium] WebSocket error:', err.message);
        });
      });

      resolve();
    });
  }

  private async launchBrowser(): Promise<void> {
    console.log('[STT:Chromium] Launching Chromium...');

    this.browser = await puppeteer.launch({
      headless: false,
      env: {
        ...process.env,
      },
      args: [
        '--use-fake-ui-for-media-stream',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--autoplay-policy=no-user-gesture-required',
        '--allow-insecure-localhost',
        '--disable-extensions-except',
      ],
    });

    console.log('[STT:Chromium] Chromium launched');
  }

  private async navigate(): Promise<void> {
    console.log('[STT:Chromium] Opening page...');
    this.page = await this.browser!.newPage();
    const htmlPath = `file://${path.resolve(__dirname, '../../../public/stt-page.html')}`;
    console.log(`[STT:Chromium] Loading page`);

    await this.page.goto(htmlPath);
    console.log('[STT:Chromium] STT page loaded');

    this.page.on('console', (msg) => {
      console.log(`[STT:Chromium:Browser] ${msg.type()}: ${msg.text()}`);
    });
    this.page.on('pageerror', (err: unknown) => {
      console.error(`[STT:Chromium:Browser] Page error:`, err instanceof Error ? err.message : err);
    });
  }

  private async restartPage(): Promise<void> {
    // Flush any accumulated text before restarting
    this.emitSentence();
    try {
      await this.page?.reload();
      console.log('[STT:Chromium] Page reloaded');
    } catch {
      // Page may have crashed — re-launch
      console.log('[STT:Chromium] Re-launching browser...');
      try {
        await this.browser?.close();
      } catch {}
      this.browser = null;
      this.page = null;
      await this.launchBrowser();
      await this.navigate();
    }
  }

  private emitSentence(): void {
    const sentence = this.currentSentence.trim();
    if (!sentence) return;
    this.currentSentence = '';
    this.interimText = '';
    console.log(`[STT:Chromium] Sentence ready: "${sentence}"`);

    if (this.resolveSentence) {
      this.resolveSentence(sentence);
      this.resolveSentence = null;
    }

    this.emit('sentence', sentence);
  }

  private startTimers(): void {
    // Silence timer: fires when no new final results arrive for silenceMs
    this.silenceTimer = setTimeout(() => {
      this.clearTimers();
      this.emitSentence();
    }, this.silenceMs);

    // Force flush timer: fires after FORCE_FLUSH_MS of continuous accumulation
    this.forceFlushTimer = setTimeout(() => {
      this.clearTimers();
      this.emitSentence();
    }, FORCE_FLUSH_MS);
  }

  private clearTimers(): void {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.forceFlushTimer) {
      clearTimeout(this.forceFlushTimer);
      this.forceFlushTimer = null;
    }
  }

  waitForSentence(): Promise<string> {
    return new Promise<string>((resolve) => {
      this.resolveSentence = resolve;
    });
  }

  async stop(): Promise<void> {
    this.closing = true;
    this.clearTimers();
    // Kill browser FIRST — stops the page and prevents restartPage from firing
    await this.browser?.close();
    this.browser = null;
    this.page = null;
    this.pageWs = null;
    // Then close the server
    this.wss?.close();
    this.wss = null;
  }
}
