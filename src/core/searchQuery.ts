/**
 * 希XI — 搜索词生成（纯 TS）
 *
 * 联网开关开启后，用一次 LLM 调用把「用户问题 + 笔记摘录」浓缩成搜索词。
 * 走 anatomy 同款三段式：提示词构造 + 宽容解析 + transport 注入。
 * 任何失败都降级返回原问题——搜索词生成不能挡住回答。
 */

import { chatCompletion } from "./llm";
import type { ChatMessage, Transport } from "./llm";
import { extractJsonObject } from "./json";

export interface SearchQueryConfig {
  baseUrl: string;
  apiKey: string;
  chatModel: string;
  language?: "zh" | "en";
  maxOutputTokens?: number;
}

const EXCERPT_LIMIT = 2000;
const QUERY_MAX = 200;

export function buildSearchQueryMessages(question: string, noteExcerpt: string, lang: "zh" | "en"): ChatMessage[] {
  const system =
    lang === "zh"
      ? "你是搜索词生成助手。只输出一个 JSON 对象，不要解释，不要 Markdown 围栏。"
      : "You are a search-query generator. Output a single JSON object only, no explanation, no Markdown fences.";
  const instruction =
    lang === "zh"
      ? '根据用户问题和笔记摘录，生成一个适合网页搜索引擎的搜索词，输出 JSON：{"query":"搜索词"}。' +
        "搜索词不超过 30 字，抓住问题与笔记的关键术语；问题本身已适合搜索时可直接沿用。"
      : 'Turn the question and note excerpt into one web-search query. Output JSON: {"query":"..."}. ' +
        "Keep it under 20 words, using the key terms of the question and note; reuse the question itself when it already works.";
  const user =
    `${instruction}\n\n${lang === "zh" ? "问题" : "Question"}: ${question}\n` +
    `${lang === "zh" ? "笔记摘录" : "Note excerpt"}:\n---\n${noteExcerpt.slice(0, EXCERPT_LIMIT)}\n---`;
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/** 宽容解析：推理前缀/围栏均可；query 缺失或非字符串返回 null */
export function parseSearchQuery(text: string): string | null {
  const obj = extractJsonObject(text);
  const query = obj?.query;
  if (typeof query !== "string") return null;
  const trimmed = query.trim();
  return trimmed === "" ? null : trimmed.slice(0, QUERY_MAX);
}

export async function runSearchQuery(
  transport: Transport,
  cfg: SearchQueryConfig,
  question: string,
  noteExcerpt: string,
): Promise<string> {
  const lang = cfg.language ?? "zh";
  try {
    const raw = await chatCompletion(
      transport,
      { baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, chatModel: cfg.chatModel },
      buildSearchQueryMessages(question, noteExcerpt, lang),
      { temperature: 0, maxTokens: Math.min(cfg.maxOutputTokens ?? 1024, 1024) },
    );
    return parseSearchQuery(raw) ?? question;
  } catch {
    return question;
  }
}