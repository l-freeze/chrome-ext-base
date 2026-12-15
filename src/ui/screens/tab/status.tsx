import { useI18n } from "../../i18n";
import type { MessageKey } from "../../i18n";

export interface Message { key: MessageKey; error: boolean }
export const message = (key: MessageKey, error = false): Message => ({ key, error });

// quiet shows a message without announcing it, where another live region already announces the same event.
export function Status(props: { value: Message; id?: string; quiet?: boolean }) {
  const { t } = useI18n();
  return <p id={props.id} class="tab-description" role={props.quiet ? undefined : "status"} aria-live={props.quiet ? undefined : "polite"} data-error={String(props.value.error)}>{t(props.value.key)}</p>;
}
