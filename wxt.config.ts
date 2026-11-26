import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  imports: false,
  vite: () => ({ plugins: [tailwindcss()] }),
  // The AMO sources zip must not ship gitignored, machine-local files (test screenshots, backups).
  zip: { excludeSources: ["e2e/artifacts/**", "web-ext.config.ts", ".env*"] },
  manifest: ({ browser }) => ({
    name: "ExtDrop",
    description:
      "Local-first drag-and-drop collector for images, posts, links, videos, and quotes.",
    permissions: [
      "storage",
      "unlimitedStorage",
      "contextMenus",
      "declarativeNetRequestWithHostAccess",
      ...(browser === "firefox" ? [] : ["sidePanel"]),
    ],
    host_permissions: ["<all_urls>"],
    action: { default_title: "Open ExtDrop" },
    // AMO requires declaring data collection; everything stays on the device.
    ...(browser === "firefox" && {
      browser_specific_settings: { gecko: { data_collection_permissions: { required: ["none"] } } },
    }),
  }),
});
