# 🌸 Ivy - Discord AI Voice Bot

An AI Discord bot that can join voice channels, listen to users speaking, transcribe their speech, respond with AI-generated replies, and speak back in Thai (or Japanese) voice.

## Todo
- **Change from Chromium-STT to real STT model** : trying to integrate it, seperate STT runtime for each people in voice channel
- *Fix bug***

## Known issue
-

## Features

- **Voice Chat**: Join voice channels and respond to spoken conversations
- **Speech-to-Text**: Chromium STT (browser-based, free)
- **AI Chat**: OpenAI-compatible API (PSU Blue, OpenRouter, Ollama, etc.)
- **Text-to-Speech**: Free TTS via edge-tts with Thai female voice
- **Slash Commands**: `/join`, `/leave`, `/chat <message>`, `more... `
- **Music Command**: Tell Aivy to play some music (require !vy-helper bot will come later)

## Architecture

```
User speaks → Chromium STT → OpenAI-compatible GPT → edge-tts → Voice playback
```

## Setup

### 1. Prerequisites

- Node.js 18+
- FFmpeg (edge-tts requires it)
- Chromium (for browser-based STT)
- Discord Bot Token
- OpenAI-compatible API provider

### 2. Install Dependencies

```bash
npm install
cp .env.example .env
```

### 3. Configure `.env`

```
DISCORD_TOKEN=your_discord_bot_token_here
BOT_CLIENT_ID=your_bot_client_id_here
OPENAI_API_KEY=your_api_key_here
OPENAI_BASE_URL=your_ai_provider_base_url #leave blank if use OpenAI as provider
CHAT_MODEL=qwen/qwen3.6-plus
```

### 5. Run

```bash
npm run dev
```

## Commands
| Command | Description |
|---------|-------------|
| `/join` | Bot joins your current voice channel |
| `/leave` | Bot leaves the voice channel |
| `/chat <message>` | Chat with Ivy via text |
| `/music_channel <channel>` | Setting music channel for bot can use music command |
| `/voicemode <smart,always,namqeonly>` | Set voice respones mode in voice channel |
| `/help` | Show this message |

## License

MIT
