import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import "../../assets/tailwind.css";
import { applyCachedTheme } from "../../hooks/useSettings";
import { requestPersistentStorage } from "../../lib/db";

applyCachedTheme();
// `navigator.storage.persist()` needs a window context; the worker cannot call it.
void requestPersistentStorage();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
