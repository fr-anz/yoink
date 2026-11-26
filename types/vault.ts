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

export interface AppSettings {
  dock: {
    enabled: boolean;
    edge: "right" | "left" | "bottom";
    activation: "drag" | "alt";
  };
  /** Hostnames where the floating dock never appears (subdomains included). */
  blocklist: string[];
  theme: "system" | "light" | "dark";
  hiddenTypes: ItemType[];
  pinnedDockCategories: DockCategory[];
}

export type CaptureSource = "dock" | "sidepanel" | "contextMenu" | "paste";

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
  pageTitle?: string;
  /** Drop target category from the dock or context menu. */
  targetCategoryId?: string;
}

export type CaptureResult =
  | { status: "saved"; item: SavedItem }
  | { status: "duplicate"; item: SavedItem }
  | { status: "error"; error: string };
