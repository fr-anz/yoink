import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { pdfSelection, pdfSource, passageRange, pdfText } from "./pdf";
import { buildTextFragmentUrl } from "./quote";
import { classify } from "../classifier/classify";
import { parseSourceUrl } from "../classifier/url";

test("PDF sources prefer embedded frames and recover missing page fragments from a matching tab", () => {
  expect(pdfSource(["https://a.com/doc.PDF?x=2#page=5&zoom=200", "https://b.org/"])).toMatchObject({
    pdf: { pageNumber: 5 },
  });
  expect(
    pdfSource([
      "chrome-extension://viewer",
      "https://a.com/doc.pdf",
      "https://a.com/doc.pdf#page=8",
    ])?.pdf.pageNumber,
  ).toBe(8);
  expect(pdfSource(["https://a.com/web/viewer.html?file=report"])).toBeDefined();
  expect(pdfSource(["https://a.com/download"], "Report.pdf")).toBeDefined();
  expect(pdfSource(["https://a.com/file.pdf.html"])).toBeUndefined();
  expect(pdfSource(["https://a.com/file.pdf#page=-2"])?.pdf.pageNumber).toBeUndefined();
  expect(pdfText("  mul\u00ad\ntiple\r\n  lines\u00a0")).toBe("multiple lines");
});

test("page-aware links replace stale directives and preserve escaped terms and signed query strings", () => {
  expect(
    buildTextFragmentUrl("https://a.org/doc.pdf?token=a%20b#page=3:~:text=old", "x-y, z"),
  ).toBe("https://a.org/doc.pdf?token=a%20b#page=3:~:text=x%2Dy%2C%20z");
  expect(
    classify({ source: "contextMenu", text: "one   line", pageUrl: "file:///tmp/Book.pdf#page=4" })
      ?.quoteMeta,
  ).toMatchObject({
    pdf: { pageNumber: 4 },
    text: "one line",
    textFragmentUrl: "file:///tmp/Book.pdf#page=4:~:text=one%20line",
  });
});

test.each([
  "javascript:alert(1)",
  "vbscript:foo",
  "data:text/html,hi",
  "blob:https://a.com/file.pdf",
  "file:///etc/passwd",
  "file://remote/file.pdf",
  "file:////share/doc.pdf",
  "file:///%2Fshare/doc.pdf",
])("source opening and fragment building reject %s", (value) => {
  expect(parseSourceUrl(value)).toBeUndefined();
  expect(buildTextFragmentUrl(value, "danger")).toBeUndefined();
});

test("PDF.js reads the selection's first page, even when the URL and last page differ", () => {
  const doc = new Window({ url: "https://ex.org/read#page=1" }).document as unknown as Document;
  doc.title = "Book";
  doc.body.innerHTML =
    '<div class="page" data-page-number="3"><div class="textLayer"><span>Some text</span><span> across spans</span></div></div><div class="page" data-page-number="4"><div class="textLayer">next</div></div>';
  const layer = doc.querySelector(".textLayer")!;
  const range = passageRange(layer, "text across")!;
  expect(range.toString()).toBe("text across");
  expect(passageRange(layer, "absent")).toBeUndefined();
  range.setEnd(doc.querySelectorAll(".textLayer")[1]!.firstChild!, 3);
  doc.getSelection()!.addRange(range);
  expect(pdfSelection(doc)).toMatchObject({
    pageTitle: "Book",
    pdf: { pageNumber: 3, textOffset: 4 },
    text: "text across spansnex",
  });
  expect(passageRange(layer, "text across spans nex", 4)?.toString()).toBe("text across spansnex");
  doc.getSelection()!.removeAllRanges();
  expect(pdfSelection(doc)).toBeUndefined();
});

test("the saved offset disambiguates repeated words on the same page", () => {
  const doc = new Window({ url: "https://ex.org/read" }).document as unknown as Document;
  doc.body.innerHTML =
    '<div class="page" data-page-number="1"><div class="textLayer"><span>Again </span><span>Again</span></div></div>';
  const layer = doc.querySelector(".textLayer")!;
  const range = doc.createRange();
  range.selectNodeContents(layer.lastElementChild!);
  doc.getSelection()!.addRange(range);
  const location = pdfSelection(doc)?.pdf;
  expect(location?.textOffset).toBe(5);
  expect(passageRange(layer, "Again", location?.textOffset)?.startContainer).toBe(
    layer.lastElementChild!.firstChild!,
  );
});
