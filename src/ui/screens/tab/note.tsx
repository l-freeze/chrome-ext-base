// Sample sections: the note editor, the REST import, and following notes saved elsewhere.
// The editor takes the wide column and the REST import sits with the side sections, but both act on the
// same note, so they are created together and share its state (busy, status, text).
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

export function createNoteSections(props: { notes: NoteActions; noteChanges: NoteChanges; reminder: NoteReminderDismissal }) {
  let disposed = false;
  const [ready, setReady] = createSignal(false);
  const [text, setText] = createSignal("");
  const [savedText, setSavedText] = createSignal("");
  const [busy, setBusy] = createSignal(true);
  const [status, setStatus] = createSignal(message("tabNoteLoading"));
  // Which control the current status answers. An import's result is shown and announced beside the import button.
  const [origin, setOrigin] = createSignal<"note" | "import">("note");
  const show = (value: ReturnType<typeof message>) => { setOrigin("note"); setStatus(value); };
  // The unsaved draft follows every edit, so closing or reloading the tab never loses it; it is gone once saved.
  // Its base stays the saved note it was written over until it is saved or reverted, so a later change to the
  // saved note is reported on every open, not only the first.
  // Only this screen's own edits and saves write it: a note saved elsewhere never removes another screen's draft.
  let draftBase: string | undefined;
  // The draft a revert last replaced, kept until a save, so undoing back to it (even after a redo or more typing)
  // brings back its base along with its text.
  let reverted: NoteDraft | undefined;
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
  const dirty = () => text() !== savedText();
  // The note stops at its length limit; say so instead of leaving typing to stop without a reason.
  const limit = () => message("noteLimitReached", false, [MAX_NOTE_LENGTH]);
  const typed = (value: string) => value.length >= MAX_NOTE_LENGTH ? limit() : message(value === savedText() ? "tabNoteClean" : "unsavedChanges");

  // The note stays editable while saving or importing, so nothing typed meanwhile is lost: it remains an unsaved change.
  async function perform(operation: () => Promise<Note>, failure: (error: unknown) => MessageKey = () => "tabNoteSaveFailed", from: "note" | "import" = "note") {
    if (busy()) return;
    const sent = text();
    const before = draftBase ?? savedText();
    setBusy(true); setOrigin(from); setStatus(message("statusSaving"));
    try {
      const value = await operation();
      if (disposed) return;
      // Typed meanwhile, the text is now a draft. A save holds what was typed before it, so the draft starts from the note
      // just saved; an import replaced that note, so the draft keeps the note it was written over and warns before saving.
      draftBase = from === "import" ? before : undefined;
      reverted = undefined;
      setSavedText(value.text);
      // Saved as sent, the draft is gone.
      persist(text() === sent ? value.text : text(), value.text);
      if (text() === sent) { setText(value.text); setStatus(message("tabNoteSaved")); }
      else show(from === "import" ? warning("noteImportedDraftKept") : message("noteSavedDraftKept"));
    } catch (error) { if (!disposed) setStatus(message(failure(error), true)); }
    finally { if (!disposed) setBusy(false); }
  }

  function NoteSection() {
    const { t, language } = useI18n();
    const formatter = new Intl.NumberFormat(language);
    let form!: HTMLFormElement;
    let editor!: HTMLTextAreaElement;
    const count = () => t("noteCount", formatter.format(text().length), formatter.format(MAX_NOTE_LENGTH));
    const full = () => text().length >= MAX_NOTE_LENGTH;

    let interacted = false;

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
            show(warning("noteRemoteDraftKept"));
            return;
          }
          reverted = undefined;
          setText(value.text); setSavedText(value.text); show(message("noteRemoteApplied"));
          persist(value.text, value.text);
        }, () => {
          show(message(ready() ? "noteStoredReadFailed" : "tabNoteLoadFailed", true));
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
        show(draft.base === value.text ? message("noteDraftRestored") : warning("noteDraftRestoredChanged"));
      } else {
        setText(value.text);
        if (draft) persist(value.text, value.text);
        show(message("tabNoteReady"));
      }
      setReady(true); setBusy(false);
      // The tab opens to write: the caret waits at the end of the note, and the page stays at its top.
      requestAnimationFrame(() => {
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
      show(message("noteReverted"));
    }

    return (
      <section class="card tab-card tab-note-card" aria-labelledby="tab-note-title">
        <form ref={form} class="card-body" onSubmit={(event) => {
          event.preventDefault();
          void perform(() => props.notes.saveNote({ text: text() }));
        }}>
          <div class="tab-section-heading"><h2 id="tab-note-title"><label for="tab-note">{t("noteLabel")}</label></h2><span id="tab-count" class={["badge badge-soft badge-sm", full() ? "badge-warning" : "badge-primary"]} aria-live="off">{count()}</span></div>
          <textarea ref={editor} id="tab-note" class="textarea tab-editor" maxlength={MAX_NOTE_LENGTH}
            placeholder={t("tabNotePlaceholder")}
            aria-describedby="tab-note-help tab-count" disabled={!ready()} value={text()}
            onBeforeInput={(event) => {
              // At the limit an insertion changes nothing and fires no input event, so it is caught here.
              const area = event.currentTarget;
              if (event.inputType.startsWith("insert") && area.value.length - (area.selectionEnd - area.selectionStart) >= MAX_NOTE_LENGTH) show(limit());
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
              show(undone && undone.base !== savedText() && value.length < MAX_NOTE_LENGTH ? warning("noteDraftRestoredChanged") : typed(value));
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
              {/* Revert appears only with unsaved changes, just before Save. */}
              <Show when={dirty() && ready()}><button type="button" class="btn btn-ghost tab-revert" disabled={busy()} onClick={revert}>{t("noteRevert")}</button></Show>
              <button type="submit" class="btn btn-primary" disabled={busy()} aria-busy={ready() && busy() && origin() === "note" ? "true" : "false"}>{t("noteSave")}</button>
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
          <Show when={dirty()}><p id="tab-rest-draft" class="tab-description">{t("noteImportDraftFirst")}</p></Show>
          <button type="button" class="btn btn-soft" disabled={busy() || dirty()} aria-busy={busy() && origin() === "import" ? "true" : "false"} aria-describedby={dirty() ? "tab-rest-draft" : undefined} onClick={() => void perform(() => props.notes.importNote({ id: 1 }),
            (error) => error instanceof NoteImportError ? importFailures[error.reason] : "tabNoteSaveFailed", "import")}>{t("importButton")}</button>
          {/* The import replaces the note, so its result also appears here, next to the button that started it. */}
          <Show when={origin() === "import"}><Status value={status()} /></Show>
        </div>
      </details>
    );
  }

  return { NoteSection, RestSection };
}
