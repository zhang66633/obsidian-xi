/**
 * 希XI — 联网搜索客户端（纯 TS）
 *
 * 可配置服务商：Tavily / 博查 Bocha。请求构造与响应归一化集中在这里，
 * 传输经 Transport 注入（Obsidian 侧 requestUrl 免 CORS，见 D3/D5）。
 * 隐私约定：发往搜索服务商的只有搜索词字符串，笔记全文不外发（D5）。
 */

import { buildHeaders } from "./llm";
import type { Transport } from "./llm";

export type SearchProviderId = "tavily" | "bocha" | "deepseek";

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchConfig {
  provider: SearchProviderId;
  apiKey: string;
  count: number;
}

export class SearchError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "SearchError";
  }
}

const SEARCH_TIMEOUT_MS = 30_000;
const SNIPPET_MAX = 300;

export function buildSearchRequest(
  provider: SearchProviderId,
  apiKey: string,
  query: string,
  count: number,
): { url: string; headers: Record<string, string>; body: unknown } {
  if (provider === "bocha") {
    return {
      url: "https://api.bochaai.com/v1/web-search",
      headers: buildHeaders(apiKey),
      body: { query, count, summary: true, freshness: "noLimit" },
    };
  }
  if (provider === "deepseek") {
    return {
      url: "https://api.deepseek.com/v1/tools/search",
      headers: buildHeaders(apiKey),
      body: { query, count, need_content: false },
    };
  }
  return {
    url: "https://api.tavily.com/search",
    headers: buildHeaders(apiKey),
    body: { query, max_results: count, search_depth: "basic" },
  };
}

interface RawItem {
  title: unknown;
  url: unknown;
  snippet: unknown;
}

function rawItems(provider: SearchProviderId, json: unknown): RawItem[] {
  if (!json || typeof json !== "object") return [];
  if (provider === "bocha") {
    const value = (json as { data?: { webPages?: { value?: unknown } } }).data?.webPages?.value;
    if (!Array.isArray(value)) return [];
    return value.map((item) => {
      const it = (item ?? {}) as { name?: unknown; url?: unknown; summary?: unknown; snippet?: unknown };
      return { title: it.name, url: it.url, snippet: it.summary ?? it.snippet };
    });
  }
  const results = (json as { results?: unknown }).results;
  if (!Array.isArray(results)) return [];
  if (provider === "deepseek") {
    return results.map((item) => {
      const it = (item ?? {}) as { title?: unknown; url?: unknown; summary?: unknown; snippet?: unknown };
      return { title: it.title, url: it.url, snippet: it.summary || it.snippet };
    });
  }
  return results.map((item) => {
    const it = (item ?? {}) as { title?: unknown; url?: unknown; content?: unknown };
    return { title: it.title, url: it.url, snippet: it.content };
  });
}

/** 归一化：过滤缺 url/title 项、按 url 去重、摘要截断 */
export function normalizeSearchResults(provider: SearchProviderId, json: unknown): SearchResult[] {
  const seen = new Set<string>();
  const out: SearchResult[] = [];
  for (const item of rawItems(provider, json)) {
    if (typeof item.title !== "string" || typeof item.url !== "string") continue;
    const title = item.title.trim();
    const url = item.url.trim();
    if (title === "" || url === "" || seen.has(url)) continue;
    seen.add(url);
    const snippet = typeof item.snippet === "string" ? item.snippet.trim().slice(0, SNIPPET_MAX) : "";
    out.push({ title, url, snippet });
  }
  return out;
}

function errorMessageFromPayload(json: unknown): string | undefined {
  if (!json || typeof json !== "object") return undefined;
  const obj = json as { detail?: unknown; message?: unknown; msg?: unknown; error?: { message?: unknown } };
  for (const value of [obj.detail, obj.message, obj.msg, obj.error?.message]) {
    if (typeof value === "string" && value !== "") return value;
  }
  return undefined;
}

export async function webSearch(transport: Transport, cfg: SearchConfig, query: string): Promise<SearchResult[]> {
  const req = buildSearchRequest(cfg.provider, cfg.apiKey, query, cfg.count);
  const res = await transport.postJson(req.url, req.headers, req.body, SEARCH_TIMEOUT_MS);
  if (!res.ok) {
    const detail = errorMessageFromPayload(res.json) ?? `HTTP ${res.status}`;
    throw new SearchError(detail, res.status);
  }
  // 博查 HTTP 200 也可能带业务错误码
  if (cfg.provider === "bocha" && res.json && typeof res.json === "object") {
    const code = (res.json as { code?: unknown }).code;
    if (typeof code === "number" && code !== 200) {
      throw new SearchError(errorMessageFromPayload(res.json) ?? `Bocha code ${code}`, code);
    }
  }
  return normalizeSearchResults(cfg.provider, res.json);
}