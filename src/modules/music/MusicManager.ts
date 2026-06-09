import { Client, TextChannel, ChannelType } from 'discord.js';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { resolve } from 'path';

const DATA_FILE = resolve(process.cwd(), 'data', 'music-channels.json');

const KNOWN_COMMANDS = new Set([
  'play', 'stop', 'skip', 'skipto', 'pause', 'resume',
  'queue', 'nowplaying', 'loop', 'loopq', 'shuffle',
  'clear', 'remove', 'move', 'volume', 'search', 'save',
  'replay', 'previous', 'prev', 'np', 'lyrics', 'history',
  'filters', 'seek', 'summon', 'clean', 'autoqueue',
  'autopause', 'autoleave', '247',
]);

interface MusicChannelsData {
  [guildId: string]: string;
}

interface ParsedMusicCommand {
  command: string;
  args: string[];
}

class MusicManager {
  private channels = new Map<string, string>();
  private client: Client | null = null;

  setClient(client: Client): void {
    this.client = client;
  }

  load(): void {
    try {
      if (!existsSync(DATA_FILE)) return;
      const raw = readFileSync(DATA_FILE, 'utf-8');
      const data = JSON.parse(raw) as MusicChannelsData;
      for (const [guildId, channelId] of Object.entries(data)) {
        this.channels.set(guildId, channelId);
      }
      console.log(`[Music] Loaded ${this.channels.size} music channel(s)`);
    } catch (error) {
      console.error('[Music] Failed to load channels:', error);
    }
  }

  private save(): void {
    try {
      const dir = resolve(DATA_FILE, '..');
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      const data: MusicChannelsData = {};
      for (const [guildId, channelId] of this.channels) {
        data[guildId] = channelId;
      }
      writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
    } catch (error) {
      console.error('[Music] Failed to save channels:', error);
    }
  }

  getChannel(guildId: string): string | undefined {
    return this.channels.get(guildId);
  }

  setChannel(guildId: string, channelId: string): void {
    this.channels.set(guildId, channelId);
    this.save();
  }

  async executeCommand(guildId: string, command: string, ...args: string[]): Promise<boolean> {
    const channelId = this.channels.get(guildId);
    if (!channelId || !this.client) return false;

    const channel = this.client.channels.cache.get(channelId);
    if (!channel || channel.type !== ChannelType.GuildText) {
      console.warn(`[Music] Channel ${channelId} not found for guild ${guildId}`);
      return false;
    }

    const textChannel = channel as TextChannel;
    const cmdText = `!vy ${command}${args.length ? ' ' + args.join(' ') : ''}`;
    await textChannel.send(cmdText);
    console.log(`[Music] Sent "${cmdText}" in #${textChannel.name} (guild ${guildId})`);
    return true;
  }

  async playMusic(guildId: string, songName: string): Promise<boolean> {
    return this.executeCommand(guildId, 'play', songName);
  }

  static parsePlayMusic(reply: string): ParsedMusicCommand | null {
    const match = reply.match(/\[PLAY_MUSIC\]\s*:\s*(.+)/i);
    if (!match) return null;
    const rest = match[1].trim();
    if (!rest) return null;
    const parts = rest.split(/\s+/);
    const first = parts[0].toLowerCase();
    if (KNOWN_COMMANDS.has(first)) {
      return { command: first, args: parts.slice(1) };
    }
    return { command: 'play', args: parts };
  }
}

export { MusicManager };
export const musicManager = new MusicManager();
