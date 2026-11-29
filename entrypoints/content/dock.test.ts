import { beforeEach, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { fakeBrowser } from "wxt/testing/fake-browser";

import { createDock } from "./dock";
import { DEFAULT_SETTINGS, updateSettings } from "../../lib/settings";

beforeEach(() => fakeBrowser.reset());

function mount(url = "https://example.com/page") {
  const win = new Window({ url });
  const doc = win.document as unknown as Document;
  const host = doc.createElement("div");
  const container = doc.createElement("div");
  doc.body.append(host, container);
  const dock = createDock(container, host, win as unknown as typeof window);
  const $ = <T extends Element = HTMLElement>(sel: string) => container.querySelector<T>(sel);
  const $$ = (sel: string) => [...container.querySelectorAll<HTMLElement>(sel)];
  return { win, doc, dock, container, $, $$ };
}

const tick = () => new Promise((r) => setTimeout(r, 10));

test("renders Quick Save plus pinned categories and follows settings live", async () => {
  await updateSettings({ theme: "dark", dock: { ...DEFAULT_SETTINGS.dock, edge: "left" } });
  const { $, $$, dock } = mount();
  await tick();
  expect($(".root")?.dataset.theme).toBe("dark");
  expect($(".dock")?.className).toBe("dock dock--left");
  expect($(".dock")?.dataset.size).toBe("medium");
  expect($$("[data-slot]").map((s) => s.dataset.slot)).toEqual(["quick"]);
  expect($(".dock")?.dataset.open).toBe("false");

  await updateSettings({
    pinnedDockCategories: [
      { id: "c1", name: "Design", icon: "🎨", color: "rgb(255, 0, 0)" },
      // Category names are user input: they must render as text, never markup.
      { id: "c2", name: '<img src=x onerror="alert(1)">', icon: "", color: "" },
    ],
  });
  await tick();
  const slots = $$("[data-slot]");
  expect(slots.map((s) => s.dataset.slot)).toEqual(["quick", "c1", "c2"]);
  expect(slots[1]?.querySelector(".slot__icon")?.textContent).toBe("🎨");
  expect(slots[1]?.style.getPropertyValue("--slot-color")).toBe("rgb(255, 0, 0)");
  expect(slots[2]?.querySelector(".slot__label")?.textContent).toBe(
    '<img src=x onerror="alert(1)">',
  );
  expect(slots[2]?.querySelector("img")).toBeNull();
  expect(slots[2]?.querySelector(".slot__icon svg")).not.toBeNull();

  await updateSettings({ dock: { ...DEFAULT_SETTINGS.dock, size: "small" } });
  await tick();
  expect($(".dock")?.dataset.size).toBe("small");
  dock.destroy();
});

test("toasts show Undo for fresh saves and can be dismissed", async () => {
  const { dock, $ } = mount();
  const item = { id: "a", type: "image", title: "x" } as never;
  dock.pushToast({ status: "saved", item });
  expect($(".toast")?.className).toBe("toast toast--ok");
  expect($(".toast__text")?.textContent).toBe("Saved to Images");
  expect($(".toast__action")?.textContent).toContain("Undo");
  expect($(".toast__icon svg")).not.toBeNull();

  dock.pushToast({ status: "duplicate", item });
  expect($(".toast__text")?.textContent).toBe("Already saved in Images");
  expect($(".toast__action")).toBeNull();
  // A new notice reuses the node instead of rebuilding it.
  const node = $(".toast");
  dock.pushToast({ status: "saved", item });
  expect($(".toast")).toBe(node);
  $<HTMLButtonElement>(".toast__close")?.click();
  expect($(".toast")?.dataset.leaving).toBe("true");
  await new Promise((r) => setTimeout(r, 250));
  expect($(".toast")).toBeNull();
  dock.destroy();
});

test("the slot that takes a drop settles before the dock leaves", async () => {
  const { win, dock, $, $$ } = mount();
  // A file dragged in from the desktop opens the dock (no page element needed).
  const fileDrag = (type: string) => {
    const e = new win.DragEvent(type, { bubbles: true, composed: true });
    Object.defineProperty(e, "dataTransfer", {
      value: { types: ["Files"], files: [], getData: () => "" },
    });
    return e as unknown as Event;
  };
  win.document.body.dispatchEvent(fileDrag("dragenter") as never);
  expect($(".dock")?.dataset.open).toBe("true");

  const [quick] = $$(".slot");
  quick?.dispatchEvent(fileDrag("drop"));
  // The window's own drop listener ran too; the dock stays while the slot settles.
  expect(quick?.dataset.accepted).toBe("true");
  expect($(".dock")?.dataset.open).toBe("true");
  await new Promise((r) => setTimeout(r, 220));
  expect(quick?.dataset.accepted).toBeUndefined();
  expect($(".dock")?.dataset.open).toBe("false");
  dock.destroy();
});

test("destroy removes the dock and stops reacting to settings", async () => {
  const { dock, container } = mount();
  dock.destroy();
  expect(container.children).toHaveLength(0);
  await updateSettings({ theme: "dark" });
  await tick();
  expect(container.children).toHaveLength(0);
});

test("hover previews let presses through so their link drags natively; players keep theirs", async () => {
  const { win, doc, dock } = mount("https://www.youtube.com/");
  await tick();
  doc.body.insertAdjacentHTML(
    "beforeend",
    `<a href="/watch?v=nYxC9j1Bnrw"><div id="player"><video id="preview"></video></div></a>
     <div id="movie_player"><video id="main"></video></div>
     <a href="/watch?v=dQw4w9WgXcQ" draggable="false"><video id="locked"></video></a>`,
  );
  const hover = (id: string) => {
    const video = doc.getElementById(id)!;
    video.dispatchEvent(new win.PointerEvent("pointerover", { bubbles: true }) as unknown as Event);
    return video.style.pointerEvents;
  };
  expect(hover("preview")).toBe("none");
  expect(hover("main")).toBe("");
  // Its link cannot drag: the press stays on the video for the pointer drag.
  expect(hover("locked")).toBe("");

  // Alt blocks native link drags: the preview takes presses again for the pointer drag.
  const preview = doc.getElementById("preview")!;
  const key = (type: string) => win.dispatchEvent(new win.KeyboardEvent(type, { key: "Alt" }));
  key("keydown");
  expect(preview.style.pointerEvents).toBe("");
  key("keyup");
  expect(preview.style.pointerEvents).toBe("none");
  key("keydown");
  win.dispatchEvent(new win.Event("blur"));
  expect(preview.style.pointerEvents).toBe("none");
  dock.destroy();
  expect(doc.getElementById("preview")!.style.pointerEvents).toBe("");
});
