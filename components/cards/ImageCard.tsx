import { useBlob } from "../../hooks/useBlobUrl";
import { croppedTall, displayTitle, imageRatio } from "../../lib/display";
import type { SavedItem } from "../../types/vault";
import { Image as ImageIcon } from "../icons";
import { CardShell, type CardContext } from "./CardActions";

/**
 * Frameless image: the picture is the card. Title and source only appear on
 * hover, over the image. `data-hero` marks the element the viewer grows from.
 * SVGs render through `<img>`, so scripts never run. Extreme shapes are cropped
 * (`imageRatio`); very tall ones from the top, where screenshots start.
 */
export function ImageCard({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  const { url: src, missing } = useBlob(item.thumbnailHash ?? item.primaryMediaHash);
  return (
    <CardShell item={item} ctx={ctx} className="overflow-hidden rounded-2xl bg-tray">
      <div
        className="flex items-center justify-center"
        style={{ aspectRatio: `1 / ${imageRatio(item.imageMeta)}` }}
      >
        {src ? (
          <img
            decoding="async"
            src={src}
            alt={item.imageMeta?.altText ?? ""}
            draggable={false}
            data-hero
            className={`h-full w-full object-cover ${croppedTall(item.imageMeta) ? "object-top" : ""}`}
          />
        ) : missing ? (
          <ImageIcon size={22} className="text-ink-3" aria-label="Image missing" />
        ) : null}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 translate-y-1 bg-gradient-to-t from-black/65 via-black/25 to-transparent px-3 pt-8 pb-2.5 opacity-0 transition-[opacity,transform] duration-200 ease-out-soft group-hover:translate-y-0 group-hover:opacity-100">
        <p dir="auto" className="truncate text-xs font-medium text-white">
          {displayTitle(item)}
        </p>
        {item.domain && <p className="truncate text-2xs text-white/70">{item.domain}</p>}
      </div>
    </CardShell>
  );
}
