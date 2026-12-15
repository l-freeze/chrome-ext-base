import { createEnvironment } from "./environment";
import { createSettings } from "./settings";
// @sample-begin
import { createNoteScreens } from "./notes";
import { createArrivalsScreens } from "./arrivals";
import { createTabPage } from "./page";
// @sample-end

export function createTabApplication() {
  const environment = createEnvironment();
  const settings = createSettings(environment);
  return {
    settings: settings.actions,
    settingsChanges: settings.changes,
    preview: !environment.extension,
    // @sample-begin
    ...createNoteScreens(environment),
    ...createArrivalsScreens(environment),
    ...createTabPage(environment, location.search),
    // @sample-end
  };
}
