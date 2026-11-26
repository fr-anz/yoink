import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  imports: false,
  vite: () => ({ plugins: [tailwindcss()] }),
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
  }),
});
