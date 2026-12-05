import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  imports: false,
  vite: () => ({ plugins: [tailwindcss()] }),
  // The AMO sources zip must not ship gitignored, machine-local files (test screenshots, backups).
  zip: { excludeSources: ["e2e/artifacts/**", "web-ext.config.ts", ".env*"] },
  manifest: ({ browser }) => ({
    name: "yoink!",
    description:
      "A place for the good bits. Collect images, links and snippets as you browse, stored on your device.",
    permissions: [
      "storage",
      "unlimitedStorage",
      "contextMenus",
      "declarativeNetRequestWithHostAccess",
      ...(browser === "firefox" ? [] : ["sidePanel"]),
    ],
    host_permissions: ["<all_urls>"],
    action: { default_title: "Open yoink!" },
    // AMO requires an add-on ID and a data collection declaration; everything stays on the device.
    ...(browser === "firefox" && {
      browser_specific_settings: {
        gecko: {
          // Permanent once published on AMO: never change it.
          id: "yoink@fr-anz.github.io",
          data_collection_permissions: { required: ["none"] },
        },
      },
    }),
  }),
});
