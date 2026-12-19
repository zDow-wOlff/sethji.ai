import { GoogleGenAI, type ContentListUnion } from "@google/genai";
import { z } from "zod";

export interface GeminiTelemetry {
  modelUsed: string;
  latencyMs: number;
  fallbackAttempts: number;
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Missing GEMINI_API_KEY");
  }
  return new GoogleGenAI({ apiKey });
}

function getModelOrder(): string[] {
  const primary = process.env.GEMINI_PRIMARY_MODEL?.trim() || "gemini-4-hydrogen";
  const fallbacks = (
    process.env.GEMINI_FALLBACK_MODELS ||
    "gemini-3.7-flash,gemini-3.5-flash,gemini-3.5-flash-lite"
  )
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

  return Array.from(new Set([primary, ...fallbacks]));
}

function extractHttpStatus(err: unknown): number | undefined {
  if (typeof err === "object" && err !== null && "status" in err) {
    const n = Number((err as { status?: unknown }).status);
    if (Number.isFinite(n)) return n;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const match = msg.match(/\b(400|401|403|404|408|429|500|503|504)\b/);
  return match ? Number(match[1]) : undefined;
}

export function isFatalClientError(err: unknown): boolean {
  const status = extractHttpStatus(err);
  if (status && [400, 401, 403].includes(status)) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /api[_\s]?key\s*(not\s*valid|invalid|missing)|permission_denied|unauthenticated|invalid_argument/i.test(
    msg
  );
}

export function isRetryableModelError(err: unknown): boolean {
  if (isFatalClientError(err)) return false;
  const status = extractHttpStatus(err);
  if (status && [404, 408, 429, 500, 503, 504].includes(status)) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /429|503|404|timeout|timed out|abort|quota|rate|unavailable|not found|overloaded/i.test(
    msg
  );
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

export async function generateTextWithFallback(params: {
  contents: ContentListUnion;
  systemInstruction?: string;
  temperature?: number;
  responseMimeType?: string;
  timeoutMs?: number;
}): Promise<{ text: string; telemetry: GeminiTelemetry }> {
  const ai = getClient();
  const models = getModelOrder();
  const startedAt = Date.now();
  const timeoutMs = params.timeoutMs ?? 8000;
  let lastError: unknown;

  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await ai.models.generateContent({
        model,
        contents: params.contents,
        config: {
          ...(params.systemInstruction
            ? { systemInstruction: params.systemInstruction }
            : {}),
          temperature: params.temperature ?? 0.2,
          ...(params.responseMimeType
            ? { responseMimeType: params.responseMimeType }
            : {}),
          abortSignal: controller.signal,
        },
      });

      const text = response.text ?? "";
      return {
        text,
        telemetry: {
          modelUsed: model,
          latencyMs: Date.now() - startedAt,
          fallbackAttempts: idx,
        },
      };
    } catch (err) {
      lastError = err;
      // Fail-fast immediately on HTTP 400/401/403 (bad key / malformed request)
      if (isFatalClientError(err) || !isRetryableModelError(err)) {
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("All Gemini models failed");
}

export async function generateJsonWithFallback<T>(
  params: {
    contents: ContentListUnion;
    systemInstruction: string;
    temperature?: number;
    timeoutMs?: number;
  },
  schema: z.ZodType<T>
): Promise<{ data: T; telemetry: GeminiTelemetry }> {
  const { text, telemetry } = await generateTextWithFallback({
    ...params,
    responseMimeType: "application/json",
  });

  const parsedJson = extractJsonObject(text);
  const validated = schema.parse(parsedJson);
  return { data: validated, telemetry };
}

export async function generateEmbedding768(
  text: string
): Promise<number[] | null> {
  const cleaned = text.trim();
  if (!cleaned || !process.env.GEMINI_API_KEY) return null;

  try {
    const ai = getClient();
    const model =
      process.env.GEMINI_EMBEDDING_MODEL?.trim() || "gemini-embedding-001";
    const response = await ai.models.embedContent({
      model,
      contents: cleaned,
      config: {
        outputDimensionality: 768,
      },
    });

    const values = response.embeddings?.[0]?.values;
    if (!values || values.length !== 768) {
      return null;
    }
    return values;
  } catch {
    return null;
  }
}

const AudioTranscriptionSchema = z.object({
  transcript: z.string().min(1),
  detectedLanguage: z
    .enum([
      "hindi_devanagari",
      "hinglish",
      "english",
      "gujarati",
      "marathi",
      "other",
    ])
    .default("hinglish"),
});

/**
 * Transcribes WhatsApp voice notes (audio/ogg, audio/mp3, audio/wav, audio/webm)
 * using Gemini Flash multimodal audio input.
 */
export async function transcribeAudioWithGemini(params: {
  base64Audio: string;
  mimeType: string;
  contextHint?: "buyer" | "staff";
}): Promise<{
  transcript: string;
  detectedLanguage: string;
  telemetry: GeminiTelemetry;
}> {
  const { data, telemetry } = await generateJsonWithFallback(
    {
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType || "audio/ogg",
                data: params.base64Audio,
              },
            },
            {
              text: [
                `Transcribe this Indian B2B ${params.contextHint === "staff" ? "staff/owner" : "buyer"} WhatsApp voice note accurately.`,
                "Preserve numbers, quantities (kg/bag/bori/ton), SKU names, pincodes, and discount percentages verbatim.",
                'Return JSON: { "transcript": "...", "detectedLanguage": "hinglish|hindi_devanagari|english|gujarati|marathi|other" }',
              ].join(" "),
            },
          ],
        },
      ],
      systemInstruction:
        "You are an accurate multilingual Indian mandi voice-note transcriber.",
      temperature: 0.1,
      timeoutMs: 12000,
    },
    AudioTranscriptionSchema
  );

  return {
    transcript: data.transcript.trim(),
    detectedLanguage: data.detectedLanguage,
    telemetry,
  };
}
