import { spawn, type ChildProcess, execSync } from 'node:child_process';

export interface AudioSinkConfig {
  enabled: boolean;
  sinkName: string;
}

export class AudioSink {
  private users = new Map<string, ChildProcess>();
  private config: AudioSinkConfig;
  private moduleIds: number[] = [];
  private linkTimer: ReturnType<typeof setInterval> | null = null;

  constructor(config: AudioSinkConfig) {
    this.config = config;
  }

  get monitorSource(): string {
    return `${this.config.sinkName}.monitor`;
  }

  start(): void {
    if (!this.config.enabled) return;
    this.createSink();
    this.startMonitorLink();
  }

  private createSink(): void {
    try {
      const out = execSync(
        `pactl load-module module-null-sink sink_name=${this.config.sinkName}`,
        { encoding: 'utf8', timeout: 5000 }
      );
      const id = parseInt(out.trim(), 10);
      if (!isNaN(id)) this.moduleIds.push(id);
      console.log(`[AudioSink] Virtual sink "${this.config.sinkName}" ready`);
    } catch (err) {
      console.warn('[AudioSink] Failed to create null sink (may already exist):', (err as Error).message);
    }
  }

  private startMonitorLink(): void {
    this.linkTimer = setInterval(() => {
      try {
        const monitorOut = execSync(
          `pw-link -o | grep "^${this.config.sinkName}:monitor_"`,
          { encoding: 'utf8', timeout: 3000 }
        ).trim();
        const monitorPorts = monitorOut ? monitorOut.split('\n') : [];
        if (monitorPorts.length === 0) return;

        const chromiumIn = execSync(
          `pw-link -i | grep -E "^Chromium input:"`,
          { encoding: 'utf8', timeout: 3000 }
        ).trim();
        const chromiumPorts = chromiumIn ? chromiumIn.split('\n') : [];
        if (chromiumPorts.length === 0) return;

        let linked = 0;
        for (let i = 0; i < Math.min(monitorPorts.length, chromiumPorts.length); i++) {
          try {
            execSync(`pw-link "${monitorPorts[i]}" "${chromiumPorts[i]}" 2>/dev/null`, { timeout: 2000 });
            linked++;
          } catch {}
        }
        if (linked > 0) {
          console.log(`[AudioSink] Linked ${linked} monitor ports → Chromium input`);
        }
      } catch {}
    }, 500);
  }

  feed(userId: string, pcmBuffer: Buffer): void {
    let proc = this.users.get(userId);
    if (!proc) {
      proc = spawn('pw-play', [
        '--raw',
        '--format=s16',
        '--rate=44100',
        '--channels=2',
        '--latency=4096',
        '--target', this.config.sinkName,
        '-',
      ], { stdio: ['pipe', 'ignore', 'pipe'] });

      proc.on('error', (err) => {
        console.warn(`[AudioSink] pw-play for ${userId} error:`, err.message);
      });

      proc.on('close', (code) => {
        if (code !== null && code !== 0) {
          console.warn(`[AudioSink] pw-play for ${userId} exited with code ${code}`);
        }
        this.users.delete(userId);
      });

      this.users.set(userId, proc);
    }

    const stdin = proc.stdin;
    if (stdin?.writable) {
      try { stdin.write(pcmBuffer); } catch {}
    }
  }

  removeUser(userId: string): void {
    const proc = this.users.get(userId);
    if (!proc) return;
    try { proc.stdin?.end(); } catch {}
    try { proc.kill(); } catch {}
    this.users.delete(userId);
  }

  stop(): void {
    if (this.linkTimer) {
      clearInterval(this.linkTimer);
      this.linkTimer = null;
    }

    for (const [userId, proc] of this.users) {
      try { proc.stdin?.end(); } catch {}
      try { proc.kill(); } catch {}
    }
    this.users.clear();

    for (const id of this.moduleIds.reverse()) {
      try {
        execSync(`pactl unload-module ${id}`, { timeout: 3000 });
        console.log(`[AudioSink] Unloaded module ${id}`);
      } catch (err) {
        console.warn(`[AudioSink] Failed to unload module ${id}:`, (err as Error).message);
      }
    }
    this.moduleIds = [];
    console.log('[AudioSink] Stopped');
  }
}