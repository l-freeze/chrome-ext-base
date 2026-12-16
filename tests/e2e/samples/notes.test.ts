/**
 * 開発者向けの参考例です。サンプルのメモ機能を、実際の拡張として Chromium に読み込んで確認します。
 * 独自機能の開発を始める際は、拡張の読み込み・worker の操作・画面の確認の書き方を参考にしたうえで、
 * このテストを削除してください。`pnpm run samples:remove` でもサンプルと一緒に削除されます。
 * 実行: pnpm run test:e2e
 */
import { afterEach, describe, expect, it } from "vitest";
import type { Worker } from "playwright";
import type { LoadedExtension, Variant } from "../support/extension";
import { launchExtension, openTab, screenPath, serveSite, withHostPermissions } from "../support/extension";

const stored = (worker: Worker) => worker.evaluate(async () => (await chrome.storage.local.get("quick-note"))["quick-note"]);
const drafted = (worker: Worker) => worker.evaluate(async () => (await chrome.storage.local.get("quick-note-draft"))["quick-note-draft"] ?? null);
// Headless Chromium cannot open the native menu, so the test fires the worker's click event directly.
const clickMenu = (worker: Worker, selectionText: string) => worker.evaluate((text) => {
  (chrome.contextMenus.onClicked as unknown as { dispatch(info: unknown, tab: unknown): void })
    .dispatch({ menuItemId: "notes.append-selection", selectionText: text, editable: false, pageUrl: "https://example.test/" }, { id: 1 });
}, selectionText);

describe.each<Variant>(["popup", "sidepanel", "tab"])("%s", (variant) => {
  let extension: LoadedExtension | undefined;
  afterEach(async () => { await extension?.close(); });

  async function open() {
    extension = await launchExtension({ variant });
    const screen = await extension.open(screenPath(extension));
    const editor = screen.locator("textarea");
    await expect.poll(() => editor.isEnabled()).toBe(true);
    return { extension, screen, editor };
  }

  it("保存したメモが chrome.storage に残り、開き直しても表示される", async () => {
    const { extension, screen, editor } = await open();
    await editor.fill("実機のメモ");
    await editor.press("Control+Enter");
    await expect.poll(() => stored(extension.worker)).toBe("実機のメモ");
    await screen.reload();
    await expect.poll(() => screen.locator("textarea").inputValue()).toBe("実機のメモ");
  });

  it("開くとメモ欄にカーソルがあり、保存の直後に打った文字も失わない", async () => {
    const { extension, screen, editor } = await open();
    await expect.poll(() => screen.evaluate(() => document.activeElement?.tagName)).toBe("TEXTAREA");
    await screen.keyboard.type("保存する文");
    await screen.keyboard.press("Control+Enter");
    await screen.keyboard.type("続き");
    await expect.poll(() => stored(extension.worker)).toBe("保存する文");
    expect(await editor.inputValue()).toBe("保存する文続き");
    // Typed during the save, the result says the later part is not saved yet; typed after it, the note is just dirty.
    await expect.poll(() => screen.getByText(/未保存の変更があります|その後に入力した分はまだ保存していません/).count()).toBeGreaterThan(0);
  });

  it("保存していない下書きは、開き直しても戻る", async () => {
    const { extension, screen, editor } = await open();
    await editor.fill("書きかけの下書き");
    await expect.poll(() => drafted(extension.worker)).toEqual({ text: "書きかけの下書き", base: "" });
    await screen.reload();
    const restored = screen.locator("textarea");
    await expect.poll(() => restored.inputValue()).toBe("書きかけの下書き");
    await screen.getByText("保存していない下書きを戻しました。", { exact: true }).waitFor();
    expect(await stored(extension.worker)).toBeUndefined();

    // The saved note changed while the screen was closed: the draft comes back with a warning.
    await screen.close();
    await extension.worker.evaluate(() => chrome.storage.local.set({ "quick-note": "別の画面で保存" }));
    const again = await extension.open(screenPath(extension));
    await expect.poll(() => again.locator("textarea").inputValue()).toBe("書きかけの下書き");
    await again.getByText("保存済みのメモはその後に変わっているので", { exact: false }).waitFor();

    // The warning stays on later opens until the draft is saved or reverted.
    await again.reload();
    await again.getByText("保存済みのメモはその後に変わっているので", { exact: false }).waitFor();

    // Reverting shows the saved note, and Ctrl/⌘+Z brings the draft back.
    await again.getByRole("button", { name: "保存済みに戻す" }).click();
    await expect.poll(() => again.locator("textarea").inputValue()).toBe("別の画面で保存");
    await expect.poll(() => drafted(extension.worker)).toBeNull();
    await again.keyboard.press("Control+z");
    await expect.poll(() => again.locator("textarea").inputValue()).toBe("書きかけの下書き");
    // Undone, the draft keeps the note it was written over, so the warning comes back and stays after a reload.
    await expect.poll(() => drafted(extension.worker)).toEqual({ text: "書きかけの下書き", base: "" });
    await again.getByText("保存済みのメモはその後に変わっているので", { exact: false }).waitFor();
    await again.reload();
    await again.getByText("保存済みのメモはその後に変わっているので", { exact: false }).waitFor();

    // Once saved, the draft is gone.
    await again.locator("textarea").press("Control+Enter");
    await expect.poll(() => stored(extension.worker)).toBe("書きかけの下書き");
    await expect.poll(() => drafted(extension.worker)).toBeNull();
  });

  it("取り消しとやり直しや入力を挟んでも、戻した下書きは書かれた元のメモを保つ", async () => {
    extension = await launchExtension({ variant });
    const loaded = extension;
    await loaded.worker.evaluate(() => chrome.storage.local.set({ "quick-note": "新しいメモ", "quick-note-draft": { text: "下書き", base: "古いメモ" } }));
    const screen = await loaded.open(screenPath(loaded));
    const editor = screen.locator("textarea");
    await expect.poll(() => editor.inputValue()).toBe("下書き");
    const revert = async () => {
      await screen.getByRole("button", { name: "保存済みに戻す" }).click();
      await expect.poll(() => editor.inputValue()).toBe("新しいメモ");
    };
    const restored = async () => {
      await expect.poll(() => editor.inputValue()).toBe("下書き");
      await expect.poll(() => drafted(loaded.worker)).toEqual({ text: "下書き", base: "古いメモ" });
      await screen.getByText("保存済みのメモはその後に変わっているので", { exact: false }).waitFor();
    };
    // Undo, redo, then undo again.
    await revert();
    await screen.keyboard.press("Control+z");
    await screen.keyboard.press("Control+Shift+z");
    await expect.poll(() => editor.inputValue()).toBe("新しいメモ");
    await screen.keyboard.press("Control+z");
    await restored();
    // Typing after the revert, then undoing both.
    await revert();
    await screen.keyboard.type("Q");
    await screen.keyboard.press("Control+z");
    await screen.keyboard.press("Control+z");
    await restored();
  });

  it("ほかの画面が保存済みのメモを受け取っても、編集中の画面の下書きは消えない", async () => {
    extension = await launchExtension({ variant });
    const loaded = extension;
    const first = await loaded.open(screenPath(loaded));
    await expect.poll(() => first.locator("textarea").isEnabled()).toBe(true);
    const second = await loaded.open(screenPath(loaded));
    await expect.poll(() => second.locator("textarea").isEnabled()).toBe(true);
    await first.locator("textarea").fill("一つ目の画面の下書き");
    await expect.poll(() => drafted(loaded.worker)).toEqual({ text: "一つ目の画面の下書き", base: "" });
    // The second screen has no unsaved changes, so it takes the note saved elsewhere; the first keeps its draft.
    await loaded.worker.evaluate(() => chrome.storage.local.set({ "quick-note": "別の場所で保存" }));
    await expect.poll(() => second.locator("textarea").inputValue()).toBe("別の場所で保存");
    await first.waitForTimeout(300);
    expect(await drafted(loaded.worker)).toEqual({ text: "一つ目の画面の下書き", base: "" });
  });

  it("保存済みのメモに書き足した下書きは、変わっていなければ注意なしで戻る", async () => {
    extension = await launchExtension({ variant });
    const loaded = extension;
    await loaded.worker.evaluate(() => chrome.storage.local.set({ "quick-note": "保存済みのメモ" }));
    const screen = await loaded.open(screenPath(loaded));
    const editor = screen.locator("textarea");
    await expect.poll(() => editor.inputValue()).toBe("保存済みのメモ");
    await editor.press("End");
    await editor.pressSequentially("に追記");
    await expect.poll(() => drafted(loaded.worker)).toEqual({ text: "保存済みのメモに追記", base: "保存済みのメモ" });
    await screen.reload();
    await expect.poll(() => screen.locator("textarea").inputValue()).toBe("保存済みのメモに追記");
    await screen.getByText("保存していない下書きを戻しました。", { exact: true }).waitFor();

    // A note saved elsewhere that matches the draft leaves nothing to keep.
    await loaded.worker.evaluate(() => chrome.storage.local.set({ "quick-note": "保存済みのメモに追記" }));
    await expect.poll(() => drafted(loaded.worker)).toBeNull();
  });

  it("書き始めた時のメモまで消しても下書きは残り、その後の入力にも上書きの注意が戻る", async () => {
    extension = await launchExtension({ variant });
    const loaded = extension;
    await loaded.worker.evaluate(() => chrome.storage.local.set({ "quick-note": "A" }));
    const screen = await loaded.open(screenPath(loaded));
    const editor = screen.locator("textarea");
    await expect.poll(() => editor.inputValue()).toBe("A");
    await editor.press("End");
    await editor.pressSequentially("B");
    await expect.poll(() => drafted(loaded.worker)).toEqual({ text: "AB", base: "A" });
    // The saved note changes elsewhere; the text taken back to "A" still differs from it, so it stays a draft.
    await loaded.worker.evaluate(() => chrome.storage.local.set({ "quick-note": "C" }));
    await screen.getByText("別の画面でメモが更新されました。", { exact: false }).waitFor();
    await editor.press("Backspace");
    await expect.poll(() => drafted(loaded.worker)).toEqual({ text: "A", base: "C" });
    // Typing on, the draft is again over "A", so reopening warns that saving overwrites "C".
    await editor.pressSequentially("X");
    await expect.poll(() => drafted(loaded.worker)).toEqual({ text: "AX", base: "A" });
    await screen.reload();
    await expect.poll(() => screen.locator("textarea").inputValue()).toBe("AX");
    await screen.getByText("保存済みのメモはその後に変わっているので", { exact: false }).waitFor();
  });

  it("ほかの画面での保存は、あとから入力した画面の下書きを消さない", async () => {
    extension = await launchExtension({ variant });
    const loaded = extension;
    const first = await loaded.open(screenPath(loaded));
    await expect.poll(() => first.locator("textarea").isEnabled()).toBe(true);
    const second = await loaded.open(screenPath(loaded));
    await expect.poll(() => second.locator("textarea").isEnabled()).toBe(true);
    // Saving an unchanged note from the second screen leaves the first screen's draft.
    await first.locator("textarea").fill("一つ目の下書き");
    await expect.poll(() => drafted(loaded.worker)).toEqual({ text: "一つ目の下書き", base: "" });
    await second.locator("textarea").press("Control+Enter");
    await expect.poll(() => stored(loaded.worker)).toBe("");
    await first.waitForTimeout(300);
    expect(await drafted(loaded.worker)).toEqual({ text: "一つ目の下書き", base: "" });
    // The second screen types last; saving the first screen's text keeps the second screen's draft.
    await second.locator("textarea").fill("二つ目の下書き");
    await expect.poll(() => drafted(loaded.worker)).toEqual({ text: "二つ目の下書き", base: "" });
    await first.locator("textarea").press("Control+Enter");
    await expect.poll(() => stored(loaded.worker)).toBe("一つ目の下書き");
    await first.waitForTimeout(300);
    expect(await drafted(loaded.worker)).toEqual({ text: "二つ目の下書き", base: "" });
  });

  it("文字数の上限に達すると、それ以上入らない理由を表示する", async () => {
    const { screen, editor } = await open();
    await editor.fill("あ".repeat(2000));
    await editor.press("End");
    await editor.pressSequentially("い");
    expect((await editor.inputValue()).length).toBe(2000);
    await screen.getByText("メモは 2,000 文字までです。それを超える分は入力されません。").waitFor();
  });

  it("未保存の下書きがある間は、メモ全体を置き換える取り込みを止めて理由を示す", async () => {
    const { screen, editor } = await open();
    await editor.fill("下書き");
    await screen.locator("summary", { hasText: "REST" }).click();
    const importButton = screen.getByRole("button", { name: "サンプルを取得して保存" });
    await expect.poll(() => importButton.isDisabled()).toBe(true);
    // The popup names its shorter Revert label.
    await screen.getByText(/先に保存するか(「保存済みに戻す」で|、「戻す」で保存済みの内容に)戻してください。/).waitFor();
  });

  it("右クリックメニューで追加した文章に、開いている画面が追従する", async () => {
    const { extension, editor } = await open();
    await clickMenu(extension.worker, "一つ目");
    await clickMenu(extension.worker, "二つ目");
    await expect.poll(() => stored(extension.worker)).toBe("一つ目\n\n二つ目");
    await expect.poll(() => editor.inputValue()).toBe("一つ目\n\n二つ目");
  });

  it("同時に起きた右クリックの追加も、どちらも失わない", async () => {
    const { extension } = await open();
    // Both clicks are fired in the same turn, so their read-modify-writes would overlap without the key lock.
    await extension.worker.evaluate(() => {
      const clicked = chrome.contextMenus.onClicked as unknown as { dispatch(info: unknown, tab: unknown): void };
      for (const text of ["one", "two"]) clicked.dispatch({ menuItemId: "notes.append-selection", selectionText: text, editable: false }, { id: 1 });
    });
    await expect.poll(() => stored(extension.worker)).toMatch(/^(one\n\ntwo|two\n\none)$/);
  });

  it("編集中の下書きは worker の追加で上書きしない", async () => {
    const { extension, editor } = await open();
    await editor.fill("下書き");
    await clickMenu(extension.worker, "追加");
    await expect.poll(() => stored(extension.worker)).toBe("追加");
    expect(await editor.inputValue()).toBe("下書き");
  });

  it("一時的なサーバーエラーは worker が再試行して取り込みを完了する", async () => {
    const { extension, editor, screen } = await open();
    let calls = 0;
    await extension.context.route("https://api.sampleapis.com/**", (route) => ++calls === 1
      ? route.fulfill({ status: 503 })
      : route.fulfill({ json: { id: 1, title: "Second Try", description: "Hot.", ingredients: ["Coffee"], image: "https://example.test/x.jpg" } }));
    await screen.locator("summary", { hasText: "REST" }).click();
    await screen.getByRole("button", { name: "サンプルを取得して保存" }).click();
    await expect.poll(() => editor.inputValue(), { timeout: 10_000 }).toMatch(/^Second Try/);
    expect(calls).toBe(2);
  });

  it("取り込みの失敗は種類に応じた文言を表示し、メモを変更しない", async () => {
    const { extension, editor, screen } = await open();
    await editor.fill("残すメモ");
    await editor.press("Control+Enter");
    await expect.poll(() => stored(extension.worker)).toBe("残すメモ");
    await screen.locator("summary", { hasText: "REST" }).click();
    const importButton = screen.getByRole("button", { name: "サンプルを取得して保存" });
    const cases: Array<[(route: import("playwright").Route) => Promise<void>, string]> = [
      [(route) => route.abort("internetdisconnected"), "通信できませんでした。"],
      [(route) => route.fulfill({ status: 503 }), "サービスが一時的に利用できません。"],
      [(route) => route.fulfill({ status: 200, contentType: "application/json", body: "{" }), "取得したデータを読み取れませんでした。"],
    ];
    for (const [answer, text] of cases) {
      await extension.context.unrouteAll();
      await extension.context.route("https://api.sampleapis.com/**", answer);
      await importButton.click();
      await screen.getByText(text).waitFor({ timeout: 15_000 });
      expect(await stored(extension.worker)).toBe("残すメモ");
    }
  });

  it("取り込みは worker が行い、画面を閉じても保存まで完了する", async () => {
    const { extension, screen } = await open();
    // The public API is replaced with a fixed response; the worker's own fetch is intercepted too.
    await extension.context.route("https://api.sampleapis.com/**", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.fulfill({ json: { id: 1, title: "Fixed Coffee", description: "Hot.", ingredients: ["Coffee"], image: "https://example.test/x.jpg" } });
    });
    await screen.locator("summary", { hasText: "REST" }).click();
    await screen.getByRole("button", { name: "サンプルを取得して保存" }).click();
    await screen.close();
    await expect.poll(() => stored(extension.worker), { timeout: 10_000 }).toMatch(/^Fixed Coffee/);
  });

  it("取り込み中に入力した分は、取り込んだ内容を上書きすると開き直しても知らせる", async () => {
    extension = await launchExtension({ variant });
    const loaded = extension;
    await loaded.worker.evaluate(() => chrome.storage.local.set({ "quick-note": "元のメモ" }));
    await loaded.context.route("https://api.sampleapis.com/**", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.fulfill({ json: { id: 1, title: "Fixed Coffee", description: "Hot.", ingredients: ["Coffee"], image: "https://example.test/x.jpg" } });
    });
    const screen = await loaded.open(screenPath(loaded));
    const editor = screen.locator("textarea");
    await expect.poll(() => editor.inputValue()).toBe("元のメモ");
    await screen.locator("summary", { hasText: "REST" }).click();
    await screen.getByRole("button", { name: "サンプルを取得して保存" }).click();
    await editor.press("End");
    await editor.pressSequentially("に追記");
    await expect.poll(() => stored(loaded.worker), { timeout: 10_000 }).toMatch(/^Fixed Coffee/);
    // The typed text was written over the note before the import, so it keeps that note as its base.
    await expect.poll(() => drafted(loaded.worker)).toEqual({ text: "元のメモに追記", base: "元のメモ" });
    await screen.reload();
    await expect.poll(() => screen.locator("textarea").inputValue()).toBe("元のメモに追記");
    await screen.getByText("保存済みのメモはその後に変わっているので", { exact: false }).waitFor();

    // Taken back to the note before the import, the text is still unsaved and stays a draft.
    const again = screen.locator("textarea");
    await again.press("End");
    for (let i = 0; i < 3; i++) await again.press("Backspace");
    await expect.poll(async () => ((await drafted(loaded.worker)) as { text: string } | null)?.text).toBe("元のメモ");
    await screen.reload();
    await expect.poll(() => screen.locator("textarea").inputValue()).toBe("元のメモ");
  });
});

// The shortcut reads the selection of the tab it was pressed on and shows a notice there. A real key
// press grants activeTab; the dispatched test event does not, so the extension copy gets host access.
describe("ショートカットとページ上の通知", () => {
  let extension: LoadedExtension | undefined;
  let copy: ReturnType<typeof withHostPermissions> | undefined;
  afterEach(async () => { await extension?.close(); copy?.dispose(); extension = undefined; copy = undefined; });

  it.each<Variant>(["popup", "sidepanel", "tab"])("%s: 選択した文章を追加してページに通知し、選択がなければ失敗を通知してそのタブにバッジを付ける", async (variant) => {
    const site = await serveSite({ "/a.html": '<!doctype html><title>記事</title><p id="text">ショートカットの文章</p>' });
    copy = withHostPermissions(variant, ["http://localhost/*"]);
    extension = await launchExtension({ variant, path: copy.path });
    const screen = await extension.open(screenPath(extension));
    const tab = await openTab(screen, site.url("/a.html"));
    const press = () => extension!.worker.evaluate(async (url) => {
      const [target] = await chrome.tabs.query({ url });
      (chrome.commands.onCommand as unknown as { dispatch(name: string, tab: unknown): void }).dispatch("append-selection", target);
    }, site.url("/a.html"));
    const toastId = `page-toast-${extension.id}`;
    const toastHost = () => tab.evaluate((id) => !!document.getElementById(id), toastId);
    const badges = () => extension!.worker.evaluate(async (url) => {
      const [target] = await chrome.tabs.query({ url });
      return [await chrome.action.getBadgeText({ tabId: target!.id! }), await chrome.action.getBadgeText({})];
    }, site.url("/a.html"));

    await tab.evaluate(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector("#text")!); getSelection()!.addRange(range); });
    await press();
    await expect.poll(() => stored(extension!.worker)).toBe("ショートカットの文章");
    await expect.poll(toastHost).toBe(true);
    expect(await badges()).toEqual(["", ""]);

    await tab.evaluate(() => getSelection()!.removeAllRanges());
    await tab.evaluate((id) => document.getElementById(id)?.remove(), toastId);
    await press();
    // The failure marks only that tab; the shared badge is left for other features.
    await expect.poll(badges).toEqual(["!", ""]);
    await expect.poll(toastHost).toBe(true);
    expect(await stored(extension.worker)).toBe("ショートカットの文章");
    await site.close();
  });

  // The notice after an append is a content script; its Undo button sends a message to the worker.
  it.each<Variant>(["popup", "sidepanel", "tab"])("%s: ページの通知の「元に戻す」で、worker が追加前のメモに戻す", async (variant) => {
    const site = await serveSite({ "/a.html": '<!doctype html><title>記事</title><p id="text">取り消す文章</p>' });
    copy = withHostPermissions(variant, ["http://localhost/*"]);
    extension = await launchExtension({ variant, path: copy.path });
    await extension.worker.evaluate(() => chrome.storage.local.set({ "quick-note": "元のメモ" }));
    const screen = await extension.open(screenPath(extension));
    const tab = await openTab(screen, site.url("/a.html"));
    await tab.evaluate(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector("#text")!); getSelection()!.addRange(range); });
    await extension.worker.evaluate(async (url) => {
      const [target] = await chrome.tabs.query({ url });
      (chrome.commands.onCommand as unknown as { dispatch(name: string, tab: unknown): void }).dispatch("append-selection", target);
    }, site.url("/a.html"));
    await expect.poll(() => stored(extension!.worker)).toBe("元のメモ\n\n取り消す文章");
    await expect.poll(() => tab.evaluate((id) => !!document.getElementById(id), `page-toast-${extension!.id}`)).toBe(true);

    // The notice sits in a closed shadow root, so the test reaches its button with the keyboard, as a user can.
    await tab.bringToFront();
    await tab.keyboard.press("Tab");
    await tab.keyboard.press("Enter");
    await expect.poll(() => stored(extension!.worker)).toBe("元のメモ");
    await site.close();
  });
});
