import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const variant = import.meta.env.MODE === "sidepanel" || import.meta.env.MODE === "tab" ? import.meta.env.MODE : "popup";
// EXTENSION_DIR points at another build of the selected variant, such as a release build.
const output = process.env.EXTENSION_DIR
  ? resolve(process.env.EXTENSION_DIR) + "/"
  : fileURLToPath(new URL(`../../dist/${variant}/`, import.meta.url));

// Inspect the built artifact. Names, permissions, and sample features are not fixed here.
function localFile(path: string, base = output): string {
  const absolute = resolve(base, decodeURIComponent(path.split(/[?#]/)[0]!));
  const within = relative(output, absolute);
  expect(within === ".." || within.startsWith("../") || within.startsWith("..\\"), path).toBe(false);
  expect(statSync(absolute).isFile(), path).toBe(true);
  expect(statSync(absolute).size, path).toBeGreaterThan(0);
  return absolute;
}

function htmlPage(path: string) {
  const file = localFile(path);
  const html = readFileSync(file, "utf8");
  expect(html, path).toMatch(/<html[\s>]/i);
  // Vite's emitted script and stylesheet references must resolve inside dist.
  for (const tag of html.matchAll(/<(script|link)\b[^>]*>/gi)) {
    if (tag[1]!.toLowerCase() === "link" && !/\brel=["'](?:stylesheet|modulepreload)["']/i.test(tag[0])) continue;
    const reference = /\b(?:src|href)=["']([^"']+)["']/i.exec(tag[0])?.[1];
    if (reference) {
      expect(reference, path).not.toMatch(/^(?:[a-z][a-z\d+.-]*:|\/)/i);
      localFile(reference, dirname(file));
    }
  }
}

it("Manifest V3 と、登録された画面・スクリプト・アイコンが配布物に揃っている", () => {
  const manifest = JSON.parse(readFileSync(localFile("manifest.json"), "utf8")) as chrome.runtime.ManifestV3;
  expect(manifest.manifest_version).toBe(3);
  expect(manifest.name.trim()).not.toBe("");
  expect(manifest.version).toMatch(/^\d+(?:\.\d+){0,3}$/);
  const pages = [manifest.action?.default_popup, manifest.options_page, manifest.options_ui?.page,
    manifest.devtools_page, manifest.side_panel?.default_path, ...Object.values(manifest.chrome_url_overrides ?? {})];
  for (const page of pages) if (page) htmlPage(page);
  if (manifest.background?.service_worker) localFile(manifest.background.service_worker);
  for (const script of manifest.content_scripts ?? []) {
    for (const path of [...script.js ?? [], ...script.css ?? []]) localFile(path);
  }
  for (const path of Object.values(manifest.icons ?? {})) localFile(path);
  const actionIcon = manifest.action?.default_icon;
  for (const path of typeof actionIcon === "string" ? [actionIcon] : Object.values(actionIcon ?? {})) localFile(path);
});

// The build itself (the worker-boundary plugin in vite.config.ts) rejects UI code reachable from the
// worker. This only checks that the emitted worker and its static imports exist.
it("service worker が静的に読み込むファイルが配布物に揃っている", () => {
  const manifest = JSON.parse(readFileSync(localFile("manifest.json"), "utf8")) as chrome.runtime.ManifestV3;
  const entry = manifest.background?.service_worker;
  if (!entry) return;
  const seen = new Set<string>();
  const pending = [localFile(entry)];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(file, "utf8");
    for (const match of code.matchAll(/\b(?:from|import)\s*["']([^"']+)["']/g)) pending.push(localFile(match[1]!, dirname(file)));
  }
  expect(seen.size).toBeGreaterThan(0);
});

// Pages the extension opens itself (e.g. with tabs.create) are not in the manifest; check every page.
it("配布物の全ての HTML ページが参照する JS/CSS が揃っている", () => {
  for (const name of readdirSync(output).filter((file) => file.endsWith(".html"))) htmlPage(name);
});

// executeScript({ files }) runs classic scripts, so a bundled content script must not use import or export.
it("注入用の content script は単独で動くファイルとして出力されている", () => {
  const dir = resolve(output, "content");
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".js"))) {
    const code = readFileSync(localFile(`content/${name}`), "utf8");
    expect(code, name).not.toMatch(/^\s*(?:import\s*[\w{*"']|export\s)/m);
    expect(code, name).not.toMatch(/\bimport\s*\(/);
  }
});

// Each palette's accent colors identify it. The output must carry the selected palette and no other.
it("package.json で選んだ配色だけが、色とアイコンとして出力されている", async () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const { palette = "purple" } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as { palette?: string };
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => entry.isDirectory() ? files(resolve(dir, entry.name)) : [resolve(dir, entry.name)]);
  const code = files(output).filter((file) => /\.(?:js|css)$/.test(file)).map((file) => readFileSync(file, "utf8")).join("\n").toLowerCase();
  const accents = async (name: string) => {
    const { colors } = await import(`../../src/palettes/${name}/colors.ts`) as typeof import("../../src/palettes/purple/colors");
    return [colors.notice.light.accent, colors.notice.dark.accent].map((color) => color.toLowerCase());
  };
  for (const color of await accents(palette)) expect(code, `${palette} ${color}`).toContain(color);
  for (const other of readdirSync(resolve(root, "src/palettes"), { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name !== palette)) {
    for (const color of await accents(other.name)) expect(code, `${other.name} ${color}`).not.toContain(color);
  }
  const icon = readFileSync(resolve(root, "src/palettes", palette, "icons/icon-128.png"));
  expect(readFileSync(localFile("icons/icon-128.png")).equals(icon)).toBe(true);
});

it("manifest のバージョンは package.json のバージョンと一致する", () => {
  const manifest = JSON.parse(readFileSync(localFile("manifest.json"), "utf8")) as chrome.runtime.ManifestV3;
  const pkg = JSON.parse(readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8")) as { version: string };
  expect(manifest.version).toBe(pkg.version);
});

it("選択した表示方式の起動先を登録する", () => {
  const manifest = JSON.parse(readFileSync(localFile("manifest.json"), "utf8")) as chrome.runtime.ManifestV3;
  if (variant === "sidepanel") {
    expect(manifest.side_panel?.default_path).toBeTruthy();
    expect(manifest.action?.default_popup).toBeUndefined();
    expect(manifest.permissions).toContain("sidePanel");
  } else if (variant === "tab") {
    // The worker opens the screen in a tab when the toolbar button is clicked, so neither is registered.
    expect(manifest.action).toBeTruthy();
    expect(manifest.action?.default_popup).toBeUndefined();
    expect(manifest.side_panel).toBeUndefined();
    expect(manifest.permissions).not.toContain("sidePanel");
  } else {
    expect(manifest.action?.default_popup).toBeTruthy();
    expect(manifest.side_panel).toBeUndefined();
    expect(manifest.permissions).not.toContain("sidePanel");
  }
});

type Catalog = Record<string, { message: string; placeholders?: Record<string, { content: string }> }>;
const catalog = (locale: string): Catalog => JSON.parse(readFileSync(localFile(`_locales/${locale}/messages.json`), "utf8")) as Catalog;
const shape = (messages: Catalog) => Object.fromEntries(Object.entries(messages)
  .map(([key, entry]) => [key.toLowerCase(), Object.keys(entry.placeholders ?? {}).map((name) => name.toLowerCase()).sort()])
  .sort(([a], [b]) => String(a).localeCompare(String(b))));

it("manifest が参照する文言が既定のロケールにあり、全ロケールのキーとプレースホルダーが揃っている", () => {
  const manifest = JSON.parse(readFileSync(localFile("manifest.json"), "utf8")) as chrome.runtime.ManifestV3;
  const references = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map((match) => match[1]!.toLowerCase());
  if (!manifest.default_locale) {
    expect(references, "__MSG_ requires default_locale").toEqual([]);
    expect(existsSync(resolve(output, "_locales")), "_locales requires default_locale").toBe(false);
    return;
  }
  const defaults = catalog(manifest.default_locale);
  const keys = new Set(Object.keys(defaults).map((key) => key.toLowerCase()));
  for (const reference of references) expect(keys.has(reference), reference).toBe(true);
  for (const locale of readdirSync(resolve(output, "_locales"))) {
    expect(shape(catalog(locale)), locale).toEqual(shape(defaults));
  }
});
