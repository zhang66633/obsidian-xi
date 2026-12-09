/**
 * 希XI — 写入前审阅弹窗（D4：半自动写权限）
 * 插入笔记 / 存为资料笔记共用：内容先落进可编辑 textarea，确认才写入。
 */

import { App, Modal } from "obsidian";

export interface InsertPreviewOptions {
  title: string;
  initialText: string;
  confirmText: string;
  cancelText: string;
  onConfirm: (text: string) => void;
}

export class InsertPreviewModal extends Modal {
  constructor(
    app: App,
    private options: InsertPreviewOptions,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("lingxi-modal");
    contentEl.createEl("h3", { text: this.options.title });
    const area = contentEl.createEl("textarea", { cls: "lingxi-draft-edit" });
    area.value = this.options.initialText;
    area.rows = 14;

    const btns = contentEl.createDiv({ cls: "lingxi-modal-btns" });
    const cancel = btns.createEl("button", { text: this.options.cancelText });
    cancel.addEventListener("click", () => this.close());
    const ok = btns.createEl("button", { cls: "mod-cta", text: this.options.confirmText });
    ok.addEventListener("click", () => {
      const text = area.value;
      this.close();
      this.options.onConfirm(text);
    });
    window.setTimeout(() => area.focus(), 50);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}