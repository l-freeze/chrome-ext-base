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
import { ActionButton } from "../../components/action-button";
import { Feedback } from "../../components/feedback";
import type { FeedbackState } from "../../components/feedback";

const importFailures: Record<ImportFailure, MessageKey> = {
  network: "importFailedNetwork", timeout: "importFailedTimeout", server: "importFailedServer", response: "importFailedResponse",
};

export function NoteSection(props: { notes: NoteActions; noteChanges: NoteChanges; reminder: NoteReminderDismissal }) {
  const { t, language } = useI18n();
  const formatter = new Intl.NumberFormat(language);
  let form!: HTMLFormElement;
  let editor!: HTMLTextAreaElement;
  let disposed = false;
  const [text, setText] = createSignal("");
  const [savedText, setSavedText] = createSignal("");
  const [busy, setBusy] = createSignal<"init" | "save" | "import" | undefined>("init");
  const [feedback, setFeedback] = createSignal<{ message: MessageKey; state: FeedbackState }>({ message: "popupLoading", state: "loading" });
  const show = (message: MessageKey, state: FeedbackState = "idle") => setFeedback({ message, state });
  const count = () => t("noteCount", formatter.format(text().length), formatter.format(MAX_NOTE_LENGTH));
  const full = () => text().length >= MAX_NOTE_LENGTH;
  const dirty = () => text() !== savedText();
  const accept = (note: Note) => { setText(note.text); setSavedText(note.text); };
  const showTyped = (value: string) => {
    // The note stops at its length limit; say so instead of leaving typing to stop without a reason.
    if (value.length >= MAX_NOTE_LENGTH) show("noteLimitReached", "dirty");
    // While saving or importing, the progress stays shown; its result reports what typing meanwhile left unsaved.
    else if (busy()) return;
    else show(value !== savedText() ? "popupDirty" : "popupClean", value !== savedText() ? "dirty" : "idle");
  };

  // The unsaved draft follows every edit, so closing the popup never loses it; it is gone once saved.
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
      stop = connectLive(() => props.notes.loadNote(undefined), (value, error) => props.noteChanges.subscribe(value, error), (note, changed) => {
        if (busy() === "init") {
          open(note, draft);
          return;
        }
        if (!changed || busy() || note.text === savedText()) return;
        // A note saved elsewhere that matches the unsaved text leaves nothing unsaved.
        if (dirty() && note.text !== text()) {
          setSavedText(note.text);
          show("noteRemoteDraftKept", "dirty");
          return;
        }
        reverted = undefined;
        accept(note);
        persist(note.text, note.text);
        show("noteRemoteApplied", "success");
      }, () => {
        show(busy() === "init" ? "popupLoadFailed" : "noteStoredReadFailed", "error");
      });
    });
    return () => {
      disposed = true; stop();
      document.removeEventListener("pointerdown", touch, { capture: true });
      document.removeEventListener("keydown", touch, { capture: true });
    };
  });

  function open(note: Note, draft: NoteDraft | null) {
    setSavedText(note.text);
    if (draft && draft.text !== note.text) {
      draftBase = draft.base;
      // The restored draft is this screen's now: reverting or saving it removes it.
      stored = draft.text;
      setText(draft.text);
      show(draft.base === note.text ? "noteDraftRestored" : "noteDraftRestoredChanged", "dirty");
    } else {
      setText(note.text);
      if (draft) persist(note.text, note.text);
      show("popupReady");
    }
    setBusy(undefined);
    // The popup opens to write: the caret waits at the end of the note.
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
    show("noteReverted");
  }

  // The note stays editable while saving or importing, so nothing typed meanwhile is lost: it remains an unsaved change.
  async function perform(action: "save" | "import", operation: () => Promise<Note>, pending: MessageKey, success: MessageKey, failure: (error: unknown) => MessageKey) {
    if (busy()) return;
    const sent = text();
    const before = draftBase ?? savedText();
    setBusy(action);
    show(pending, "loading");
    try {
      const note = await operation();
      if (disposed) return;
      // Typed meanwhile, the text is now a draft. A save holds what was typed before it, so the draft starts from the note
      // just saved; an import replaced that note, so the draft keeps the note it was written over and warns before saving.
      draftBase = action === "import" ? before : undefined;
      reverted = undefined;
      setSavedText(note.text);
      // Saved as sent, the draft is gone.
      persist(text() === sent ? note.text : text(), note.text);
      if (text() === sent) {
        setText(note.text);
        show(success, "success");
      } else {
        show(action === "import" ? "noteImportedDraftKept" : "noteSavedDraftKept", "dirty");
      }
    } catch (error) {
      if (!disposed) show(failure(error), "error");
    } finally {
      if (!disposed) setBusy(undefined);
    }
  }

  return (
    <>
      <section class="card bg-base-100 note-card" aria-labelledby="note-title">
        <form ref={form} class="card-body" onSubmit={(event) => {
          event.preventDefault();
          void perform("save", () => props.notes.saveNote({ text: text() }), "statusSaving", "popupSaved", () => "popupSaveFailed");
        }}>
          <div class="note-heading">
            <label id="note-title" class="note-label" for="note">
              <svg class="size-4 text-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m14 5 5 5M4 20l4.5-1 12-12a2.1 2.1 0 0 0-3-3l-12 12L4 20Z" />
              </svg>
              {t("noteLabel")}
            </label>
            <span class={["badge badge-sm badge-soft note-counter", full() ? "badge-warning" : "badge-primary"]} id="note-count" aria-live="off">{count()}</span>
          </div>
          <textarea ref={editor} id="note" name="note" class="textarea textarea-ghost note-editor" rows={5} maxlength={MAX_NOTE_LENGTH}
            placeholder={t("popupNotePlaceholder")}
            aria-describedby="note-help note-count" disabled={busy() === "init"} value={text()}
            onBeforeInput={(event) => {
              // At the limit an insertion changes nothing and fires no input event, so it is caught here.
              const area = event.currentTarget;
              if (event.inputType.startsWith("insert") && area.value.length - (area.selectionEnd - area.selectionStart) >= MAX_NOTE_LENGTH) show("noteLimitReached", "dirty");
            }}
            onInput={(event) => {
              // A setter's value reads back only after the next flush, so compare the typed text itself.
              const value = event.currentTarget.value;
              const undone = event.inputType.startsWith("history") && reverted?.text === value ? reverted : undefined;
              if (undone) draftBase = undone.base;
              setText(value);
              persist(value);
              // Undoing a revert brings back the warning that saving would overwrite a newer note.
              if (undone && undone.base !== savedText() && !busy() && value.length < MAX_NOTE_LENGTH) show("noteDraftRestoredChanged", "dirty");
              else showTyped(value);
            }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing) {
                event.preventDefault();
                if (!busy()) form.requestSubmit();
              }
            }} />
          <div class="note-actions">
            <p id="note-help" class="keyboard-hint"><kbd class="kbd kbd-xs">Ctrl / ⌘</kbd><kbd class="kbd kbd-xs">↵</kbd><span>{t("popupKeyboardHint")}</span></p>
            <div class="note-buttons">
              <Show when={dirty() && busy() !== "init"}>
                <button type="button" class="btn btn-ghost btn-sm revert-button" aria-label={t("noteRevert")} title={t("noteRevert")} disabled={busy() !== undefined} onClick={revert}>{t("popupRevert")}</button>
              </Show>
              <ActionButton type="submit" class="btn btn-primary btn-sm save-button" disabled={busy() !== undefined} loading={busy() === "save"}
                icon={<svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>}>
                {t("noteSave")}
              </ActionButton>
            </div>
          </div>
        </form>
      </section>

      <Feedback message={feedback().message === "noteLimitReached" ? t("noteLimitReached", formatter.format(MAX_NOTE_LENGTH)) : t(feedback().message)} state={feedback().state} />

      <details class="card sample-card coffee-details">
        <summary>{t("popupRestSummary")}</summary>
        <div class="card-body">
          {/* The import replaces the whole note, so it waits until an unsaved draft is saved or undone. */}
          <Show when={dirty()}><p id="sample-draft" class="sample-help">{t("popupImportDraftFirst")}</p></Show>
          <ActionButton type="button" class="btn btn-soft btn-sm sample-button" describedBy={dirty() ? "sample-draft sample-help" : "sample-help"}
            disabled={busy() !== undefined || dirty()} loading={busy() === "import"} iconPosition="end"
            onClick={() => void perform("import", () => props.notes.importNote({ id: 1 }), "popupImporting", "popupImported",
              (error) => error instanceof NoteImportError ? importFailures[error.reason] : "popupImportFailed")}
            icon={<svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5" /></svg>}>
            {t("importButton")}
          </ActionButton>
          <p id="sample-help" class="sample-help">{t("popupRestHelp")}</p>
        </div>
      </details>
    </>
  );
}
