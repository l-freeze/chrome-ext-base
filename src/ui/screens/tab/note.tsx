// Sample sections: the note editor, the REST import, and following notes saved elsewhere.
// The editor takes the wide column and the REST import sits with the side sections, but both act on the
// same note, so they are created together and share its state (busy, status, text).
import { createSignal, onSettled, Show } from "solid-js";
import type { NoteActions, NoteChanges, NoteReminderDismissal } from "../../../features/notes/ports";
import { MAX_NOTE_LENGTH } from "../../../features/notes/note";
import type { ImportFailure, Note } from "../../../features/notes/note";
import { NoteImportError } from "../../../features/notes/note";
import { connectLive } from "../../live";
import { useI18n } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { message, Status } from "./status";

const importFailures: Record<ImportFailure, MessageKey> = {
  network: "importFailedNetwork", timeout: "importFailedTimeout", server: "importFailedServer", response: "importFailedResponse",
};

export function createNoteSections(props: { notes: NoteActions; noteChanges: NoteChanges; reminder: NoteReminderDismissal }) {
  let disposed = false;
  let noteReady = false;
  const [text, setText] = createSignal("");
  const [savedText, setSavedText] = createSignal("");
  const [busy, setBusy] = createSignal(true);
  const [status, setStatus] = createSignal(message("tabNoteLoading"));
  // Which control the current status answers. An import's result is shown and announced beside the import button.
  const [origin, setOrigin] = createSignal<"note" | "import">("note");
  const show = (value: ReturnType<typeof message>) => { setOrigin("note"); setStatus(value); };

  async function perform(operation: () => Promise<Note>, failure: (error: unknown) => MessageKey = () => "tabNoteSaveFailed", from: "note" | "import" = "note") {
    if (busy()) return;
    setBusy(true); setOrigin(from); setStatus(message("statusSaving"));
    try {
      const value = await operation();
      if (disposed) return;
      setText(value.text); setSavedText(value.text); setStatus(message("tabNoteSaved"));
    } catch (error) { if (!disposed) setStatus(message(failure(error), true)); }
    finally { if (!disposed) setBusy(false); }
  }

  function NoteSection() {
    const { t, language } = useI18n();
    const formatter = new Intl.NumberFormat(language);
    let form!: HTMLFormElement;
    const count = () => t("noteCount", formatter.format(text().length), formatter.format(MAX_NOTE_LENGTH));

    onSettled(() => {
      // Opening the note counts as looking at it again.
      void props.reminder.dismissReminder(undefined).catch(() => {});
      // Notes saved elsewhere (another screen, the context menu) replace the view, never an unsaved draft.
      const stop = connectLive(() => props.notes.loadNote(undefined), (value, error) => props.noteChanges.subscribe(value, error), (value, changed) => {
        if (!noteReady) {
          noteReady = true;
          setText(value.text); setSavedText(value.text); setBusy(false); show(message("tabNoteReady"));
          return;
        }
        if (!changed || busy() || value.text === savedText()) return;
        if (text() !== savedText()) {
          setSavedText(value.text);
          show(message("noteRemoteDraftKept"));
          return;
        }
        setText(value.text); setSavedText(value.text); show(message("noteRemoteApplied"));
      }, () => {
        show(message(noteReady ? "noteStoredReadFailed" : "tabNoteLoadFailed", true));
      });
      return () => { disposed = true; stop(); };
    });

    return (
      <section class="card tab-card tab-note-card" aria-labelledby="tab-note-title">
        <form ref={form} class="card-body" aria-busy={busy() ? "true" : "false"} onSubmit={(event) => {
          event.preventDefault();
          void perform(() => props.notes.saveNote({ text: text() }));
        }}>
          <div class="tab-section-heading"><h2 id="tab-note-title"><label for="tab-note">{t("noteLabel")}</label></h2><span id="tab-count" class="badge badge-soft badge-primary badge-sm" aria-live="off">{count()}</span></div>
          <textarea id="tab-note" class="textarea tab-editor" maxlength={MAX_NOTE_LENGTH}
            placeholder={t("tabNotePlaceholder")}
            aria-describedby="tab-note-help tab-count" disabled={busy()} value={text()}
            onInput={(event) => {
              // A setter's value reads back only after the next flush, so compare the typed text itself.
              const value = event.currentTarget.value;
              setText(value);
              show(message(value === savedText() ? "tabNoteClean" : "unsavedChanges"));
            }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing) { event.preventDefault(); if (!busy()) form.requestSubmit(); }
            }} />
          {/* The result of saving sits beside the Save button, where the pointer and the eye already are. */}
          <div class="tab-note-actions">
            <p id="tab-note-help" class="tab-description">{t("tabKeyboardHint")}</p>
            {/* The status and the button wrap together, so the result never ends up away from the button. */}
            <div class="tab-note-submit">
              {/* An import's result is announced beside the import button. Here the note only says it was replaced. */}
              <Show when={origin() === "note"} fallback={
                <Show when={status().key === "tabNoteSaved"} fallback={<p class="tab-description" />}><Status value={message("tabNoteReplaced")} quiet /></Show>
              }><Status value={status()} /></Show>
              <button type="submit" class="btn btn-primary" disabled={busy()}>{t("noteSave")}</button>
            </div>
          </div>
        </form>
      </section>
    );
  }

  function RestSection() {
    const { t } = useI18n();
    return (
      <details class="card tab-rest">
        <summary>{t("tabRestSummary")}</summary>
        <div class="card-body">
          <p class="tab-description">{t("tabRestHelp")}</p>
          {/* The import replaces the whole note, so it waits until an unsaved draft is saved or undone. */}
          <Show when={text() !== savedText()}><p id="tab-rest-draft" class="tab-description">{t("tabRestDraftFirst")}</p></Show>
          <button type="button" class="btn btn-soft" disabled={busy() || text() !== savedText()} aria-describedby={text() !== savedText() ? "tab-rest-draft" : undefined} onClick={() => void perform(() => props.notes.importNote({ id: 1 }),
            (error) => error instanceof NoteImportError ? importFailures[error.reason] : "tabNoteSaveFailed", "import")}>{t("importButton")}</button>
          {/* The import replaces the note, so its result also appears here, next to the button that started it. */}
          <Show when={origin() === "import"}><Status value={status()} /></Show>
        </div>
      </details>
    );
  }

  return { NoteSection, RestSection };
}
