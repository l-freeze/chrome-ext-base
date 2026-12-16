import { validatedAction, ValidationError } from "../../../lib/validation";
import type { Validator } from "../../../lib/validation";
import { noteText } from "../note";
import type { KeepDraft, KeepDraftInput, LoadDraft, LoadDraftInput } from "../use-cases/draft";

const keepInput: Validator<KeepDraftInput> = {
  parse(raw) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw) || !("text" in raw) || !("base" in raw)) {
      throw new ValidationError("Expected { text, base } for the draft to keep.");
    }
    return { text: noteText(raw.text), base: noteText(raw.base) };
  },
};

const loadInput: Validator<LoadDraftInput> = {
  parse(raw) {
    if (raw !== undefined) throw new ValidationError("This operation takes no input.");
  },
};

export function createKeepDraftController(execute: KeepDraft) {
  return validatedAction(keepInput, execute);
}

export function createLoadDraftController(execute: LoadDraft) {
  return validatedAction(loadInput, execute);
}
