import { Client, GatewayIntentBits } from 'discord.js';
import { config } from './config/env.js';
import { VoiceListener } from './modules/voice/listener.js';
import { registerCommands } from './modules/commands/register.js';
import { setupInteractionHandler } from './modules/commands/handler.js';
import { musicManager } from './modules/music/MusicManager.js';
import { initTextChat } from './modules/chat/textChat.js';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMessages,
  ],
});

const voiceListener = new VoiceListener();

client.once('clientReady', async () => {
  console.log(`[Bot] Ivy is Online as ${client.user!.tag}`);
  musicManager.setClient(client);
  musicManager.load();
  await registerCommands();
  await setupInteractionHandler(client as unknown as Client<true>, voiceListener);
  initTextChat(client);
  voiceListener.startMonitoring(client);
});

client.on('warn', (info) => console.log('[Bot] Warn:', info));
client.on('error', (error) => console.error('[Bot] Error:', error));

process.on('unhandledRejection', (error) =>
  console.error('[Bot] Unhandled rejection:', error),
);

client.login(config.discord.token);
