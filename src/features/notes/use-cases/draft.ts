import type { NoteDraft } from "../note";
import type { NoteDraftRepository } from "../ports";

export type KeepDraftInput = NoteDraft;
export type KeepDraft = (input: KeepDraftInput) => Promise<void>;

// A draft that matches the saved note it was written over is no draft, so it is removed.
export function createKeepDraft(drafts: NoteDraftRepository): KeepDraft {
  return async (input) => {
    await drafts.save(input.text === input.base ? null : input);
  };
}

export type LoadDraftInput = void;
export type LoadDraftOutput = NoteDraft | null;
export type LoadDraft = (input: LoadDraftInput) => Promise<LoadDraftOutput>;

export function createLoadDraft(drafts: NoteDraftRepository): LoadDraft {
  return async (_input) => drafts.load();
}
