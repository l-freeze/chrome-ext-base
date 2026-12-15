import { children, createSignal, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { SettingsActions, SettingsChanges } from "../../../features/settings/ports";
import { applyTheme, connectSettings } from "../../settings";
import { useI18n } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { EmptyState } from "../../components/empty-state";

// The base frame. Feature sections are placed by the entrypoint: the work the screen is opened for goes
// in `main` (the wide column), and the sections that support it are children (the side column).
export interface TabApplication {
  settings: SettingsActions;
  settingsChanges: SettingsChanges;
  preview: boolean;
}

export function Tab(props: { app: TabApplication; main?: JSX.Element; children?: JSX.Element }) {
  const { t } = useI18n();
  const main = children(() => props.main);
  const side = children(() => props.children);
  const [status, setStatus] = createSignal<{ key: MessageKey; error: boolean }>({ key: "settingsLoading", error: false });

  onSettled(() => connectSettings(props.app.settings, props.app.settingsChanges, (value, changed) => {
    applyTheme(value);
    setStatus({ key: changed ? "tabSettingsChanged" : "settingsAutoApply", error: false });
  }, () => setStatus({ key: "tabSettingsUnreadable", error: true })));

  return (
    <div class="tab-shell">
      <header class="tab-header">
        <div class="tab-brand"><span class="tab-mark" aria-hidden="true">{t("appName").charAt(0)}</span><div><h1>{t("appName")}<span> .</span></h1><p>{t("tabTagline")}</p></div></div>
        <a href="./tab-options.html" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">{t("openSettings")}</a>
      </header>
      <Show when={main.toArray().length > 0 || side.toArray().length > 0} fallback={<EmptyState class="tab-card tab-empty" />}>
        <div class={["tab-layout", { "tab-layout-single": main.toArray().length === 0 || side.toArray().length === 0 }]}>
          <Show when={main.toArray().length > 0}><main class="tab-main">{main()}</main></Show>
          <Show when={side.toArray().length > 0}><aside class="tab-side" aria-label={t("tabSideLabel")}>{side()}</aside></Show>
        </div>
      </Show>
      <footer class="tab-footer">
        <p role="status" aria-live="polite" data-error={String(status().error)}>{t(status().key)}</p>
        <p>{t("tabStorageNote")}</p>
      </footer>
    </div>
  );
}
