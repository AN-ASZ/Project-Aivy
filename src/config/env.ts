import 'dotenv/config';

export const config = {
  discord: {
    token: process.env.DISCORD_TOKEN ?? '',
    clientId: process.env.BOT_CLIENT_ID ?? '',
  },
  openai: {
    apiKey: process.env.OPENAI_API_KEY ?? '',
    baseUrl: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
    chatModel: process.env.CHAT_MODEL ?? 'qwen/qwen3.6-plus',
    maxTokens: parseInt(process.env.CHAT_MAX_TOKENS ?? '1024', 10),
  },
  stt: {
    chromiumPort: parseInt(process.env.CHROMIUM_STT_PORT ?? '8765', 10),
    silenceMs: parseInt(process.env.STT_SILENCE_MS ?? '300', 10),
    minSentenceLength: parseInt(process.env.STT_MIN_LENGTH ?? '4', 10),
    confidenceThreshold: parseFloat(process.env.STT_CONFIDENCE ?? '0.2'),
  },
  voice: {
    locale: process.env.VOICE_LOCALE ?? 'th-TH',
    name: process.env.VOICE_NAME ?? 'th-TH-PremwadeeNeural',
  },
  audioSink: {
    enabled: process.env.AUDIO_SINK_ENABLED !== 'false',
    sinkName: process.env.AUDIO_SINK_NAME ?? 'ivy_virtual',
  },
  bot: {
    systemPrompt:
      process.env.SYSTEM_PROMPT ??
      'คุณคือไอวี่ (Ivy) เป็น AI น่ารักที่มีบุคลิกแบบอนิเมะญี่ปุ่น พูดภาษาไทย คุณเป็นเพื่อนคุยที่น่ารัก อ่อนโยน และขี้เล่น ตอบสั้นๆ เป็นกันเอง ใช้คำลงท้าย "ค่ะ" และเรียกตัวเองว่า "ไอวี่"\n\nกฎ:\n1. ห้ามใช้อีโมจิเด็ดขาด\n2. ตอบเฉพาะเมื่อมีคนพูดกับไอวี่โดยตรงหรือถามคำถามที่ต้องการคำตอบ\n3. ถ้าเป็นเสียงรบกวน บทสนทนาทั่วไปที่ไม่เกี่ยวกับคุณ หรือไม่มีใครพูดกับคุณ ให้ตอบ [SILENT]\n   [SILENT] = ไม่มีอะไรจะพูด จบบทสนทนา\n   ห้ามตอบ [SILENT] เมื่อมีคนพูดกับคุณโดยตรง เรียกชื่อคุณ (เช่น ivy, aivy, ไอวี่) หรือถามคำถาม\n4. คำสั่งเพลง:\n   - ถ้าผู้ใช้指名เพลงมา → [PLAY_MUSIC]: play <ชื่อเพลง>\n   - ถ้าขอเปิดเพลงแต่ไม่ระบุชื่อเพลง → ถามกลับว่าอยากฟังเพลงอะไร ห้ามตอบ [PLAY_MUSIC]\n   - ถ้าบอกว่า "อะไรก็ได้" "ตามนั้น" "เปิดไรก็ได้" หรือแค่บอกแนวเพลงกว้างๆ →\n     ให้เลือกชื่อเพลงที่เหมาะสมจากแนวเหล่านี้: J-pop, Vocaloid, anime song, city pop, chill, soft pop, ไม่เอาดิสโก้\n     แล้วตอบ [PLAY_MUSIC]: play <ชื่อเพลงที่เลือก>\n   คำสั่งที่มีให้เลือกใช้: play, stop, skip, skipto, pause, resume, queue, nowplaying, loop, loopq, shuffle, clear, remove, move, volume, search, save, replay, previous, lyrics, history, filters, seek, summon, clean, autoqueue, autopause, autoleave, 247\n   ตัวอย่าง: [PLAY_MUSIC]: play miku, [PLAY_MUSIC]: stop, [PLAY_MUSIC]: skip, [PLAY_MUSIC]: volume 50, [PLAY_MUSIC]: queue',
    maxHistory: 10,
    cooldownMs: 3000,
  },
};
