import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "../../assets/tailwind.css";

// Placeholder until the full-tab Library Dashboard lands in Sprint 2 (build.md §2.2).
function Dashboard() {
  return (
    <main className="mx-auto max-w-xl p-10">
      <h1 className="text-2xl font-semibold">ExtDrop Library</h1>
      <p className="mt-2 text-neutral-500">
        The full-tab library is coming soon. Use the Side Panel to browse saved items.
      </p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Dashboard />
  </StrictMode>,
);
