// Sample section: the note editor, the REST import, and following notes saved elsewhere.
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import type { NoteActions, NoteChanges, NoteReminderDismissal } from "../../../features/notes/ports";
import { MAX_NOTE_LENGTH } from "../../../features/notes/note";
import type { ImportFailure, Note, NoteDraft } from "../../../features/notes/note";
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
  let editor!: HTMLTextAreaElement;
  let disposed = false;
  const [ready, setReady] = createSignal(false);
  const [text, setText] = createSignal("");
  const [savedText, setSavedText] = createSignal("");
  const [busy, setBusy] = createSignal(true);
  const [status, setStatus] = createSignal(message("sidepanelNoteLoading"));
  const count = () => t("noteCount", formatter.format(text().length), formatter.format(MAX_NOTE_LENGTH));
  const full = () => text().length >= MAX_NOTE_LENGTH;
  const dirty = () => text() !== savedText();
  // The note stops at its length limit; say so instead of leaving typing to stop without a reason.
  const limit = () => message("noteLimitReached", false, [formatter.format(MAX_NOTE_LENGTH)]);
  const typed = (value: string) => value.length >= MAX_NOTE_LENGTH ? limit() : message(value === savedText() ? "sidepanelNoteClean" : "unsavedChanges");

  // The unsaved draft follows every change, so closing the panel never loses it; it is gone once saved.
  createEffect(() => ready() ? { text: text(), base: savedText() } : undefined, (draft) => {
    if (draft) void props.notes.keepDraft(draft).catch(() => {});
  });

  onSettled(() => {
    // Opening the note counts as looking at it again.
    void props.reminder.dismissReminder(undefined).catch(() => {});
    let stop = () => {};
    // The draft left by an earlier visit is read first, so the note it was written over can be compared.
    void props.notes.loadDraft(undefined).catch(() => null).then((draft) => {
      if (disposed) return;
      // Notes saved elsewhere (another screen, the context menu) replace the view, never an unsaved draft.
      stop = connectLive(() => props.notes.loadNote(undefined), (value, error) => props.noteChanges.subscribe(value, error), (value, changed) => {
        if (!ready()) {
          open(value, draft);
          return;
        }
        if (!changed || busy() || value.text === savedText()) return;
        if (dirty()) {
          setSavedText(value.text);
          setStatus(message("noteRemoteDraftKept"));
          return;
        }
        setText(value.text); setSavedText(value.text); setStatus(message("noteRemoteApplied"));
      }, () => {
        setStatus(message(ready() ? "noteStoredReadFailed" : "sidepanelNoteLoadFailed", true));
      });
    });
    return () => { disposed = true; stop(); };
  });

  function open(value: Note, draft: NoteDraft | null) {
    setSavedText(value.text);
    if (draft && draft.text !== value.text) {
      setText(draft.text);
      setStatus(message(draft.base === value.text ? "noteDraftRestored" : "noteDraftRestoredChanged"));
    } else {
      setText(value.text);
      setStatus(message("sidepanelNoteReady"));
    }
    setReady(true); setBusy(false);
    // The panel opens to write: the caret waits at the end of the note.
    requestAnimationFrame(() => {
      if (disposed || (document.activeElement && document.activeElement !== document.body)) return;
      editor.focus({ preventScroll: true });
      editor.setSelectionRange(editor.value.length, editor.value.length);
    });
  }

  // The note stays editable while saving or importing, so nothing typed meanwhile is lost: it remains an unsaved change.
  async function perform(operation: () => Promise<Note>, failure: (error: unknown) => MessageKey = () => "sidepanelNoteSaveFailed", importing = false) {
    if (busy()) return;
    const sent = text();
    setBusy(true); setStatus(message("statusSaving"));
    try {
      const value = await operation();
      if (disposed) return;
      setSavedText(value.text);
      if (text() === sent) { setText(value.text); setStatus(message("sidepanelNoteSaved")); }
      else setStatus(importing ? message("noteImportedDraftKept") : typed(text()));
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
          <div class="panel-section-heading"><label id="panel-note-title" for="panel-note">{t("noteLabel")}</label><span id="panel-count" class={["badge badge-soft badge-sm", full() ? "badge-warning" : "badge-primary"]} aria-live="off">{count()}</span></div>
          <textarea ref={editor} id="panel-note" class="textarea panel-editor" maxlength={MAX_NOTE_LENGTH}
            placeholder={t("sidepanelNotePlaceholder")}
            aria-describedby="panel-note-help panel-count" disabled={!ready()} value={text()}
            onBeforeInput={(event) => {
              // At the limit an insertion changes nothing and fires no input event, so it is caught here.
              const area = event.currentTarget;
              if (event.inputType.startsWith("insert") && area.value.length - (area.selectionEnd - area.selectionStart) >= MAX_NOTE_LENGTH) setStatus(limit());
            }}
            onInput={(event) => {
              // A setter's value reads back only after the next flush, so compare the typed text itself.
              const value = event.currentTarget.value;
              setText(value);
              setStatus(typed(value));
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
          {/* The import replaces the whole note, so it waits until an unsaved draft is saved or undone. */}
          <Show when={dirty()}><p id="panel-rest-draft" class="panel-description">{t("noteImportDraftFirst")}</p></Show>
          <button type="button" class="btn btn-soft" disabled={busy() || dirty()} aria-describedby={dirty() ? "panel-rest-draft" : undefined} onClick={() => void perform(() => props.notes.importNote({ id: 1 }),
            (error) => error instanceof NoteImportError ? importFailures[error.reason] : "sidepanelNoteSaveFailed", true)}>{t("importButton")}</button>
        </div>
      </details>
    </>
  );
}
