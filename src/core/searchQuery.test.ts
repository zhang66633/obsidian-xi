import { describe, expect, it } from "vitest";
import { buildSearchQueryMessages, parseSearchQuery, runSearchQuery } from "./searchQuery";
import type { Transport } from "./llm";

describe("buildSearchQueryMessages", () => {
  it("中文提示词带 JSON schema，摘录截 2000 字", () => {
    const messages = buildSearchQueryMessages("怎么训练注意力？", "x".repeat(5000), "zh");
    expect(messages[0]?.content).toContain("只输出一个 JSON 对象");
    expect(messages[1]?.content).toContain('{"query":"搜索词"}');
    expect(messages[1]?.content).toContain("怎么训练注意力？");
    expect(messages[1]?.content.length).toBeLessThan(2600);
  });

  it("英文提示词不混中文指令", () => {
    const messages = buildSearchQueryMessages("how to train attention?", "note", "en");
    expect(messages[0]?.content).toContain("single JSON object");
    expect(messages[1]?.content).toContain("Note excerpt");
  });
});

describe("parseSearchQuery", () => {
  it("推理前缀 + 围栏：取最后一个可解析对象", () => {
    const raw = '先想想 schema：{"query":"示例"}\n```json\n{"query":"注意力 训练方法"}\n```';
    expect(parseSearchQuery(raw)).toBe("注意力 训练方法");
  });

  it("query 缺失 / 非字符串 / 空白 → null", () => {
    expect(parseSearchQuery('{"other":"x"}')).toBeNull();
    expect(parseSearchQuery('{"query":123}')).toBeNull();
    expect(parseSearchQuery('{"query":"   "}')).toBeNull();
    expect(parseSearchQuery("没有 JSON")).toBeNull();
  });

  it("超长 query 截 200 字", () => {
    expect(parseSearchQuery(`{"query":"${"q".repeat(300)}"}`)).toHaveLength(200);
  });
});

describe("runSearchQuery", () => {
  const cfg = { baseUrl: "https://gw/v1", apiKey: "k", chatModel: "m" };

  it("成功：返回生成的搜索词", async () => {
    const transport: Transport = {
      async postJson() {
        return {
          status: 200,
          ok: true,
          json: { choices: [{ message: { content: '{"query":"注意力 训练"}' } }] },
        };
      },
    };
    expect(await runSearchQuery(transport, cfg, "原问题", "摘录")).toBe("注意力 训练");
  });

  it("解析失败：降级返回原问题", async () => {
    const transport: Transport = {
      async postJson() {
        return { status: 200, ok: true, json: { choices: [{ message: { content: "自由文本" } }] } };
      },
    };
    expect(await runSearchQuery(transport, cfg, "原问题", "摘录")).toBe("原问题");
  });

  it("LLM 报错（含 content:null）：降级返回原问题", async () => {
    const transport: Transport = {
      async postJson() {
        return { status: 200, ok: true, json: { choices: [{ message: { content: null }, finish_reason: "length" }] } };
      },
    };
    expect(await runSearchQuery(transport, cfg, "原问题", "摘录")).toBe("原问题");
  });

  it("maxTokens 不超过 1024", async () => {
    let body: unknown;
    const transport: Transport = {
      async postJson(_url, _headers, b) {
        body = b;
        return { status: 200, ok: true, json: { choices: [{ message: { content: '{"query":"q"}' } }] } };
      },
    };
    await runSearchQuery(transport, { ...cfg, maxOutputTokens: 8192 }, "问题", "");
    expect((body as { max_tokens: number }).max_tokens).toBe(1024);
  });
});