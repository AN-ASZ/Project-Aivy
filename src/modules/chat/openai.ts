import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import OpenAI from 'openai';
import { config } from '../../config/env.js';
import type { ConversationMessage, GuildConversation } from '../../types/chat.js';

const conversations = new Map<string, GuildConversation>();

let apiClient: OpenAI | null = null;
function getClient(): OpenAI {
  if (!apiClient) {
    console.log(`[Chat] Initializing OpenAI client with baseURL: ${config.openai.baseUrl}`);
    apiClient = new OpenAI({
      apiKey: config.openai.apiKey,
      baseURL: config.openai.baseUrl,
    });
  }
  return apiClient;
}

export async function getResponse(
  guildId: string,
  systemPrompt: string,
  userMessage: string,
): Promise<string> {
  let conv = conversations.get(guildId);
  if (!conv) {
    conv = { guildId, messages: [], lastUpdated: Date.now() };
    conversations.set(guildId, conv);
  }

  conv.messages.push({ role: 'user', content: userMessage });
  if (conv.messages.length > config.bot.maxHistory) {
    conv.messages = conv.messages.slice(-config.bot.maxHistory);
  }

  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: systemPrompt },
    ...(conv.messages as ChatCompletionMessageParam[]),
  ];

  try {
    console.log(`[Chat] Sending request: model=${config.openai.chatModel}, messages=${conv.messages.length}`);
    const response = await getClient().chat.completions.create({
      model: config.openai.chatModel,
      messages,
      max_tokens: config.openai.maxTokens,
      temperature: 0.8,
      stream: false,
    });

    if (!response?.choices?.length) {
      console.error('[Chat] Empty or malformed response — no choices');
      return 'ขอโทษค่ะ ไอวี่ไม่เข้าใจ';
    }

    const raw = response.choices[0].message?.content || '';
    console.log('[Chat] Raw AI response:', JSON.stringify(raw));

    const trimmed = raw.trim();
    console.log('[Chat] Trimmed AI response:', JSON.stringify(trimmed));

    const trimmedUpper = trimmed.toUpperCase();
    if (!trimmed) {
      console.log('[Chat] -> Empty response (blank/whitespace only), treating as SILENT');
      conv.messages.pop();
      return '';
    }
    if (trimmedUpper === '[SILENT]') {
      console.log('[Chat] -> SILENT');
      conv.messages.pop();
      return '';
    }
    if (trimmedUpper.startsWith('[PLAY_MUSIC]')) {
      console.log('[Chat] -> PLAY_MUSIC');
      conv.messages.push({ role: 'assistant', content: trimmed });
      conv.lastUpdated = Date.now();
      return trimmed;
    }

    console.log('[Chat] -> Normal response');
    conv.messages.push({ role: 'assistant', content: trimmed });
    conv.lastUpdated = Date.now();
    return trimmed;
  } catch (error: any) {
    const msg = error?.message || error;
    console.error('[Chat] AI error:', msg);
    return `ขอโทษค่ะ ไอวี่ติดปัญหา: ${msg}`;
  }
}

export function clearConversation(guildId: string): void {
  conversations.delete(guildId);
}
