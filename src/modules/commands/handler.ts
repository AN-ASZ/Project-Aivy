import { Client, Interaction, PermissionFlagsBits, ChannelType } from 'discord.js';
import type { ChatInputCommandInteraction, GuildTextBasedChannel, VoiceChannel } from 'discord.js';
import { VoiceListener } from '../voice/listener.js';
import { config } from '../../config/env.js';
import { getResponse } from '../chat/openai.js';
import { musicManager } from '../music/MusicManager.js';

export async function setupInteractionHandler(
  client: Client<true>,
  voiceListener: VoiceListener,
): Promise<void> {
  client.on('interactionCreate', async (interaction: Interaction) => {
    if (!interaction.isChatInputCommand()) return;

    const i = interaction as ChatInputCommandInteraction;

    if (!i.guild) {
      await i.reply({ content: 'คำสั่งนี้ใช้ได้เฉพาะในเซิร์ฟเวอร์เท่านั้นค่ะ', ephemeral: true });
      return;
    }

    const guild = i.guild;
    const guildId = i.guildId!;

    try {
      switch (i.commandName) {
        case 'join': {
          const member = await guild.members.fetch(i.user.id);
          const voiceChannel = member.voice?.channel;
          if (!voiceChannel) {
            await i.reply({ content: 'ต้องอยู่ในห้องเสียงก่อนค่ะ', ephemeral: true });
            return;
          }

          const vc = voiceChannel as VoiceChannel;
          const me = guild.members.me;
          if (!me?.permissions.has(PermissionFlagsBits.Connect)) {
            await i.reply({ content: 'ไอวี่ไม่มีสิทธิ์เข้าห้องเสียงค่ะ', ephemeral: true });
            return;
          }

          await i.deferReply();
          await voiceListener.join(vc, guild);
          await i.editReply('ไอวี่เข้าห้องแล้วค่ะ');
          break;
        }

        case 'leave': {
          const active = voiceListener.getGuild(guildId);
          if (!active) {
            await i.reply({ content: 'ไอวี่ไม่ได้อยู่ในห้องเสียงค่ะ', ephemeral: true });
            return;
          }

          await i.deferReply();
          await voiceListener.leave(guildId);
          await i.editReply('ไอวี่ออกจากห้องแล้วค่ะ');
          break;
        }

        case 'chat': {
          const message = i.options.getString('message', true);
          await i.deferReply();

          const chatPrompt = config.bot.systemPrompt + '\n\n[ผู้ใช้ใช้คำสั่ง /chat เพื่อคุยกับคุณโดยตรง]\nคุณต้องตอบกลับข้อความนี้เสมอ ห้ามตอบ [SILENT] หรือ [ABORT]';
          let reply = await getResponse(guildId, chatPrompt, message);
          if (!reply) reply = 'คะ?';
          if (reply.length > 1990) reply = reply.slice(0, 1990) + '…';
          await i.editReply(`ไอวี่: ${reply}`);
          break;
        }

        case 'music_channel': {
          const channel = i.options.getChannel('channel', true) as GuildTextBasedChannel;
          if (channel.type !== ChannelType.GuildText) {
            await i.reply({ content: 'กรุณาเลือกช่องข้อความเท่านั้นค่ะ', ephemeral: true });
            return;
          }
          musicManager.setChannel(guildId, channel.id);
          await i.reply(`ตั้งค่าช่องเพลงเป็น ${channel} แล้วค่ะ`);
          break;
        }

        case 'voicemode': {
          const mode = i.options.getString('mode', true);
          voiceListener.voiceMode = mode;
          const modeNames: Record<string, string> = {
            smart: 'smart - ไอวี่ฟังทุกอย่างและตัดสินใจเองเมื่อควรตอบ',
            always: 'always - ตอบทุกข้อความในห้องเสียง',
            nameonly: 'nameonly - ตอบเฉพาะเมื่อมีคนเรียกชื่อ',
          };
          await i.reply(`เปลี่ยนโหมดเสียงเป็น ${modeNames[mode] ?? mode} แล้วค่ะ`);
          break;
        }

        case 'help': {
          const helpText = [
            'รายการคำสั่งทั้งหมดค่ะ',
            '',
            '/join - ไอวี่เข้าห้องเสียง',
            '/leave - ไอวี่ออกจากห้องเสียง',
            '/chat <ข้อความ> - พูดคุยกับไอวี่',
            '/music_channel <channel> - ตั้งค่าช่องเพลง',
            '/voicemode <smart|always|nameonly> - เปลี่ยนโหมดการตอบในห้องเสียง',
            '/help - แสดงรายการคำสั่งนี้',
          ].join('\n');
          await i.reply(helpText);
          break;
        }

        default:
          break;
      }
    } catch (error) {
      console.error('[Interaction] Error:', error);
      if (i.isRepliable()) {
        await i.editReply({ content: 'เกิดข้อผิดพลาดค่ะ ขอโทษนะคะ' }).catch(() => {});
      }
    }
  });
}
