import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import "../../assets/tailwind.css";
import { applyCachedTheme } from "../../hooks/useSettings";
import { requestPersistentStorage } from "../../lib/db";

applyCachedTheme();
void requestPersistentStorage();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
