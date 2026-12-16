import { useI18n } from "../../i18n";
import type { MessageKey } from "../../i18n";

// Numbers in args are formatted for the UI language when shown.
export interface Message { key: MessageKey; error: boolean; args?: Array<string | number> | undefined }
export const message = (key: MessageKey, error = false, args?: Array<string | number>): Message => ({ key, error, args });

// quiet shows a message without announcing it, where another live region already announces the same event.
export function Status(props: { value: Message; id?: string; quiet?: boolean }) {
  const { t, language } = useI18n();
  const format = (value: string | number) => typeof value === "number" ? new Intl.NumberFormat(language).format(value) : value;
  return <p id={props.id} class="tab-description" role={props.quiet ? undefined : "status"} aria-live={props.quiet ? undefined : "polite"} data-error={String(props.value.error)}>{t(props.value.key, ...(props.value.args ?? []).map(format))}</p>;
}
