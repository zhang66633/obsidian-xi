import { describe, expect, it } from "vitest";
import { buildInsertText, buildWebContextBlock, buildWebNoteBody, toWebSources } from "./webNote";
import type { SearchResult } from "./webSearch";

const results: SearchResult[] = [
  { title: "文章一", url: "https://a", snippet: "摘要一" },
  { title: "文章二", url: "https://b", snippet: "" },
];

describe("toWebSources", () => {
  it("编号从 1 开始", () => {
    expect(toWebSources(results)).toEqual([
      { index: 1, title: "文章一", url: "https://a" },
      { index: 2, title: "文章二", url: "https://b" },
    ]);
  });
});

describe("buildWebContextBlock", () => {
  it("编号 [W1]…，含标题/URL/摘要与引用指令", () => {
    const block = buildWebContextBlock(results, "zh");
    expect(block).toContain("[W1] 文章一");
    expect(block).toContain("https://a");
    expect(block).toContain("摘要一");
    expect(block).toContain("[W2] 文章二");
    expect(block).toContain("[W1] 等编号");
    expect(block.startsWith("\n\n")).toBe(true);
  });

  it("空结果 → 空串；英文不混中文", () => {
    expect(buildWebContextBlock([], "zh")).toBe("");
    const en = buildWebContextBlock(results, "en");
    expect(en).toContain("[Web search sources]");
    expect(en).not.toContain("网页");
  });
});

describe("buildInsertText", () => {
  it("回答 + 引用块来源链接", () => {
    const text = buildInsertText("回答正文", toWebSources(results), "zh");
    expect(text).toBe("回答正文\n\n> 来源：\n> - [文章一](https://a)\n> - [文章二](https://b)");
  });

  it("无来源：只有回答", () => {
    expect(buildInsertText("回答正文", [], "zh")).toBe("回答正文");
    expect(buildInsertText("answer", [], "en")).toBe("answer");
  });
});

describe("buildWebNoteBody", () => {
  it("含搜索词、回答、来源链接与原笔记双链", () => {
    const body = buildWebNoteBody("回答", "注意力 训练", toWebSources(results), "笔记/学习.md", "zh");
    expect(body).toContain("# 联网资料");
    expect(body).toContain("> 搜索词: 注意力 训练");
    expect(body).toContain("回答");
    expect(body).toContain("## 来源");
    expect(body).toContain("- [文章一](https://a)");
    expect(body).toContain("相关笔记: [[笔记/学习]]");
  });

  it("无原笔记路径：省略双链行；英文标题", () => {
    const body = buildWebNoteBody("answer", "q", [], "", "en");
    expect(body).toContain("# Web research");
    expect(body).not.toContain("[[");
    expect(body).not.toContain("## Sources");
  });
});