// Data model — field names mirror the old MySQL columns so the migration is 1:1.

export interface Post {
  _id: number;
  title: string;
  slug: string;
  category_id: number | null; // primary category
  additional_categories: number[];
  category_ids: number[]; // primary + additional (for fast queries)
  related_ids?: number[]; // "Related Novels" picked by hand in the editor (max 4, in order)
  facts?: StoredFactsDoc; // characters, setting… read from the description (schema.org)
  writer_id: number | null;
  series_id: number | null;
  season_number: number | null;
  description: string;
  image: string;
  read_online_url: string;
  pdf_size?: number; // bytes of the Drive PDF (filled automatically)
  episodes?: Episode[]; // novels published in episodes / parts
  /** "text" = episodes written on the site and read in our own text reader (no PDF, no download). */
  read_mode?: "file" | "text";
  /** PDF / links novels, optional (see lib/novelWords): read and download button texts, heading above the episode list */
  btn_read?: string;
  btn_download?: string;
  ep_heading?: string;
  download_url: string;
  file_size: string;
  file_type: string;
  pages: number | null;
  posted_date: Date;
  updated_at: Date;
  status: "active" | "draft";
  first_live_at?: Date; // first time the novel was published (older novels: posted_date)
  is_featured: boolean;
  meta_title: string;
  meta_description: string;
  views?: number;
  reads?: number;
  downloads?: number;
  /** A writer sent this novel from Writer Studio: it waits for an admin (status stays "draft"). */
  review?: "pending" | "rejected" | null;
  review_note?: string;
  submitted_at?: Date | null;
}

export interface EpisodeLink {
  url: string; // Google Drive (opens in our reader) or any website (nofollow)
  label?: string;
}

export interface Episode {
  title: string;
  links: EpisodeLink[];
}

/** One episode of a novel written on the site (read in the text reader). */
export interface Chapter {
  _id: number;
  post_id: number;
  order: number;
  title: string;
  body: string; // plain text: one paragraph per line, "***" = scene break, "## x" = heading
  words: number;
  /** "scheduled" goes live by itself at publish_at (see lib/chapters publishDue). */
  status: "published" | "draft" | "scheduled";
  publish_at?: Date | null;
  created_at: Date;
  updated_at: Date;
  published_at?: Date | null;
  reads?: number;
}

export type SocialKey = "facebook" | "instagram" | "youtube" | "tiktok" | "x" | "threads" | "telegram" | "whatsapp" | "pinterest" | "website";
export type WriterSocials = Partial<Record<SocialKey, string>>;

export interface Category {
  _id: number;
  name: string; // short name: icons, menus, breadcrumbs
  slug: string;
  /** Where the page lives: "" = /<slug>/, "category" or missing = /category/<slug>/ (see lib/urls.ts). */
  base?: string;
  h1?: string; // big heading at the top of the category page (empty = the name)
  description: string;
  image: string;
  meta_title: string;
  meta_description: string;
}

/** Facts read from the content for schema.org (see lib/entityFacts.ts). */
export interface StoredFactsDoc {
  data: Record<string, unknown>;
  hash: string;
  at: Date;
  model?: string;
  error?: string;
}

export interface Writer {
  _id: number;
  facts?: StoredFactsDoc;
  name: string;
  slug: string;
  /** Where the page lives: "" = /<slug>/, "tag" or missing = /tag/<slug>/ (see lib/urls.ts). */
  base?: string;
  bio: string;
  short_bio: string;
  profile_pic: string;
  socials?: WriterSocials; // the writer's own accounts (shown on the writer page, nofollow)
  meta_title: string;
  meta_description: string;
}

export interface Series {
  _id: number;
  name: string;
  slug: string;
  created_at: Date;
}

export interface Page {
  _id: number;
  title: string;
  slug: string;
  content: string;
  meta_title: string;
  meta_description: string;
  status: "publish" | "draft" | "trash";
  created_at: Date;
  updated_at: Date;
}

export interface Comment {
  _id: number;
  post_id: number;
  member_id: number | null;
  parent_id: number | null;
  name: string;
  email: string;
  ip_address: string;
  is_admin: boolean;
  message: string;
  status: "pending" | "approved";
  created_at: Date;
  /** Name of the person this reply answers (reply to a reply). */
  reply_to?: string | null;
  /** Id of the exact comment that was answered (the thread root is parent_id). */
  reply_to_id?: number | null;
  /** Hash of the normalised text: duplicate / copy-paste spam detection. */
  msg_hash?: string;
  /** Why the brain or the AI held this comment for review (admin only). */
  flag_reason?: string;
  spam_score?: number;
  /** Written from a writer account (the photo comes from the writer profile). */
  writer_id?: number | null;
  /** …on that writer's own novel: shown with a "Writer" label. */
  by_writer?: boolean;
  /** The novel's writer liked this comment. */
  writer_liked?: boolean;
  /** The novel's writer reported it to the admin. */
  reported?: boolean;
}

export interface Member {
  _id: number;
  google_id: string | null;
  name: string;
  username: string;
  email: string;
  phone: string | null;
  password_hash: string | null;
  profile_pic: string | null;
  bio: string | null;
  status: "active" | "suspended";
  created_at: Date;
  bookmarks?: Record<string, number>; // post_id -> page (synced from reader)
  /** Writer accounts only (made by an admin, never by sign-up): the writer profile this login manages. */
  writer_id?: number | null;
  created_by?: "self" | "admin";
  /** The admin gave a temporary password: the writer must set their own before anything else. */
  must_change_pw?: boolean;
  /** Bumped on password change, "log out everywhere" and pause: older logins stop working. */
  sess_v?: number;
  last_login?: Date | null;
  /** Writer logins: the password, locked with a key from AUTH_SECRET, for the main admin to read (see pwVault.ts). */
  pw_enc?: string | null;
}

/** What a writer did in Writer Studio (admin can read it on the writer page). */
export interface WriterLog {
  writer_id: number;
  member_id: number;
  action: string;
  post_id?: number | null;
  detail?: string;
  ip?: string;
  ua?: string;
  at: Date;
}

/** Writer Studio bell. */
export interface WriterNote {
  writer_id: number;
  kind: "comment" | "approved" | "rejected" | "cover_ok" | "cover_no" | "milestone";
  text: string;
  link: string;
  read: boolean;
  at: Date;
  /** once-only notes (milestones) */
  key?: string;
}

/** A writer asked for a new cover on a live novel; an admin approves or rejects it. */
export interface CoverRequest {
  _id: number;
  post_id: number;
  writer_id: number;
  image: string;
  status: "pending" | "approved" | "rejected";
  note?: string;
  created_at: Date;
  decided_at?: Date | null;
}

/** Views / reads of one novel on one day (Pakistan time), for the writer's charts. */
export interface PostDaily {
  _id: string; // "<post_id>:<YYYY-MM-DD>"
  post_id: number;
  writer_id: number | null;
  day: string;
  views: number;
  reads: number;
  /** where readers came from */
  src?: Partial<Record<"google" | "whatsapp" | "facebook" | "direct" | "site" | "other", number>>;
  /** reads by hour of day ("0".."23", Pakistan time) */
  h?: Record<string, number>;
}

export interface ContactQuery {
  _id: number;
  name: string;
  email: string;
  subject: string;
  message: string;
  ip_address: string;
  status: "new" | "read" | "archived";
  created_at: Date;
  /** "publish" = a writer asking to publish a novel (contact page form) */
  kind?: "publish";
  phone?: string;
  pen_name?: string;
}

export interface Media {
  _id: number;
  filename: string;
  original_name: string;
  path: string;
  alt_text: string;
  caption: string;
  description: string;
  title?: string; // image title (AI)
  ai_at?: Date; // when the AI wrote the text
  ai_model?: string;
  ai_error?: string; // last AI failure, "" when fine
  ai_pending?: boolean; // waiting for the background AI job
  ai_hint?: string; // what the uploader said it is for (e.g. "Cover image: <novel>")
  ai_ctx?: boolean; // the AI knew where the image is used (novel, writer, category)
  mime: string;
  filesize: number;
  width: number;
  height: number;
  created_at: Date;
}

export interface MenuItem {
  _id: number;
  label: string;
  url: string;
  parent_id: number | null;
  sort_order: number;
}

export interface Redirect {
  _id: number;
  from: string; // path, e.g. /old-novel/
  to: string;
  code: 301 | 302;
  hits: number;
  created_at: Date;
}

/** Old WordPress upload → the same picture on this site (301 from /wp-content/uploads/…). */
export interface WpImage {
  _id: string; // original upload path, lower-case, e.g. "/wp-content/uploads/2025/05/baab-e-dehar.jpg"
  to: string; // e.g. "/images/xyz/baab-e-dehar-novel-by-x.webp"
}

export interface AdminUser {
  _id: number;
  username: string;
  email: string;
  password: string;
  bio: string;
  profile_pic: string;
  role: "main_admin" | "author";
  created_at: Date;
}

export interface ReadingProgress {
  member_id: number;
  post_id: number;
  page: number;
  total: number;
  scroll: number;
  zoom: number;
  bookmark: number | null;
  updated_at: Date;
}

export interface Banner {
  img: string;
  link?: string;
  w?: number;
  h?: number;
}

export interface Settings {
  _id: number;
  site_name: string;
  tagline: string;
  site_logo: string;
  site_favicon: string;
  homepage_featured_image: string;
  contact_email: string;
  contact_phone: string;
  contact_whatsapp: string;
  facebook_url: string;
  instagram_url: string;
  tiktok_url: string;
  youtube_url: string;
  seo_description: string;
  seo_keywords: string;
  homepage_title: string;
  homepage_description: string;
  permalink_structure: string;
  maintenance_mode: boolean;
  google_analytics: string;
  search_console: string;
  larapush_code: string;
  theme_primary: string;
  theme_secondary: string;
  theme_hover: string;
  footer_col1: string;
  footer_col2: string;
  footer_col3: string;
  logo_width_desktop: string;
  logo_width_mobile: string;
  about_page_title: string;
  about_page_subtitle: string;
  about_meta_title: string;
  about_meta_description: string;
  about_page_content: string;
  contact_page_title: string;
  contact_page_subtitle: string;
  contact_meta_title: string;
  contact_meta_description: string;
  contact_page_content: string;
  homepage_content_title: string;
  homepage_content: string;
  banner_mobile: Banner[];
  banner_desktop: Banner[];
  homepage_famous_ids: number[];
  homepage_famous_title: string;
  categories_page_title: string;
  categories_page_subtitle: string;
  categories_meta_title: string;
  categories_meta_description: string;
  categories_page_content: string;

  // ── CMS settings (all optional: DEFAULT_SETTINGS fills them) ──
  announcement_enabled?: boolean;
  announcement_text?: string;
  announcement_link?: string;
  announcement_bg?: string;
  announcement_color?: string;
  maintenance_message?: string;

  seo_title_sep?: string;
  seo_tpl_novel?: string;
  seo_tpl_category?: string;
  seo_tpl_writer?: string;
  seo_tpl_page?: string;
  image_ai_enabled?: boolean; // AI alt/caption/description for every uploaded image
  image_ai_model?: string; // OpenAI vision model (cheap: gpt-4o-mini)
  twitter_handle?: string;
  noindex_search?: boolean;
  robots_extra?: string;
  google_verification?: string;
  bing_verification?: string;
  yandex_verification?: string;
  pinterest_verification?: string;
  facebook_domain_verification?: string;

  whatsapp_channel_url?: string;
  twitter_url?: string;
  pinterest_url?: string;
  telegram_url?: string;

  google_api_key?: string;
  reader_preload?: boolean;
  download_enabled?: boolean;
  comments_enabled?: boolean;

  custom_head_code?: string;
  custom_footer_code?: string;
  custom_css?: string;

  ads_enabled?: boolean;
  ads_auto_ads?: boolean;
  ads_client?: string;
  ads_slot?: string;
  ads_archive_every?: number;
  ads_show_label?: boolean;
  ads_layout?: string;
  ads_txt_extra?: string;
}

/** Light card shape used by grids. */
export interface PostCard {
  id: number;
  title: string;
  slug: string;
  image: string;
  writer_name: string;
}
