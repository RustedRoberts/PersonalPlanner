import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import OpenAI, { toFile } from "openai";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN!;
const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET!;

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

interface TelegramVoice {
  file_id: string;
  duration: number;
}

interface TelegramMessage {
  message_id: number;
  chat: { id: number };
  voice?: TelegramVoice;
}

interface TelegramUpdate {
  message?: TelegramMessage;
}

async function sendTelegramMessage(chatId: number, text: string): Promise<void> {
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const secretHeader = req.headers.get("x-telegram-bot-api-secret-token");
  if (secretHeader !== WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const update: TelegramUpdate = await req.json();
  const message = update.message;

  if (!message?.voice) {
    return NextResponse.json({ ok: true });
  }

  const chatId = message.chat.id;
  const messageId = String(message.message_id);

  try {
    // Resolve the file download path from Telegram
    const fileRes = await fetch(
      `https://api.telegram.org/bot${BOT_TOKEN}/getFile?file_id=${message.voice.file_id}`
    );
    const fileData = await fileRes.json();
    if (!fileData.ok) throw new Error(`Telegram getFile failed: ${JSON.stringify(fileData)}`);

    const filePath: string = fileData.result.file_path;

    // Download audio
    const audioRes = await fetch(
      `https://api.telegram.org/file/bot${BOT_TOKEN}/${filePath}`
    );
    if (!audioRes.ok) throw new Error(`Audio download failed: ${audioRes.status}`);
    const audioBuffer = Buffer.from(await audioRes.arrayBuffer());

    // Transcribe via Whisper
    const audioFile = await toFile(audioBuffer, "voice.ogg", { type: "audio/ogg" });
    const transcription = await openai.audio.transcriptions.create({
      file: audioFile,
      model: "whisper-1",
    });

    // Persist to Supabase
    const { error: dbError } = await supabase.from("ideas").insert({
      telegram_message_id: messageId,
      raw_transcript: transcription.text,
      status: "raw",
    });
    if (dbError) throw dbError;

    await sendTelegramMessage(chatId, "Got it — logged as a raw idea.");
  } catch (err) {
    console.error("telegram-webhook error:", err);
    try {
      await sendTelegramMessage(
        chatId,
        "Something went wrong logging that — sorry, try again?"
      );
    } catch {
      // best-effort reply, ignore secondary failure
    }
  }

  // Always return 200 so Telegram doesn't retry-storm us
  return NextResponse.json({ ok: true });
}
