import { Message, Client, ChannelType } from 'discord.js';
import { config } from '../../config/env.js';
import { getResponse } from './openai.js';
import { musicManager, MusicManager } from '../music/MusicManager.js';
import type { ChannelMessage } from '../../types/chat.js';

const TRIGGER_PATTERNS = [
  /\b\w*i\w{0,3}v\w{0,3}y\w*\b/i,
  /[ใไแอ].{0,3}[วย].{0,3}[ี่ี]/u,
  /ไอวี่/u,
  /ไอวี/u,
  /อัยวี่/u,
  /อัยวี/u,
  /แัยวี่/u,
  /แัยวี/u,
];

const channelHistories = new Map<string, ChannelMessage[]>();
const MAX_HISTORY = 10;
const activeListeners = new Set<string>();

const LISTENING_PROMPT_SUFFIX =
  '\n\n[Active Listening]\nคุณกำลังฟังข้อความในแชนเนล:\n' +
  '- ถ้าข้อความนี้พูดกับคุณโดยตรงหรือถามคุณ ให้ตอบกลับตามปกติ\n' +
  '- ถ้าข้อความนี้ไม่ได้พูดกับคุณโดยตรงหรือบทสนทนาไม่ได้เกี่ยวกับคุณอีกต่อไป ให้ตอบ [SILENT]';

export function isTriggered(content: string): boolean {
  return TRIGGER_PATTERNS.some((p) => p.test(content));
}

function buildContext(history: ChannelMessage[]): string {
  if (history.length <= 1) return '';
  const prev = history.slice(0, -1);
  return (
    '[Context from channel]\n' +
    prev.map((m) => `${m.author}: ${m.content}`).join('\n') +
    '\n---\n'
  );
}

export function initTextChat(client: Client): void {
  client.on('messageCreate', async (message: Message) => {
    if (message.author.bot) return;
    if (!message.guild || message.channel.type !== ChannelType.GuildText) return;

    const guildId = message.guildId!;
    const key = `${guildId}:${message.channelId}`;

    let history = channelHistories.get(key);
    if (!history) {
      history = [];
      channelHistories.set(key, history);
    }
    history.push({
      author: message.member?.displayName ?? message.author.username,
      content: message.content,
      timestamp: Date.now(),
    });
    if (history.length > MAX_HISTORY) {
      history.shift();
    }

    const authorName = message.member?.displayName ?? message.author.username;

    // Active listening mode — every message is evaluated by AI
    if (activeListeners.has(key)) {
      console.log(`[ActiveListen] Checking message in ${key}: "${message.content.slice(0, 100)}"`);
      await message.channel.sendTyping();

      const context = buildContext(history);
      const aiMessage = context
        ? `${context}${authorName}: ${message.content}`
        : `${authorName}: ${message.content}`;

      const reply = await getResponse(guildId, config.bot.systemPrompt + LISTENING_PROMPT_SUFFIX, aiMessage);

      if (!reply) {
        activeListeners.delete(key);
        console.log(`[ActiveListen] Exited listening mode for ${key} (AI returned [SILENT])`);
      } else {
        const parsed = MusicManager.parsePlayMusic(reply);
        if (parsed) {
          const { command, args } = parsed;
          await musicManager.executeCommand(guildId, command, ...args);
          if (command === 'play' && args.length) {
            await message.channel.send(`<@${message.author.id}> ได้ค่ะ กำลังเปิด${args.join(' ')}`);
          }
        } else {
          console.log(`[ActiveListen] Responding in ${key}: ${reply.slice(0, 80)}...`);
          let displayReply = reply;
          if (displayReply.length > 1990) displayReply = displayReply.slice(0, 1990) + '…';
          await message.channel.send(`<@${message.author.id}> ${displayReply}`);
        }
      }
      return;
    }

    // Normal mode — check trigger word
    if (!isTriggered(message.content)) return;

    console.log(`[ActiveListen] Triggered by ${message.author.username} in ${key}: "${message.content.slice(0, 100)}"`);

    const context = buildContext(history);
    const aiMessage = context
      ? `${context}${authorName}: ${message.content}`
      : `${authorName}: ${message.content}`;

    await message.channel.sendTyping();

    const reply = await getResponse(guildId, config.bot.systemPrompt, aiMessage);
    if (!reply) return;

    const parsed = MusicManager.parsePlayMusic(reply);
    if (parsed) {
      const { command, args } = parsed;
      const success = await musicManager.executeCommand(guildId, command, ...args);
      if (command === 'play' && args.length) {
        if (success) {
          await message.channel.send(`<@${message.author.id}> ได้ค่ะ กำลังเปิด${args.join(' ')}`);
        } else {
          await message.channel.send(
            `<@${message.author.id}> ยังไม่ได้ตั้งค่าช่องเพลงค่ะ ใช้คำสั่ง /music_channel เพื่อตั้งค่าก่อนนะคะ`,
          );
        }
      }
    } else {
      let displayReply = reply;
      if (displayReply.length > 1990) displayReply = displayReply.slice(0, 1990) + '…';
      await message.channel.send(`<@${message.author.id}> ${displayReply}`);
    }

    activeListeners.add(key);
    console.log(`[ActiveListen] Entered listening mode for ${key}`);
  });
}
