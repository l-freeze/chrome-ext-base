// Sample section: the note editor, the REST import, and following notes saved elsewhere.
import { createSignal, onSettled } from "solid-js";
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

export function NoteSection(props: { notes: NoteActions; noteChanges: NoteChanges; reminder: NoteReminderDismissal }) {
  const { t, language } = useI18n();
  const formatter = new Intl.NumberFormat(language);
  let form!: HTMLFormElement;
  let disposed = false;
  let noteReady = false;
  const [text, setText] = createSignal("");
  const [savedText, setSavedText] = createSignal("");
  const [busy, setBusy] = createSignal(true);
  const [status, setStatus] = createSignal(message("sidepanelNoteLoading"));
  const count = () => t("noteCount", formatter.format(text().length), formatter.format(MAX_NOTE_LENGTH));

  onSettled(() => {
    // Opening the note counts as looking at it again.
    void props.reminder.dismissReminder(undefined).catch(() => {});
    // Notes saved elsewhere (another screen, the context menu) replace the view, never an unsaved draft.
    const stop = connectLive(() => props.notes.loadNote(undefined), (value, error) => props.noteChanges.subscribe(value, error), (value, changed) => {
      if (!noteReady) {
        noteReady = true;
        setText(value.text); setSavedText(value.text); setBusy(false); setStatus(message("sidepanelNoteReady"));
        return;
      }
      if (!changed || busy() || value.text === savedText()) return;
      if (text() !== savedText()) {
        setSavedText(value.text);
        setStatus(message("noteRemoteDraftKept"));
        return;
      }
      setText(value.text); setSavedText(value.text); setStatus(message("noteRemoteApplied"));
    }, () => {
      setStatus(message(noteReady ? "noteStoredReadFailed" : "sidepanelNoteLoadFailed", true));
    });
    return () => { disposed = true; stop(); };
  });

  async function perform(operation: () => Promise<Note>, failure: (error: unknown) => MessageKey = () => "sidepanelNoteSaveFailed") {
    if (busy()) return;
    setBusy(true); setStatus(message("statusSaving"));
    try {
      const value = await operation();
      if (disposed) return;
      setText(value.text); setSavedText(value.text); setStatus(message("sidepanelNoteSaved"));
    } catch (error) { if (!disposed) setStatus(message(failure(error), true)); }
    finally { if (!disposed) setBusy(false); }
  }

  return (
    <>
      <section class="card panel-card panel-note-card" aria-labelledby="panel-note-title">
        <form ref={form} class="card-body" aria-busy={busy() ? "true" : "false"} onSubmit={(event) => {
          event.preventDefault();
          void perform(() => props.notes.saveNote({ text: text() }));
        }}>
          <div class="panel-section-heading"><label id="panel-note-title" for="panel-note">{t("noteLabel")}</label><span id="panel-count" class="badge badge-soft badge-primary badge-sm" aria-live="off">{count()}</span></div>
          <textarea id="panel-note" class="textarea panel-editor" maxlength={MAX_NOTE_LENGTH}
            placeholder={t("sidepanelNotePlaceholder")}
            aria-describedby="panel-note-help panel-count" disabled={busy()} value={text()}
            onInput={(event) => {
              // A setter's value reads back only after the next flush, so compare the typed text itself.
              const value = event.currentTarget.value;
              setText(value);
              setStatus(message(value === savedText() ? "sidepanelNoteClean" : "unsavedChanges"));
            }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing) { event.preventDefault(); if (!busy()) form.requestSubmit(); }
            }} />
          <div class="panel-note-actions"><p id="panel-note-help" class="panel-description">{t("sidepanelKeyboardHint")}</p><button type="submit" class="btn btn-primary" disabled={busy()}>{t("noteSave")}</button></div>
          <Status value={status()} />
        </form>
      </section>

      <details class="card panel-rest">
        <summary>{t("sidepanelRestSummary")}</summary>
        <div class="card-body">
          <p class="panel-description">{t("sidepanelRestHelp")}</p>
          <button type="button" class="btn btn-soft" disabled={busy()} onClick={() => void perform(() => props.notes.importNote({ id: 1 }),
            (error) => error instanceof NoteImportError ? importFailures[error.reason] : "sidepanelNoteSaveFailed")}>{t("importButton")}</button>
        </div>
      </details>
    </>
  );
}
