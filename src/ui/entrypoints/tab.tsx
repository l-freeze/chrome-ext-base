import "../styles/tab.css";
import { render } from "@solidjs/web";
import { createTabApplication } from "../../composition/tab";
import { loadTranslator } from "../../composition/i18n";
import { I18nProvider, prepareDocument } from "../i18n";
import { Tab } from "../screens/tab/tab";
// @sample-begin
import { NoteSection } from "../screens/tab/note";
import { PageSection } from "../screens/tab/page";
import { ArrivalsSection } from "../screens/tab/arrivals";
// @sample-end

const application = createTabApplication();
void loadTranslator().then((translator) => {
  prepareDocument(translator, "documentTitleTab");
  const dispose = render(() => (
    <I18nProvider translator={translator}>
      <Tab app={application}
        // @sample-begin
        main={<NoteSection notes={application.notes} noteChanges={application.noteChanges} reminder={application.noteReminder} />}
        // @sample-end
      >
        {/* @sample-begin */}
        <PageSection page={application.page} pageSource={application.pageSource} preview={application.preview} />
        <ArrivalsSection arrivals={application.arrivals} />
        {/* @sample-end */}
      </Tab>
    </I18nProvider>
  ), document.querySelector<HTMLElement>("#app")!);
  window.addEventListener("pagehide", (event) => { if (!event.persisted) dispose(); });
});
