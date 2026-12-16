import type { NoteDraft } from "../note";
import type { NoteDraftRepository } from "../ports";

// previous is the draft text this screen stored last, or null when it stored none.
export interface KeepDraftInput extends NoteDraft { previous?: string | null | undefined }
export type KeepDraft = (input: KeepDraftInput) => Promise<void>;

// A draft that matches the saved note it was written over is no draft, so it is removed. The one draft is shared by
// every open screen, so removing it never takes a draft another screen wrote since: only a stored draft the saved
// note already holds, or the one this screen stored last, is removed.
export function createKeepDraft(drafts: NoteDraftRepository): KeepDraft {
  return async (input) => {
    if (input.text !== input.base) {
      await drafts.save({ text: input.text, base: input.base });
      return;
    }
    await drafts.update((current) => current === null || current.text === input.text || current.text === input.previous ? null : current);
  };
}

export type LoadDraftInput = void;
export type LoadDraftOutput = NoteDraft | null;
export type LoadDraft = (input: LoadDraftInput) => Promise<LoadDraftOutput>;

export function createLoadDraft(drafts: NoteDraftRepository): LoadDraft {
  return async (_input) => drafts.load();
}
