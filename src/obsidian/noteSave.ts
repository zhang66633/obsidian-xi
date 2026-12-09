/**
 * 希XI — xi-前缀资料笔记落盘（Obsidian 侧）
 * 与整合面板同款命名：xi-{prefix}-{时间戳}.md，重名递增；创建后打开。
 */

import type LingxiPlugin from "../main";

export async function createXiNote(
  plugin: LingxiPlugin,
  prefix: string,
  frontmatterLines: string[],
  body: string,
): Promise<string> {
  const now = new Date();
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  let path = `xi-${prefix}-${stamp}.md`;
  let n = 1;
  while (await plugin.app.vault.adapter.exists(path)) {
    path = `xi-${prefix}-${stamp}-${n++}.md`;
  }
  const fm = ["---", ...frontmatterLines, "---", "", ""].join("\n");
  await plugin.app.vault.create(path, `${fm}${body}\n`);
  await plugin.app.workspace.openLinkText(path.replace(/\.md$/, ""), "", false);
  return path;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}