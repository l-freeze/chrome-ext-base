import { useI18n } from "../../i18n";
import type { MessageKey } from "../../i18n";

export interface Message { key: MessageKey; error: boolean; args?: string[] | undefined }
export const message = (key: MessageKey, error = false, args?: string[]): Message => ({ key, error, args });

export function Status(props: { value: Message; id?: string }) {
  const { t } = useI18n();
  return <p id={props.id} class="panel-description" role="status" aria-live="polite" data-error={String(props.value.error)}>{t(props.value.key, ...(props.value.args ?? []))}</p>;
}
