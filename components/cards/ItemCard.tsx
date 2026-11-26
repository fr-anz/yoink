import type { SavedItem } from "../../types/vault";
import type { CardContext } from "./CardActions";
import { ImageCard } from "./ImageCard";
import { LinkCard } from "./LinkCard";
import { PostCard } from "./PostCard";
import { QuoteCard } from "./QuoteCard";

/** The native card for an item's type (Masonry and Grid layouts). */
export function ItemCard({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  switch (item.type) {
    case "image":
      return <ImageCard item={item} ctx={ctx} />;
    case "post":
      return <PostCard item={item} ctx={ctx} />;
    case "quote":
      return <QuoteCard item={item} ctx={ctx} />;
    default:
      return <LinkCard item={item} ctx={ctx} />;
  }
}
