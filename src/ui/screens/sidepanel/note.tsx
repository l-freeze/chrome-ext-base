// Sample section: the note editor, the REST import, and following notes saved elsewhere.
import { createSignal, onSettled, Show } from "solid-js";
import type { NoteActions, NoteChanges, NoteReminderDismissal } from "../../../features/notes/ports";
import { MAX_NOTE_LENGTH } from "../../../features/notes/note";
import type { ImportFailure, Note, NoteDraft } from "../../../features/notes/note";
import { NoteImportError } from "../../../features/notes/note";
import { connectLive } from "../../live";
import { createLatestWriter } from "../../latest";
import { useI18n } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { message, Status, warning } from "./status";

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
  // Which operation is running, so only its button is marked busy; the note itself stays editable.
  const [running, setRunning] = createSignal<"save" | "import" | undefined>();
  const [status, setStatus] = createSignal(message("sidepanelNoteLoading"));
  const count = () => t("noteCount", formatter.format(text().length), formatter.format(MAX_NOTE_LENGTH));
  const full = () => text().length >= MAX_NOTE_LENGTH;
  const dirty = () => text() !== savedText();
  // The note stops at its length limit; say so instead of leaving typing to stop without a reason.
  const limit = () => message("noteLimitReached", false, [formatter.format(MAX_NOTE_LENGTH)]);
  const typed = (value: string) => value.length >= MAX_NOTE_LENGTH ? limit() : message(value === savedText() ? "sidepanelNoteClean" : "unsavedChanges");

  // The unsaved draft follows every edit, so closing the panel never loses it; it is gone once saved.
  // Its base stays the saved note it was written over until it is saved or reverted, so a later change to the
  // saved note is reported on every open, not only the first.
  // Only this screen's own edits and saves write it: a note saved elsewhere never removes another screen's draft.
  let draftBase: string | undefined;
  // The draft a revert last replaced, kept until a save, so undoing back to it (even after a redo or more typing)
  // brings back its base along with its text.
  let reverted: NoteDraft | undefined;
  let interacted = false;
  // The draft text this screen stored last, so removing a draft never takes one another screen wrote since.
  let stored: string | null = null;
  const keepDraft = createLatestWriter(async (draft: NoteDraft) => {
    await props.notes.keepDraft({ ...draft, previous: stored });
    stored = draft.text === draft.base ? null : draft.text;
  });
  // The base is the saved note when the unsaved changes began; it stays until they are saved or reverted.
  const persist = (value: string, saved = savedText()) => {
    if (value === saved) draftBase = undefined;
    else draftBase ??= saved;
    // A draft equal to its base reads as none, so text taken back to that older note is written over the current one;
    // the base itself is kept, so the warning returns with the next change.
    keepDraft({ text: value, base: value === draftBase ? saved : draftBase ?? saved });
  };

  onSettled(() => {
    // Opening the note counts as looking at it again.
    void props.reminder.dismissReminder(undefined).catch(() => {});
    // Focus moved by the user while the note loads is left alone; focus the browser placed is not.
    const touch = () => { interacted = true; };
    document.addEventListener("pointerdown", touch, { capture: true, once: true });
    document.addEventListener("keydown", touch, { capture: true, once: true });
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
        // A note saved elsewhere that matches the unsaved text leaves nothing unsaved.
        if (dirty() && value.text !== text()) {
          setSavedText(value.text);
          setStatus(warning("noteRemoteDraftKept"));
          return;
        }
        reverted = undefined;
        setText(value.text); setSavedText(value.text); setStatus(message("noteRemoteApplied"));
        persist(value.text, value.text);
      }, () => {
        setStatus(message(ready() ? "noteStoredReadFailed" : "sidepanelNoteLoadFailed", true));
      });
    });
    return () => {
      disposed = true; stop();
      document.removeEventListener("pointerdown", touch, { capture: true });
      document.removeEventListener("keydown", touch, { capture: true });
    };
  });

  function open(value: Note, draft: NoteDraft | null) {
    setSavedText(value.text);
    if (draft && draft.text !== value.text) {
      draftBase = draft.base;
      // The restored draft is this screen's now: reverting or saving it removes it.
      stored = draft.text;
      setText(draft.text);
      setStatus(draft.base === value.text ? message("noteDraftRestored") : warning("noteDraftRestoredChanged"));
    } else {
      setText(value.text);
      if (draft) persist(value.text, value.text);
      setStatus(message("sidepanelNoteReady"));
    }
    setReady(true); setBusy(false);
    // The panel opens to write: the caret waits at the end of the note.
    const warn = !!draft && draft.text !== value.text && draft.base !== value.text;
    requestAnimationFrame(() => {
      // A warning that saving would overwrite a newer note is brought into view; it may sit below a short panel's fold.
      if (!disposed && warn) document.getElementById("panel-note-status")?.scrollIntoView({ block: "nearest" });
      if (disposed || interacted) return;
      editor.focus({ preventScroll: true });
      editor.setSelectionRange(editor.value.length, editor.value.length);
    });
  }

  // Puts the saved note back through the editing command, so Ctrl/⌘+Z brings the draft back.
  function revert() {
    const saved = savedText();
    const draft = { text: editor.value, base: draftBase ?? savedText() };
    editor.focus({ preventScroll: true });
    editor.select();
    const done = saved === "" ? document.execCommand("delete") : document.execCommand("insertText", false, saved);
    if (!done || editor.value !== saved) { setText(saved); persist(saved); }
    reverted = draft;
    setStatus(message("noteReverted"));
  }

  // The note stays editable while saving or importing, so nothing typed meanwhile is lost: it remains an unsaved change.
  async function perform(operation: () => Promise<Note>, failure: (error: unknown) => MessageKey = () => "sidepanelNoteSaveFailed", importing = false) {
    if (busy()) return;
    const sent = text();
    const before = draftBase ?? savedText();
    setBusy(true); setRunning(importing ? "import" : "save"); setStatus(message("statusSaving"));
    try {
      const value = await operation();
      if (disposed) return;
      // Typed meanwhile, the text is now a draft. A save holds what was typed before it, so the draft starts from the note
      // just saved; an import replaced that note, so the draft keeps the note it was written over and warns before saving.
      draftBase = importing ? before : undefined;
      reverted = undefined;
      setSavedText(value.text);
      // Saved as sent, the draft is gone.
      persist(text() === sent ? value.text : text(), value.text);
      if (text() === sent) { setText(value.text); setStatus(message("sidepanelNoteSaved")); }
      else setStatus(importing ? warning("noteImportedDraftKept") : message("noteSavedDraftKept"));
    } catch (error) { if (!disposed) setStatus(message(failure(error), true)); }
    finally { if (!disposed) { setBusy(false); setRunning(undefined); } }
  }

  return (
    <>
      <section class="card panel-card panel-note-card" aria-labelledby="panel-note-title">
        <form ref={form} class="card-body" onSubmit={(event) => {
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
              const undone = event.inputType.startsWith("history") && reverted?.text === value ? reverted : undefined;
              if (undone) draftBase = undone.base;
              setText(value);
              persist(value);
              // While saving or importing, the progress stays shown; its result reports what typing meanwhile left unsaved.
              if (busy() && value.length < MAX_NOTE_LENGTH) return;
              // Undoing a revert brings back the warning that saving would overwrite a newer note.
              setStatus(undone && undone.base !== savedText() && value.length < MAX_NOTE_LENGTH ? warning("noteDraftRestoredChanged") : typed(value));
            }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing) { event.preventDefault(); if (!busy()) form.requestSubmit(); }
            }} />
          <div class="panel-note-actions">
            <p id="panel-note-help" class="panel-description">{t("sidepanelKeyboardHint")}</p>
            {/* Revert, shown only with unsaved changes, sits just before Save and wraps with it. */}
            <div class="panel-note-buttons">
              <Show when={dirty() && ready()}><button type="button" class="btn btn-ghost panel-revert" disabled={busy()} onClick={revert}>{t("noteRevert")}</button></Show>
              <button type="submit" class="btn btn-primary" disabled={busy()} aria-busy={running() === "save" ? "true" : "false"}>{t("noteSave")}</button>
            </div>
          </div>
          <Status id="panel-note-status" value={status()} />
        </form>
      </section>

      <details class="card panel-rest">
        <summary>{t("sidepanelRestSummary")}</summary>
        <div class="card-body">
          <p class="panel-description">{t("sidepanelRestHelp")}</p>
          {/* The import replaces the whole note, so it waits until an unsaved draft is saved or undone. */}
          <Show when={dirty()}><p id="panel-rest-draft" class="panel-description">{t("noteImportDraftFirst")}</p></Show>
          <button type="button" class="btn btn-soft" disabled={busy() || dirty()} aria-busy={running() === "import" ? "true" : "false"} aria-describedby={dirty() ? "panel-rest-draft" : undefined} onClick={() => void perform(() => props.notes.importNote({ id: 1 }),
            (error) => error instanceof NoteImportError ? importFailures[error.reason] : "sidepanelNoteSaveFailed", true)}>{t("importButton")}</button>
        </div>
      </details>
    </>
  );
}
