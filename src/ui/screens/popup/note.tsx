// Sample section: the note editor, the REST import, and following notes saved elsewhere.
import { createSignal, onSettled } from "solid-js";
import type { NoteActions, NoteChanges, NoteReminderDismissal } from "../../../features/notes/ports";
import { MAX_NOTE_LENGTH } from "../../../features/notes/note";
import type { ImportFailure, Note } from "../../../features/notes/note";
import { NoteImportError } from "../../../features/notes/note";
import { connectLive } from "../../live";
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
  let disposed = false;
  const [text, setText] = createSignal("");
  const [savedText, setSavedText] = createSignal("");
  const [busy, setBusy] = createSignal<"init" | "save" | "import" | undefined>("init");
  const [feedback, setFeedback] = createSignal<{ message: MessageKey; state: FeedbackState }>({ message: "popupLoading", state: "loading" });
  const show = (message: MessageKey, state: FeedbackState = "idle") => setFeedback({ message, state });
  const count = () => t("noteCount", formatter.format(text().length), formatter.format(MAX_NOTE_LENGTH));
  const accept = (note: Note) => { setText(note.text); setSavedText(note.text); };

  onSettled(() => {
    // Opening the note counts as looking at it again.
    void props.reminder.dismissReminder(undefined).catch(() => {});
    // Notes saved elsewhere (another screen, the context menu) replace the view, never an unsaved draft.
    const stop = connectLive(() => props.notes.loadNote(undefined), (value, error) => props.noteChanges.subscribe(value, error), (note, changed) => {
      if (busy() === "init") {
        accept(note);
        setBusy(undefined);
        show("popupReady");
        return;
      }
      if (!changed || busy() || note.text === savedText()) return;
      if (text() !== savedText()) {
        setSavedText(note.text);
        show("noteRemoteDraftKept", "dirty");
        return;
      }
      accept(note);
      show("noteRemoteApplied", "success");
    }, () => {
      show(busy() === "init" ? "popupLoadFailed" : "noteStoredReadFailed", "error");
    });
    return () => { disposed = true; stop(); };
  });

  async function perform(action: "save" | "import", operation: () => Promise<Note>, pending: MessageKey, success: MessageKey, failure: (error: unknown) => MessageKey) {
    if (busy()) return;
    setBusy(action);
    show(pending, "loading");
    try {
      const note = await operation();
      if (disposed) return;
      accept(note);
      show(success, "success");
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
            <span class="badge badge-sm badge-soft badge-primary note-counter" id="note-count" aria-live="off">{count()}</span>
          </div>
          <textarea id="note" name="note" class="textarea textarea-ghost note-editor" rows={5} maxlength={MAX_NOTE_LENGTH}
            placeholder={t("popupNotePlaceholder")}
            aria-describedby="note-help note-count" disabled={busy() !== undefined} value={text()}
            onInput={(event) => {
              // A setter's value reads back only after the next flush, so compare the typed text itself.
              const value = event.currentTarget.value;
              setText(value);
              const dirty = value !== savedText();
              show(dirty ? "popupDirty" : "popupClean", dirty ? "dirty" : "idle");
            }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing) {
                event.preventDefault();
                if (!busy()) form.requestSubmit();
              }
            }} />
          <div class="note-actions">
            <p id="note-help" class="keyboard-hint"><kbd class="kbd kbd-xs">Ctrl / ⌘</kbd><kbd class="kbd kbd-xs">↵</kbd><span>{t("popupKeyboardHint")}</span></p>
            <ActionButton type="submit" class="btn btn-primary btn-sm save-button" disabled={busy() !== undefined} loading={busy() === "save"}
              icon={<svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>}>
              {t("noteSave")}
            </ActionButton>
          </div>
        </form>
      </section>

      <Feedback message={t(feedback().message)} state={feedback().state} />

      <details class="card sample-card coffee-details">
        <summary>{t("popupRestSummary")}</summary>
        <div class="card-body">
          <ActionButton type="button" class="btn btn-soft btn-sm sample-button" describedBy="sample-help"
            disabled={busy() !== undefined} loading={busy() === "import"} iconPosition="end"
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
