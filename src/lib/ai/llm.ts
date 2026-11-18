import "server-only";
import type { z } from "zod";
import { extractJson } from "../enrichment/schema";

/**
 * OpenRouter chat completions (OpenAI-compatible). Models come from env so they can be swapped
 * without a deploy: LLM_MODEL plus optional comma-separated LLM_FALLBACK_MODELS.
 */
const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

export class LLMNotConfigured extends Error {
  constructor() {
    super("OPENROUTER_API_KEY / LLM_MODEL not set");
  }
}

export function llmConfigured(): boolean {
  return !!process.env.OPENROUTER_API_KEY && !!process.env.LLM_MODEL;
}

function models(): string[] {
  const primary = process.env.LLM_MODEL!;
  const fallbacks = (process.env.LLM_FALLBACK_MODELS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [primary, ...fallbacks.filter((m) => m !== primary)];
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface JsonResult<T> {
  data: T;
  model: string;
  usage: { input_tokens: number | null; output_tokens: number | null };
}

interface CompletionResponse {
  model?: string;
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string; code?: number | string };
}

async function complete(body: Record<string, unknown>, timeoutMs: number): Promise<{ status: number; json: CompletionResponse }> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json().catch(() => ({}))) as CompletionResponse;
  return { status: res.status, json };
}

/**
 * Ask for a JSON object matching `schema` (zod) / `jsonSchema` (sent as response_format).
 * - Not every free model/provider supports structured outputs; if the request is rejected we
 *   retry without response_format and rely on the prompt + zod.
 * - If the reply fails validation, we retry once with the validation error appended.
 */
export async function chatJson<T>(opts: {
  messages: ChatMessage[];
  schema: z.ZodType<T>;
  jsonSchema: Record<string, unknown>;
  schemaName: string;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<JsonResult<T>> {
  if (!llmConfigured()) throw new LLMNotConfigured();
  const timeoutMs = opts.timeoutMs ?? 90_000;
  const [model, ...fallbacks] = models();
  let messages = [...opts.messages];
  let useResponseFormat = true;

  for (let attempt = 0; attempt < 3; attempt++) {
    const body: Record<string, unknown> = {
      model,
      ...(fallbacks.length ? { models: [model, ...fallbacks] } : {}),
      messages,
      max_tokens: opts.maxTokens ?? 4000,
      temperature: 0.2,
      ...(useResponseFormat
        ? { response_format: { type: "json_schema", json_schema: { name: opts.schemaName, strict: true, schema: opts.jsonSchema } } }
        : {}),
    };
    const { status, json } = await complete(body, timeoutMs);

    if (status === 400 && useResponseFormat) {
      useResponseFormat = false; // provider doesn't do structured outputs — prompt-only JSON
      continue;
    }
    if (status === 429) throw new RetryableLLMError("rate_limited");
    if (status >= 500 || status === 408) throw new RetryableLLMError(`upstream_${status}`);
    if (status !== 200) throw new Error(`llm_${status}: ${json.error?.message ?? "unknown error"}`);

    const text = json.choices?.[0]?.message?.content ?? "";
    let parsed: unknown;
    let problem: string;
    try {
      parsed = extractJson(text);
      const r = opts.schema.safeParse(parsed);
      if (r.success) {
        return {
          data: r.data,
          model: json.model ?? model,
          usage: { input_tokens: json.usage?.prompt_tokens ?? null, output_tokens: json.usage?.completion_tokens ?? null },
        };
      }
      problem = r.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch (e) {
      problem = (e as Error).message;
    }
    messages = [
      ...opts.messages,
      { role: "assistant", content: text.slice(0, 4000) },
      { role: "user", content: `That reply was not valid (${problem}). Reply again with only the corrected JSON object.` },
    ];
  }
  throw new Error("llm_invalid_output");
}

export class RetryableLLMError extends Error {}
