export interface ConversationMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GuildConversation {
  guildId: string;
  messages: ConversationMessage[];
  lastUpdated: number;
}

export interface ChannelMessage {
  author: string;
  content: string;
  timestamp: number;
}
