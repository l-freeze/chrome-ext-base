// Sample section: capture the tab the screen was opened from (where the toolbar button was clicked),
// with its own selection preference.
import { createSignal, onSettled, Show } from "solid-js";
import type { PageActions } from "../../../features/page/ports";
import type { PageInfo } from "../../../features/page/page";
import { PageCaptureError } from "../../../features/page/page";
import { useI18n } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { message, Status } from "./status";

// Without the source tab's grant (it navigated, closed, or was never a web page) the page reads as unsupported.
const failures: Record<PageCaptureError["reason"], MessageKey> = { "unsupported-page": "tabCaptureUnavailable", blocked: "captureBlocked" };

export function PageSection(props: { page: PageActions; pageSource: boolean; preview: boolean }) {
  const { t, language } = useI18n();
  const formatter = new Intl.NumberFormat(language);
  let disposed = false;
  const [includeSelection, setIncludeSelection] = createSignal<boolean>();
  const [capturing, setCapturing] = createSignal(false);
  const [captured, setCaptured] = createSignal<PageInfo>();
  const [status, setStatus] = createSignal(message(props.preview ? "previewSampleIntro" : props.pageSource ? "tabPageReady" : "tabPageNone"));

  onSettled(() => {
    void props.page.loadPreferences(undefined).then((value) => {
      if (!disposed) setIncludeSelection(value.includeSelection);
    }, () => { if (!disposed) setStatus(message("capturePreferencesFailed", true)); });
    return () => { disposed = true; };
  });

  function toggle(value: boolean) {
    const previous = includeSelection();
    setIncludeSelection(value);
    // Turning the preference off also discards a selection that was already captured.
    const current = captured();
    if (!value && current) setCaptured({ ...current, selection: "", selectionTruncated: false });
    void props.page.savePreferences({ includeSelection: value }).catch(() => {
      if (disposed) return;
      setIncludeSelection(previous);
      setStatus(message("capturePreferencesFailed", true));
    });
  }

  const captureDisabled = () => !props.pageSource || includeSelection() === undefined || capturing();
  function capture() {
    if (captureDisabled()) return;
    setCapturing(true);
    setStatus(message("captureCapturing"));
    void props.page.capture(undefined).then((info) => {
      if (disposed) return;
      setCaptured(info);
      setStatus(message(props.preview ? "tabCapturedPreview" : "tabCaptured"));
    }, (error: unknown) => {
      if (disposed) return;
      setCaptured(undefined);
      setStatus(message(error instanceof PageCaptureError ? failures[error.reason] : "tabCaptureFailed", true));
    }).finally(() => { if (!disposed) setCapturing(false); });
  }

  return (
    <section class="card tab-card" aria-labelledby="tab-page-title">
      <div class="card-body">
        <div class="tab-section-heading">
          <h2 id="tab-page-title">{t("tabPageHeading")}</h2>
          <Show when={props.preview}><span class="badge badge-soft badge-sm">{t("previewBadge")}</span></Show>
        </div>
        <p class="tab-description">{t("tabPageIntro")}</p>
        <label class="tab-option">
          <input type="checkbox" class="toggle toggle-primary toggle-sm" checked={includeSelection() ?? false}
            disabled={includeSelection() === undefined} onChange={(event) => toggle(event.currentTarget.checked)} />
          {t("captureIncludeSelection")}
        </label>
        <button id="capture-page" type="button" class="btn btn-soft btn-primary" aria-describedby="tab-page-status"
          disabled={captureDisabled()} aria-busy={capturing() ? "true" : "false"} onClick={capture}>{t("captureButton")}</button>
        <Status id="tab-page-status" value={status()} />
        <Show when={captured()}>{(info) => (
          <div class="tab-result">
            <h3>{info().title || t("captureUntitled")}</h3>
            <p class="tab-result-url">{info().url}</p>
            <blockquote>{includeSelection() ? info().selection || t("captureNoSelection") : t("captureSelectionOff")}</blockquote>
            <Show when={includeSelection() && info().selectionTruncated}>
              <p class="tab-description">{t("tabSelectionTruncated", formatter.format(info().selection.length))}</p>
            </Show>
          </div>
        )}</Show>
      </div>
    </section>
  );
}
