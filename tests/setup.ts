import "fake-indexeddb/auto";

import { fakeBrowser } from "wxt/testing/fake-browser";

// `wxt/browser` resolves `globalThis.chrome` at import time, so install the
// in-memory fake before any test module loads extension code.
Object.assign(globalThis, { chrome: fakeBrowser, browser: fakeBrowser });
