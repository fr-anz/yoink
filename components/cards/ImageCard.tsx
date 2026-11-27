import { useBlobUrl } from "../../hooks/useBlobUrl";
import type { SavedItem } from "../../types/vault";
import { CardShell, type CardContext } from "./CardActions";

/** Image aspect ratio (height / width), defaulting to square when unknown. */
export const imageRatio = (item: SavedItem) => {
  const { width = 0, height = 0 } = item.imageMeta ?? {};
  return width && height ? height / width : 1;
};

/**
 * Frameless image: the picture is the card. Title and source only appear on
 * hover, over the image. `data-hero` marks the element the viewer grows from.
 * SVGs render through `<img>`, so scripts never run.
 */
export function ImageCard({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  const src = useBlobUrl(item.thumbnailHash ?? item.primaryMediaHash);
  return (
    <CardShell item={item} ctx={ctx} className="overflow-hidden rounded-2xl bg-tray">
      <div style={{ aspectRatio: `1 / ${imageRatio(item)}` }}>
        {src && (
          <img
            decoding="async"
            src={src}
            alt={item.imageMeta?.altText ?? ""}
            draggable={false}
            data-hero
            className="h-full w-full object-cover"
          />
        )}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 translate-y-1 bg-gradient-to-t from-black/65 via-black/25 to-transparent px-3 pt-8 pb-2.5 opacity-0 transition-[opacity,transform] duration-200 ease-out-soft group-hover:translate-y-0 group-hover:opacity-100">
        <p className="truncate text-xs font-medium text-white">{item.title}</p>
        {item.domain && <p className="truncate text-[11px] text-white/70">{item.domain}</p>}
      </div>
    </CardShell>
  );
}
