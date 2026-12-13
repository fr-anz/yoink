export const ITEM_TYPES = ["image", "post", "link", "video", "quote"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export type PostPlatform =
  | "x"
  | "reddit"
  | "bluesky"
  | "instagram"
  | "threads"
  | "linkedin"
  | "hn"
  | "other";

export type VideoPlatform = "youtube" | "vimeo" | "tiktok" | "twitch" | "loom" | "other";

export interface PdfLocation {
  pageNumber?: number;
  /** In a selectable web viewer, UTF-16 offset within the first page, excluding whitespace. */
  textOffset?: number;
}

export interface SavedItem {
  id: string;
  type: ItemType;
  typeOverriddenByUser?: boolean;

  title: string;
  description?: string;
  userNotes?: string;
  url?: string;
  sourcePageUrl?: string;
  sourcePageTitle?: string;
  domain?: string;

  categoryIds: string[];
  isPinned: boolean;
  deletedAt?: number | null;

  primaryMediaHash?: string;
  thumbnailHash?: string;
  faviconHash?: string;

  imageMeta?: {
    width: number;
    height: number;
    mimeType: string;
    sizeBytes: number;
    altText?: string;
  };

  postMeta?: {
    platform: PostPlatform;
    authorName?: string;
    authorHandle?: string;
    authorAvatarHash?: string;
    bodyText: string;
    publishedAt?: number;
    attachmentHashes: string[];
  };

  videoMeta?: {
    platform: VideoPlatform;
    channelName?: string;
    timestampSeconds?: number;
  };

  quoteMeta?: {
    text: string;
    textFragmentUrl?: string;
    pdf?: PdfLocation;
  };

  createdAt: number;
  updatedAt: number;
}

export interface MediaBlob {
  hash: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  refCount: number;
  createdAt: number;
}

export type CategoryLayout = "masonry" | "grid" | "list";

export interface AutoFilterRuleGroup {
  match: "all" | "any";
  conditions: Array<{
    field: "type" | "domain" | "url" | "title" | "text" | "platform";
    operator: "equals" | "contains" | "startsWith" | "regex";
    value: string;
  }>;
}

export interface UserCategory {
  id: string;
  name: string;
  icon: string;
  color: string;
  defaultLayout: CategoryLayout;
  pinnedToDropDock: boolean;
  sortOrder: number;
  rules?: AutoFilterRuleGroup;
  createdAt: number;
}

/** Category fields cached in `chrome.storage.local` so the dock renders without IndexedDB. */
export type DockCategory = Pick<UserCategory, "id" | "name" | "icon" | "color">;

export type DockSize = "small" | "medium" | "large";

export interface AppSettings {
  dock: {
    enabled: boolean;
    edge: "right" | "left" | "bottom";
    activation: "drag" | "alt";
    size: DockSize;
  };
  /** Hostnames where the floating dock never appears (subdomains included). */
  blocklist: string[];
  theme: "system" | "light" | "dark";
  hiddenTypes: ItemType[];
  pinnedDockCategories: DockCategory[];
  /**
   * Most bytes saved items and their media may use, or `null` for no limit. At the limit,
   * saves that would store new images are refused (see `lib/usage.ts`).
   */
  storageLimitBytes: number | null;
}

export type CaptureSource = "dock" | "sidepanel" | "contextMenu" | "paste";

/** A social post read from the live DOM around the dragged / right-clicked node. */
export interface ExtractedPost {
  platform: PostPlatform;
  permalink?: string;
  /** Headline posts (Reddit, HN) have a title separate from the body. */
  title?: string;
  authorName?: string;
  authorHandle?: string;
  avatarUrl?: string;
  bodyText: string;
  publishedAt?: number;
  /** Attached images, highest resolution available; downloaded locally on save. */
  imageUrls: string[];
}

/** Video details read from the live DOM (channel, title) and the URL (timestamp, thumbnail). */
export interface ExtractedVideo {
  platform: VideoPlatform;
  title?: string;
  channelName?: string;
  timestampSeconds?: number;
  thumbnailUrl?: string;
}

/**
 * Everything known about a capture before classification. Must stay
 * JSON-serializable: it crosses `runtime.sendMessage` and `storage.session`.
 */
export interface CapturePayload {
  source: CaptureSource;
  /** Highest-resolution image URL (`currentSrc` / largest `srcset` candidate). */
  imageUrl?: string;
  imageAlt?: string;
  /**
   * Image bytes already read in page context or from an OS file: a `data:` URL,
   * or a `blob:` URL when captured in the same extension page that created it.
   */
  imageDataUrl?: string;
  /** File name of an OS-dropped or pasted file. */
  fileName?: string;
  /** Dragged link, or the `href` enclosing a dragged image. */
  linkUrl?: string;
  linkText?: string;
  /** Selected text. */
  text?: string;
  pageUrl?: string;
  pdf?: PdfLocation;
  pageTitle?: string;
  /** Drop target category from the dock or context menu. */
  targetCategoryId?: string;
  /** Live-DOM post around the dragged node (supported platforms only). */
  post?: ExtractedPost;
  /** Live-DOM video details for a dragged video link or a video page. */
  video?: ExtractedVideo;
}

export type CaptureResult =
  | {
      status: "saved";
      item: SavedItem;
      /** Names of categories the item was auto-filed into by rules. */
      autoCategories?: string[];
      /** Share of the storage limit now used, set once it passes the warning level. */
      storageWarning?: number;
    }
  | { status: "duplicate"; item: SavedItem }
  | { status: "error"; error: string };
