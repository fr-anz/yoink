import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import "../../assets/tailwind.css";
import { requestPersistentStorage } from "../../lib/db";

// `navigator.storage.persist()` needs a window context; the worker cannot call it.
void requestPersistentStorage();

// Dev builds only: the "Demo data / Worst case" toggle (dropped from production builds).
if (import.meta.env.DEV) void import("../../components/dev/DevData").then((m) => m.mountDevData());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
