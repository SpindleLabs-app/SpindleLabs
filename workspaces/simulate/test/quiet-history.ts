// The undo history a TestLab page test's context needs: nothing under way in it, so the page never waits.
import { createHistory, type History } from "@fission/core";

export const quietHistory = (): History => createHistory({ capture: () => "", restore: () => {} });
