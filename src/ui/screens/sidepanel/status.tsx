import { useI18n } from "../../i18n";
import type { MessageKey } from "../../i18n";

export interface Message { key: MessageKey; error: boolean; args?: string[] | undefined; warning?: boolean | undefined }
export const message = (key: MessageKey, error = false, args?: string[]): Message => ({ key, error, args });
// A warning asks for a look before acting, such as before a save that would overwrite a newer note.
export const warning = (key: MessageKey): Message => ({ key, error: false, warning: true });

export function Status(props: { value: Message; id?: string }) {
  const { t } = useI18n();
  return <p id={props.id} class="panel-description" role="status" aria-live="polite" data-error={String(props.value.error)} data-warning={props.value.warning ? "true" : undefined}>{t(props.value.key, ...(props.value.args ?? []))}</p>;
}
