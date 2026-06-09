import { SlashCommandBuilder, ChannelType } from 'discord.js';

export function buildCommands() {
  const commands = [
    new SlashCommandBuilder()
      .setName('join')
      .setDescription('Ivy joins your voice channel'),
    new SlashCommandBuilder()
      .setName('leave')
      .setDescription('Ivy leaves the voice channel'),
    new SlashCommandBuilder()
      .setName('chat')
      .setDescription('Chat with Ivy (text)')
      .addStringOption((option) =>
        option.setName('message').setDescription('Your message').setRequired(true),
      ),
    new SlashCommandBuilder()
      .setName('music_channel')
      .setDescription('Set the channel for music playback commands')
      .addChannelOption((option) =>
        option
          .setName('channel')
          .setDescription('The text channel for music commands')
          .setRequired(true)
          .addChannelTypes(ChannelType.GuildText),
      ),
    new SlashCommandBuilder()
      .setName('voicemode')
      .setDescription('เปลี่ยนโหมดการตอบในห้องเสียง')
      .addStringOption((option) =>
        option
          .setName('mode')
          .setDescription('เลือกโหมด: smart, always, nameonly')
          .setRequired(true)
          .addChoices(
            { name: 'smart', value: 'smart' },
            { name: 'always', value: 'always' },
            { name: 'nameonly', value: 'nameonly' },
          ),
      ),
    new SlashCommandBuilder()
      .setName('help')
      .setDescription('แสดงรายการคำสั่งทั้งหมด'),
  ];
  return commands;
}

export async function registerCommands(): Promise<void> {
  const { REST, Routes } = await import('discord.js');
  const { config } = await import('../../config/env.js');

  const commands = buildCommands().map((cmd) => cmd.toJSON());
  const rest = new REST({ version: '10' }).setToken(config.discord.token);

  try {
    console.log('[Commands] Registering slash commands...');
    await rest.put(Routes.applicationCommands(config.discord.clientId), {
      body: commands,
    });
    console.log('[Commands] Registered successfully');
  } catch (error) {
    console.error('[Commands] Registration failed:', error);
  }
}
