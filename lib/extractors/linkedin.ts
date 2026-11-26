import { absUrl, imageUrls, lineText, readableText } from "./dom";
import type { ExtractedPost } from "../../types/vault";

/** LinkedIn feed updates: `data-urn="urn:li:activity:<id>"` gives a stable permalink. */
export function extractLinkedIn(el: Element, pageUrl: string): ExtractedPost | undefined {
  const update = el.closest('[data-urn^="urn:li:activity:"], .feed-shared-update-v2');
  if (!update) return undefined;
  const urn =
    update.getAttribute("data-urn") ??
    update.querySelector('[data-urn^="urn:li:activity:"]')?.getAttribute("data-urn");
  const actor = update.querySelector(".update-components-actor__title, .feed-shared-actor__title");
  const authorName =
    lineText(actor?.querySelector('[aria-hidden="true"]') ?? null) ?? lineText(actor);
  const avatar = update.querySelector(".update-components-actor img, .feed-shared-actor img");
  return {
    platform: "linkedin",
    permalink: urn ? `https://www.linkedin.com/feed/update/${urn}/` : undefined,
    authorName,
    avatarUrl: avatar ? absUrl(avatar.getAttribute("src"), pageUrl) : undefined,
    bodyText: readableText(
      update.querySelector(".update-components-text, .feed-shared-inline-show-more-text"),
    ),
    imageUrls: imageUrls(
      update.querySelectorAll(".update-components-image img, .feed-shared-image img"),
    ),
  };
}
