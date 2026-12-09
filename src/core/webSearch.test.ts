import { describe, expect, it } from "vitest";
import { SearchError, buildSearchRequest, normalizeSearchResults, webSearch } from "./webSearch";
import type { Transport } from "./llm";

describe("buildSearchRequest", () => {
  it("Tavily：URL / Bearer / body 字段", () => {
    const req = buildSearchRequest("tavily", "key-t", "注意力 训练", 5);
    expect(req.url).toBe("https://api.tavily.com/search");
    expect(req.headers["Authorization"]).toBe("Bearer key-t");
    expect(req.body).toEqual({ query: "注意力 训练", max_results: 5, search_depth: "basic" });
  });

  it("Bocha：URL / Bearer / body 字段", () => {
    const req = buildSearchRequest("bocha", "key-b", "注意力 训练", 8);
    expect(req.url).toBe("https://api.bochaai.com/v1/web-search");
    expect(req.headers["Authorization"]).toBe("Bearer key-b");
    expect(req.body).toEqual({ query: "注意力 训练", count: 8, summary: true, freshness: "noLimit" });
  });

  it("DeepSeek：URL / Bearer / body 字段（need_content=false 省 token）", () => {
    const req = buildSearchRequest("deepseek", "key-d", "注意力 训练", 5);
    expect(req.url).toBe("https://api.deepseek.com/v1/tools/search");
    expect(req.headers["Authorization"]).toBe("Bearer key-d");
    expect(req.body).toEqual({ query: "注意力 训练", count: 5, need_content: false });
  });
});

describe("normalizeSearchResults", () => {
  it("Tavily：results[].{title,url,content}", () => {
    const json = {
      results: [
        { title: "T1", url: "https://a", content: "摘要一" },
        { title: "T2", url: "https://b", content: "摘要二" },
      ],
    };
    expect(normalizeSearchResults("tavily", json)).toEqual([
      { title: "T1", url: "https://a", snippet: "摘要一" },
      { title: "T2", url: "https://b", snippet: "摘要二" },
    ]);
  });

  it("Bocha：data.webPages.value[].{name,url,summary}，summary 优先于 snippet", () => {
    const json = {
      code: 200,
      data: {
        webPages: {
          value: [
            { name: "B1", url: "https://a", summary: "长摘要", snippet: "短摘要" },
            { name: "B2", url: "https://b", snippet: "只有短摘要" },
          ],
        },
      },
    };
    expect(normalizeSearchResults("bocha", json)).toEqual([
      { title: "B1", url: "https://a", snippet: "长摘要" },
      { title: "B2", url: "https://b", snippet: "只有短摘要" },
    ]);
  });

  it("Bocha：data.webPages 缺失 → 空数组不抛错", () => {
    expect(normalizeSearchResults("bocha", { code: 200, data: {} })).toEqual([]);
    expect(normalizeSearchResults("bocha", null)).toEqual([]);
  });

  it("DeepSeek：results[].{title,url,summary||snippet}，空 summary 回退 snippet", () => {
    const json = {
      results: [
        { title: "D1", url: "https://a", summary: "长摘要", snippet: "短摘要", rerank_score: 2.4 },
        { title: "D2", url: "https://b", summary: "", snippet: "只有短摘要" },
      ],
    };
    expect(normalizeSearchResults("deepseek", json)).toEqual([
      { title: "D1", url: "https://a", snippet: "长摘要" },
      { title: "D2", url: "https://b", snippet: "只有短摘要" },
    ]);
    expect(normalizeSearchResults("deepseek", { results: [] })).toEqual([]);
  });

  it("过滤缺 url/title 项、按 url 去重、摘要截 300 字", () => {
    const json = {
      results: [
        { title: "", url: "https://a", content: "x" },
        { title: "无 URL", content: "x" },
        { title: "T1", url: "https://a", content: "y".repeat(400) },
        { title: "重复", url: "https://a", content: "z" },
        { title: "T2", url: "https://b" },
      ],
    };
    const out = normalizeSearchResults("tavily", json);
    expect(out).toHaveLength(2);
    expect(out[0]?.snippet).toHaveLength(300);
    expect(out[1]).toEqual({ title: "T2", url: "https://b", snippet: "" });
  });
});

describe("webSearch", () => {
  const okTransport = (json: unknown): Transport => ({
    async postJson() {
      return { status: 200, ok: true, json };
    },
  });

  it("成功：归一化返回", async () => {
    const results = await webSearch(
      okTransport({ results: [{ title: "T", url: "https://a", content: "s" }] }),
      { provider: "tavily", apiKey: "k", count: 5 },
      "q",
    );
    expect(results).toEqual([{ title: "T", url: "https://a", snippet: "s" }]);
  });

  it("搜索走 30s 超时（独立于 LLM 的 180s）", async () => {
    let timeout = 0;
    const transport: Transport = {
      async postJson(_url, _headers, _body, timeoutMs) {
        timeout = timeoutMs ?? 0;
        return { status: 200, ok: true, json: { results: [] } };
      },
    };
    await webSearch(transport, { provider: "tavily", apiKey: "k", count: 5 }, "q");
    expect(timeout).toBe(30_000);
  });

  it("Tavily 401：抛 SearchError 带 detail", async () => {
    const transport: Transport = {
      async postJson() {
        return { status: 401, ok: false, json: { detail: "invalid api key" } };
      },
    };
    await expect(webSearch(transport, { provider: "tavily", apiKey: "bad", count: 5 }, "q")).rejects.toThrow(
      SearchError,
    );
    await expect(webSearch(transport, { provider: "tavily", apiKey: "bad", count: 5 }, "q")).rejects.toThrow(
      "invalid api key",
    );
  });

  it("Bocha HTTP 200 但业务码非 200：抛 SearchError", async () => {
    const transport: Transport = {
      async postJson() {
        return { status: 200, ok: true, json: { code: 403, msg: "quota exhausted" } };
      },
    };
    await expect(webSearch(transport, { provider: "bocha", apiKey: "k", count: 5 }, "q")).rejects.toThrow(
      "quota exhausted",
    );
  });

  it("HTTP 错误无 payload：报 HTTP 状态", async () => {
    const transport: Transport = {
      async postJson() {
        return { status: 500, ok: false, json: null };
      },
    };
    await expect(webSearch(transport, { provider: "tavily", apiKey: "k", count: 5 }, "q")).rejects.toThrow("HTTP 500");
  });

  it("DeepSeek 402：OpenAI 嵌套 error.message 也能取出", async () => {
    const transport: Transport = {
      async postJson() {
        return {
          status: 402,
          ok: false,
          json: { error: { message: "Insufficient Balance", type: "invalid_request_error", param: null } },
        };
      },
    };
    await expect(webSearch(transport, { provider: "deepseek", apiKey: "k", count: 5 }, "q")).rejects.toThrow(
      "Insufficient Balance",
    );
  });
});