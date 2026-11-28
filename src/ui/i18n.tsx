import { createContext, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";
import type en from "../../public/_locales/en/messages.json";
import type { Translator } from "../infrastructure/i18n";

// The UI owns its wording, so it defines the message keys from the default locale's catalog.
// composition/i18n.ts derives the same type from the same catalog for translators it creates.
export type MessageKey = keyof typeof en;
export type UiTranslator = Translator<MessageKey>;

const I18nContext = createContext<UiTranslator>();

// Entrypoints provide the translator; components read it with useI18n(), which throws without the provider.
export function I18nProvider(props: { translator: UiTranslator; children: JSX.Element }) {
  return <I18nContext value={props.translator}>{props.children}</I18nContext>;
}

export function useI18n(): UiTranslator {
  return useContext(I18nContext);
}

// Applies the language and title before the first render. Titles receive the product name as $1.
export function prepareDocument(translator: UiTranslator, title: MessageKey) {
  document.documentElement.lang = translator.language;
  document.title = translator.t(title, translator.t("appName"));
}
