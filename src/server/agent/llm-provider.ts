import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

export type ProviderName = "google" | "groq" | "openrouter" | "openai";

export interface ResolvedModel {
  provider: ProviderName;
  modelId: string;
  model: LanguageModel;
}

function buildProvider(name: ProviderName): ResolvedModel | null {
  if (name === "google") {
    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    if (!apiKey) return null;
    const modelId = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const google = createGoogleGenerativeAI({ apiKey });
    return { provider: "google", modelId, model: google(modelId) };
  }

  if (name === "groq") {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) return null;
    const modelId = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
    const groq = createOpenAI({ apiKey, baseURL: "https://api.groq.com/openai/v1" });
    return { provider: "groq", modelId, model: groq.chat(modelId) };
  }

  if (name === "openrouter") {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return null;
    const modelId = process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash";
    const openrouter = createOpenAI({
      apiKey,
      baseURL: "https://openrouter.ai/api/v1",
      headers: {
        "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
        "X-Title": "Twiggy Genie",
      },
    });
    return { provider: "openrouter", modelId, model: openrouter.chat(modelId) };
  }

  if (name === "openai") {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return null;
    const modelId = process.env.OPENAI_MODEL || "gpt-4o-mini";
    const openai = createOpenAI({ apiKey });
    return { provider: "openai", modelId, model: openai.chat(modelId) };
  }

  return null;
}

/**
 * Returns primary + optional fallback LanguageModel candidates so a 429/outage
 * on one LLM provider never takes down the live Genie app.
 */
export function resolveLlmCandidates(): ResolvedModel[] {
  const candidates: ResolvedModel[] = [];
  const primaryName = (process.env.LLM_PROVIDER || "google").toLowerCase() as ProviderName;
  const fallbackName = (process.env.LLM_FALLBACK_PROVIDER || "").toLowerCase() as ProviderName | "";

  const order: ProviderName[] = [
    primaryName,
    ...(fallbackName ? [fallbackName] : []),
    "google",
    "groq",
    "openrouter",
    "openai",
  ];

  const seen = new Set<ProviderName>();
  for (const name of order) {
    if (seen.has(name)) continue;
    seen.add(name);
    const built = buildProvider(name);
    if (built) candidates.push(built);
  }

  return candidates;
}

// Rough per-1M-token USD estimates for eval cost reporting
export function estimateTokenCostUsd(
  provider: ProviderName,
  modelId: string,
  inputTokens: number,
  outputTokens: number
): number {
  let inPerM = 0.15;
  let outPerM = 0.6;
  if (provider === "google" && modelId.includes("2.5-flash")) {
    inPerM = 0.3;
    outPerM = 2.5;
  } else if (provider === "groq") {
    inPerM = 0.59;
    outPerM = 0.79;
  } else if (provider === "openai" && modelId.includes("4o-mini")) {
    inPerM = 0.15;
    outPerM = 0.6;
  }
  return Math.round(((inputTokens / 1_000_000) * inPerM + (outputTokens / 1_000_000) * outPerM) * 1_000_000) / 1_000_000;
}
