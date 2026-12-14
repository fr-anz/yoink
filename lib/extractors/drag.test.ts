import { expect, test } from "bun:test";
import { Window } from "happy-dom";

import { dragSource, payloadFromDragTarget, pickLargestFromSrcset } from "./drag";

const base = "https://site.com/page";

function linkedImage() {
  const doc = new Window({ url: "https://en.wikipedia.org/wiki/Dog" })
    .document as unknown as Document;
  doc.body.innerHTML = `
    <a href="/wiki/File:Dog.jpg"><img src="https://upload.wikimedia.org/dog.jpg" alt="A dog"> <span>Caption</span></a>
    <div draggable="true"><img src="https://site.com/card.jpg"></div>`;
  const [link] = doc.getElementsByTagName("a");
  const [img, cardImg] = doc.getElementsByTagName("img");
  return { doc, link: link!, img: img!, cardImg: cardImg! };
}

// Firefox fires dragstart on the link around a dragged image; Chrome fires it on the image.
test("a press on an image inside the dragged link saves the image", () => {
  const { doc, link, img } = linkedImage();
  expect(payloadFromDragTarget(dragSource(link, img), doc)?.payload).toMatchObject({
    imageUrl: "https://upload.wikimedia.org/dog.jpg",
    imageAlt: "A dog",
    linkUrl: "https://en.wikipedia.org/wiki/File:Dog.jpg",
  });
});

test("a press on the link's text still saves the link", () => {
  const { doc, link } = linkedImage();
  const caption = link.getElementsByTagName("span")[0]!;
  const payload = payloadFromDragTarget(dragSource(link, caption.firstChild), doc)?.payload;
  expect(payload?.imageUrl).toBeUndefined();
  expect(payload?.linkUrl).toBe("https://en.wikipedia.org/wiki/File:Dog.jpg");
});

test("an image inside a page's own draggable is left alone", () => {
  const { cardImg } = linkedImage();
  const card = cardImg.parentElement!;
  expect(dragSource(card, cardImg)).toBe(card);
});

test("picks the widest w-descriptor candidate", () => {
  expect(pickLargestFromSrcset("/s.jpg 320w, /m.jpg 800w, /l.jpg 1600w", base)).toBe(
    "https://site.com/l.jpg",
  );
});

test("picks the highest density x-descriptor candidate", () => {
  expect(pickLargestFromSrcset("a.jpg, b.jpg 2x, c.jpg 1.5x", base)).toBe("https://site.com/b.jpg");
});

test("keeps commas inside candidate URLs", () => {
  expect(
    pickLargestFromSrcset(
      "https://cdn.com/f_auto,w_200/x.jpg 200w, https://cdn.com/f_auto,w_900/x.jpg 900w",
      base,
    ),
  ).toBe("https://cdn.com/f_auto,w_900/x.jpg");
});

test("returns undefined for an empty srcset", () => {
  expect(pickLargestFromSrcset("", base)).toBeUndefined();
});
