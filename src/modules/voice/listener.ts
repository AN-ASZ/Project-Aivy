import {
  joinVoiceChannel,
  VoiceConnectionStatus,
  entersState,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  type VoiceConnection,
  type AudioPlayer,
  AudioReceiveStream,
} from '@discordjs/voice';
import { createRequire } from 'node:module';
import { VoiceChannel, Guild, type Client } from 'discord.js';
import { ensureSttReady, resetStt } from './stt.js';
import { AudioSink } from './audio-sink.js';
import { textToSpeech } from './speaker.js';
import { getResponse } from '../chat/openai.js';
import { config } from '../../config/env.js';
import { musicManager, MusicManager } from '../music/MusicManager.js';
import { isTriggered } from '../chat/textChat.js';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';

const require = createRequire(import.meta.url);
const { OpusEncoder } = require('@discordjs/opus') as { OpusEncoder: new (rate: number, channels: number) => { decode: (frame: Buffer) => Buffer } };

const opusDecoder = new OpusEncoder(48000, 2);

export interface ActiveGuild {
  connection: VoiceConnection;
  player: AudioPlayer;
  subscribers: Map<string, AudioReceiveStream>;
  channel: VoiceChannel;
  guild: Guild;
}

export class VoiceListener {
  private guilds = new Map<string, ActiveGuild>();
  private activeGuildId: string | null = null;
  private maxListenersSet = false;
  private sentenceHandlerSet = false;
  private audioSink: AudioSink | null = null;
  private processingLock = false;
  private lastResponseTime = 0;
  private lastSpeakerId: string | null = null;
  private speakerStartTimes = new Map<string, number>();
  private originalMembers = new Map<string, Set<string>>();
  voiceMode = 'smart';
  private voiceActiveGuilds = new Set<string>();
  private voiceActiveTimers = new Map<string, NodeJS.Timeout>();
  private readonly VOICE_ACTIVE_TIMEOUT = 30000;

  private ensureMaxListeners(): void {
    if (!this.maxListenersSet) {
      process.stdout.setMaxListeners(100);
      EventEmitter.defaultMaxListeners = 50;
      this.maxListenersSet = true;
    }
  }

  async join(channel: VoiceChannel, guild: Guild): Promise<ActiveGuild> {
    const existing = this.guilds.get(guild.id);
    if (existing) {
      this.activeGuildId = guild.id;
      return existing;
    }

    console.log(`[Voice] Attempting to join: ${channel.name} (${channel.guild.name})`);

    const connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
      selfDeaf: false,
      debug: true,
      decryptionFailureTolerance: 10,
    });

    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 60_000);
    } catch (error) {
      console.error('[Voice] Failed to connect within timeout:', error);
      connection.destroy();
      throw error;
    }

    const player = createAudioPlayer();
    connection.subscribe(player);

    const activeGuild: ActiveGuild = {
      connection,
      player,
      subscribers: new Map(),
      channel,
      guild,
    };
    this.guilds.set(guild.id, activeGuild);
    this.activeGuildId = guild.id;
    this.originalMembers.set(guild.id, new Set(
      channel.members.filter(m => !m.user.bot).map(m => m.id),
    ));

    this.ensureMaxListeners();
    this.setupReceiver(guild.id, connection);

    connection.on('stateChange', (_oldState, newState) => {
      if (newState.status === VoiceConnectionStatus.Destroyed) {
        this.guilds.delete(guild.id);
        if (this.activeGuildId === guild.id) this.activeGuildId = null;
        this.audioSink?.stop();
        this.audioSink = null;
      }
      if (newState.status === VoiceConnectionStatus.Disconnected) {
        console.log('[Voice] Disconnected — attempting reconnect...');
        this.reconnect(guild.id).catch((err) =>
          console.error('[Voice] Reconnect failed:', err.message)
        );
      }
    });

    connection.on('error', (error) => {
      console.error('[Voice] Connection error:', error.message);
    });

    connection.on('debug', (msg: string) => {
      console.log(`[VC:Debug] ${msg}`);
    });

    player.on(AudioPlayerStatus.Idle, () => {
      console.log('[Voice] Finished playing audio');
    });

    player.on('error', (error) => {
      console.error('[Voice] Player error:', error.message);
    });

    console.log(`[Voice] Joined: ${guild.name}`);

    this.audioSink?.stop();
    this.audioSink = new AudioSink(config.audioSink);
    this.audioSink.start();

    await this.setupSentenceHandler();

    return activeGuild;
  }

  private async setupSentenceHandler(): Promise<void> {
    if (this.sentenceHandlerSet) return;
    this.sentenceHandlerSet = true;

    const stt = await ensureSttReady();
    stt.on('sentence', async (text: string) => {
      if (this.processingLock) return;
      this.processingLock = true;
      try {
        const guildId = this.activeGuildId;
        if (!guildId) return;
        if (!text || text.length < config.stt.minSentenceLength) return;

        const now = Date.now();
        if (now - this.lastResponseTime < config.bot.cooldownMs) return;
        this.lastResponseTime = now;

        let speakerPrefix = '';
        let speakerId: string | null = null;
        if (this.speakerStartTimes.size > 1) {
          let earliest = Infinity;
          for (const [id, start] of this.speakerStartTimes) {
            if (start < earliest) { earliest = start; speakerId = id; }
          }
        } else {
          speakerId = this.lastSpeakerId;
        }
        if (speakerId) {
          const active = this.guilds.get(guildId);
          if (active) {
            const member = await active.guild.members.fetch(speakerId).catch(() => null);
            if (member) speakerPrefix = `${member.displayName}: `;
          }
        }
        const textWithSpeaker = `${speakerPrefix}${text}`;

        console.log(`[Voice] ${textWithSpeaker}`);

        // Determine people count and mode
        const activeGuild = this.guilds.get(guildId);
        let isMultiPerson = false;
        let isActiveListening = false;

        if (activeGuild) {
          const humans = activeGuild.channel.members.filter(m => !m.user.bot);
          isMultiPerson = humans.size >= 2;
        }

        // Name-only mode: gate on trigger
        if (isMultiPerson && this.voiceMode === 'nameonly') {
          if (!isTriggered(text) && !isTriggered(textWithSpeaker)) {
            console.log(`[Voice] Name-only mode: ignoring "${text}"`);
            return;
          }
        }

        // Build prompt based on mode
        let voicePrompt: string;
        if (!isMultiPerson || this.voiceMode === 'always') {
          voicePrompt = config.bot.systemPrompt +
            '\n\n[คุณอยู่ในห้องสนทนาเสียง]\n' +
            'ทุกข้อความที่คุณได้ยินคือคนที่พูดกับคุณโดยตรง\n' +
            'คุณต้องตอบกลับทุกข้อความเสมอ ห้ามตอบ [SILENT] หรือ [ABORT]';
        } else {
          if (this.voiceActiveGuilds.has(guildId)) {
            isActiveListening = true;
            this.restartVoiceTimer(guildId);
            voicePrompt = config.bot.systemPrompt +
              '\n\n[คุณอยู่ในห้องสนทนาเสียงที่มีคนหลายคน]\n' +
              'คุณกำลังสนทนากับคนในห้อง:\n' +
            '- ถ้ามีคนพูดกับคุณโดยตรงหรือถามคุณ ให้ตอบกลับตามปกติ\n' +
            '- ถ้าบทสนทนาไม่ได้เกี่ยวกับคุณหรือไม่มีใครพูดกับคุณอีกต่อไป ให้ตอบ [SILENT]';
          } else {
            voicePrompt = config.bot.systemPrompt +
              '\n\n[คุณอยู่ในห้องสนทนาเสียงที่มีคนหลายคน]\n' +
              'คุณกำลังฟังบทสนทนาในห้อง:\n' +
            '- ถ้ามีคนพูดกับคุณโดยตรง เรียกชื่อคุณ หรือถามคำถามคุณ ให้ตอบกลับตามปกติ\n' +
            '- ถ้าบทสนทนาไม่ได้เกี่ยวกับคุณหรือไม่มีใครพูดกับคุณ ให้ตอบ [SILENT] เท่านั้น';
          }
        }

        console.log('[Voice] Getting AI response...');
        const reply = await getResponse(guildId, voicePrompt, textWithSpeaker);

        // Handle reply based on context
        if (isMultiPerson && this.voiceMode === 'smart') {
          if (!isActiveListening) {
            // Passive mode: AI can SILENT or speak up
            if (!reply) return;
            // AI spoke up → enter active mode
            this.voiceActiveGuilds.add(guildId);
            this.restartVoiceTimer(guildId);
            console.log('[Voice] Entered active listening (AI chose to speak)');
          } else {
            // Active mode: handle ABORT/SILENT
            if (!reply) {
              this.voiceActiveGuilds.delete(guildId);
              this.clearVoiceTimer(guildId);
              console.log('[Voice] Exited active listening (AI returned SILENT)');
              return;
            }
          }
        } else {
          if (!reply) {
            await this.speak(guildId, 'คะ?');
            return;
          }
        }

        const parsed = MusicManager.parsePlayMusic(reply);
        if (parsed) {
          const { command, args } = parsed;
          const success = await musicManager.executeCommand(guildId, command, ...args);
          if (command === 'play' && args.length) {
            if (success) {
              await this.speak(guildId, `ได้ค่ะ กำลังเปิด${args.join(' ')}`);
            } else {
              await this.speak(guildId, 'ยังไม่ได้ตั้งค่าช่องเพลงค่ะ ใช้คำสั่ง /music_channel เพื่อตั้งค่าก่อนนะคะ');
            }
          }
          return;
        }

        console.log(`[Voice] Ivy: "${reply}"`);

        await this.speak(guildId, reply);
      } finally {
        this.processingLock = false;
      }
    });
  }

  async leave(guildId: string): Promise<void> {
    const active = this.guilds.get(guildId);
    if (!active) return;

    for (const sub of active.subscribers.values()) {
      sub.destroy();
    }
    active.subscribers.clear();

    active.player.stop();
    active.connection.destroy();
    this.guilds.delete(guildId);
    if (this.activeGuildId === guildId) this.activeGuildId = null;
    this.originalMembers.delete(guildId);
    this.sentenceHandlerSet = false;
    this.audioSink?.stop();
    this.audioSink = null;
    await resetStt();
    console.log(`[Voice] Left guild: ${guildId}`);
  }

  private setupReceiver(guildId: string, connection: VoiceConnection): void {
    const receiver = connection.receiver;

    receiver.speaking.on('start', (userId: string) => {
      const guild = this.guilds.get(guildId);
      if (!guild) return;

      const member = guild.channel.members.get(userId);
      if (member?.user.bot) return;

      this.lastSpeakerId = userId;
      this.speakerStartTimes.set(userId, Date.now());
      if (guild.subscribers.has(userId)) return;

      const audioSub = receiver.subscribe(userId);

      audioSub.on('data', (chunk: Buffer) => {
        try {
          const pcm = opusDecoder.decode(chunk);
          this.audioSink?.feed(userId, pcm);
        } catch {
          // skip bad frames
        }
      });

      audioSub.on('error', (err) => {
        console.warn(`[Voice] Audio stream error for ${userId}: ${err.message}`);
      });

      audioSub.on('end', () => {
        guild.subscribers.delete(userId);
      });

      guild.subscribers.set(userId, audioSub);
    });

    receiver.speaking.on('end', (userId: string) => {
      const guild = this.guilds.get(guildId);
      if (!guild) return;

      this.speakerStartTimes.delete(userId);
      this.audioSink?.removeUser(userId);
      const sub = guild.subscribers.get(userId);
      if (sub) {
        sub.destroy();
        guild.subscribers.delete(userId);
      }
    });
  }

  private async speak(guildId: string, text: string): Promise<void> {
    const active = this.guilds.get(guildId);
    if (!active) return;

    console.log('[Voice] Generating TTS...');
    let audioBuffer: Buffer;
    try {
      audioBuffer = await textToSpeech(text);
    } catch (e) {
      console.error('[Voice] TTS error:', e instanceof Error ? e.message : e);
      return;
    }
    if (audioBuffer.length === 0) return;

    const resource = createAudioResource(Readable.from([audioBuffer]));

    return new Promise<void>((resolve) => {
      active.player.once(AudioPlayerStatus.Idle, () => {
        this.refreshReceiver(guildId);
        resolve();
      });
      active.player.play(resource);
    });
  }

  private refreshReceiver(guildId: string): void {
    const active = this.guilds.get(guildId);
    if (!active) return;

    const receiver = active.connection.receiver;

    // Remove stale listeners to force clean re-registration
    // (works around @discordjs/voice SSRC mapping corruption after TTS)
    receiver.speaking.removeAllListeners('start');
    receiver.speaking.removeAllListeners('end');

    // Re-register listeners with fresh state
    this.setupReceiver(guildId, active.connection);

    // Proactively subscribe to all current human members so we don't
    // miss anyone if speaking events are delayed/corrupted
    for (const [memberId] of active.channel.members) {
      const member = active.channel.members.get(memberId);
      if (member?.user.bot) continue;
      if (active.subscribers.has(memberId)) continue;

      const audioSub = receiver.subscribe(memberId);

      audioSub.on('data', (chunk: Buffer) => {
        try {
          const pcm = opusDecoder.decode(chunk);
          this.audioSink?.feed(memberId, pcm);
        } catch {
          // skip bad frames
        }
      });

      audioSub.on('error', (err) => {
        console.warn(`[Voice] Audio stream error for ${memberId}: ${err.message}`);
      });

      audioSub.on('end', () => {
        active.subscribers.delete(memberId);
      });

      active.subscribers.set(memberId, audioSub);
    }
  }

  private async reconnect(guildId: string): Promise<void> {
    const existing = this.guilds.get(guildId);
    if (!existing) return;

    const { channel, guild } = existing;

    const humans = channel.members.filter(m => !m.user.bot);
    if (humans.size === 0) {
      console.log('[Voice] Not reconnecting — no humans left in channel');
      await this.leave(guildId);
      return;
    }

    await this.leave(guildId);

    await new Promise((r) => setTimeout(r, 1000));

    await this.join(channel, guild);
    console.log('[Voice] Reconnected successfully');
  }

  startMonitoring(client: Client): void {
    client.on('voiceStateUpdate', async (oldState, newState) => {
      for (const [guildId, active] of this.guilds) {
        try {
          // Track new humans joining Ivy's channel
          if (
            newState.channelId === active.channel.id
            && oldState.channelId !== active.channel.id
            && !newState.member?.user.bot
          ) {
            this.originalMembers.get(guildId)?.add(newState.id);
          }

          // Someone left Ivy's channel
          if (
            oldState.channelId === active.channel.id
            && newState.channelId !== active.channel.id
            && !oldState.member?.user.bot
          ) {
            const sub = active.subscribers.get(oldState.id);
            if (sub) { sub.destroy(); active.subscribers.delete(oldState.id); }
            const memberSet = this.originalMembers.get(guildId);
            if (!memberSet || memberSet.size === 0) continue;

            // Disconnected — remove from tracking and let no-humans check handle it
            if (!newState.channelId) {
              memberSet.delete(oldState.id);
            } else {
              // Moved to another voice channel
              const targetChannel = oldState.guild.channels.cache.get(newState.channelId) as VoiceChannel | undefined;
              if (!targetChannel) continue;

              const targetHumans = targetChannel.members.filter(m => !m.user.bot);
              let inTarget = 0;
              for (const [id] of targetHumans) {
                if (memberSet.has(id)) inTarget++;
              }

              const ratio = inTarget / memberSet.size;
              console.log(`[Voice] ${inTarget}/${memberSet.size} (${Math.round(ratio * 100)}%) tracked in ${targetChannel.name}`);

              if (ratio >= 0.75) {
                console.log(`[Voice] Following ${inTarget}/${memberSet.size} members to ${targetChannel.name}...`);
                await this.leave(guildId);
                await this.join(targetChannel, oldState.guild);
                continue;
              }
            }
          }

          // Auto-leave when no humans left (runs after follow check)
          const humans = active.channel.members.filter(m => !m.user.bot);
          if (humans.size === 0) {
            console.log(`[Voice] No humans left in ${active.channel.name}, leaving...`);
            await this.leave(guildId);
          }
        } catch {
          // channel may have been deleted or other transient error
        }
      }
    });
  }

  getGuild(guildId: string): ActiveGuild | undefined {
    return this.guilds.get(guildId);
  }

  isSpeaking(guildId: string): boolean {
    const active = this.guilds.get(guildId);
    return active?.player.state.status === AudioPlayerStatus.Playing;
  }

  private clearVoiceTimer(guildId: string): void {
    const timer = this.voiceActiveTimers.get(guildId);
    if (timer) {
      clearTimeout(timer);
      this.voiceActiveTimers.delete(guildId);
    }
  }

  private restartVoiceTimer(guildId: string): void {
    this.clearVoiceTimer(guildId);
    const timer = setTimeout(() => {
      this.voiceActiveGuilds.delete(guildId);
      this.voiceActiveTimers.delete(guildId);
      console.log(`[Voice] Active listening timed out for guild ${guildId}`);
    }, this.VOICE_ACTIVE_TIMEOUT);
    this.voiceActiveTimers.set(guildId, timer);
  }
}
