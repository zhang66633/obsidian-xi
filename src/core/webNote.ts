/**
 * 希XI — 联网结果的文字装配（纯 TS）
 *
 * 三件事：搜索结果 → 注入回答 prompt 的上下文块；回答 → 插入笔记的文本；
 * 回答 → 独立资料笔记正文。来源元数据（WebSearchMeta）随消息落盘。
 */

import type { SearchProviderId, SearchResult } from "./webSearch";

export interface WebSource {
  index: number;
  title: string;
  url: string;
}

export interface WebSearchMeta {
  query: string;
  provider: SearchProviderId;
  sources: WebSource[];
  /** 搜索失败/无结果时的降级说明；回答本身不受影响 */
  error?: string;
}

export function toWebSources(results: SearchResult[]): WebSource[] {
  return results.map((r, i) => ({ index: i + 1, title: r.title, url: r.url }));
}

/** 注入回答 prompt 的网页上下文块，编号 [W1]… 与 RAG 的 [n] 区分 */
export function buildWebContextBlock(results: SearchResult[], lang: "zh" | "en"): string {
  if (results.length === 0) return "";
  const zh = lang === "zh";
  const lines: string[] = [
    "",
    "",
    zh ? "【网页搜索来源】" : "[Web search sources]",
  ];
  results.forEach((r, i) => {
    lines.push(`[W${i + 1}] ${r.title}`, r.url);
    if (r.snippet !== "") lines.push(r.snippet);
  });
  lines.push(
    zh
      ? "回答时引用网页来源请用 [W1] 等编号标注；网页内容与笔记冲突时指出差异，不要编造来源。"
      : "Cite web sources as [W1] etc.; flag conflicts between web content and the note, never invent sources.",
  );
  return lines.join("\n");
}

/** 插入当前笔记的文本：回答 + 引用块（无来源时只有回答） */
export function buildInsertText(answer: string, sources: WebSource[], lang: "zh" | "en"): string {
  const text = answer.trim();
  if (sources.length === 0) return text;
  const lines = [text, "", lang === "zh" ? "> 来源：" : "> Sources:"];
  for (const s of sources) lines.push(`> - [${s.title}](${s.url})`);
  return lines.join("\n");
}

/** 独立资料笔记正文：搜索词 + 回答 + 来源链接 + 原笔记双链 */
export function buildWebNoteBody(
  answer: string,
  query: string,
  sources: WebSource[],
  sourceNotePath: string,
  lang: "zh" | "en",
): string {
  const zh = lang === "zh";
  const lines: string[] = [
    `# ${zh ? "联网资料" : "Web research"}`,
    "",
    `> ${zh ? "搜索词" : "Query"}: ${query}`,
    "",
    answer.trim(),
  ];
  if (sources.length > 0) {
    lines.push("", `## ${zh ? "来源" : "Sources"}`);
    for (const s of sources) lines.push(`- [${s.title}](${s.url})`);
  }
  if (sourceNotePath !== "") {
    lines.push("", `${zh ? "相关笔记" : "Related note"}: [[${sourceNotePath.replace(/\.md$/, "")}]]`);
  }
  return lines.join("\n").trim();
}