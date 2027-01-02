import Link from "next/link";
import { getImageText, htmlImagePaths, withImageText, type CommentView, type NovelDetail } from "@/lib/data";
import { preconnect } from "react-dom";
import { getSettings, siteUrl } from "@/lib/settings";
import { bookSchema, breadcrumb } from "@/lib/seo";
import { cleanDescription, coverSrcSet, extractDriveId, farHeight, mediaUrl, normalizeHeadings, outsideLink, placeholderCover, thumbUrl } from "@/lib/utils";
import { avatarColor, initial, shortCat } from "@/lib/xyzText";
import { BackBtn, ShareBtn } from "../xyz/NovelBits";
import SiteLogo from "../xyz/SiteLogo";
import JsonLd from "../JsonLd";
import Ico from "../Icons";
import Comments from "./Comments";
import { DownloadButton, EpisodeList, NovelTracker, ReadButton } from "./NovelClient";
import SaveButton from "./SaveButton";
import { TextReading } from "./TextEpisodes";
import { DEFAULT_WORDS } from "@/lib/novelWords";
import BookCard from "../site/BookCard";
import { AdZone } from "../ads/AdSlot";
import { categoryPath, novelPath, writerPath } from "@/lib/urls";

const fmtDate = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });

export default async function NovelView({ novel: n, comments }: { novel: NovelDetail; comments: CommentView[] }) {
  const base = siteUrl();
  const s = await getSettings();
  const url = `${base}${novelPath(n.slug)}`;
  // "text" novels: episodes written on the site, read in our own reader (no Drive, no download)
  const text = n.read_mode === "text";
  // scheduled episodes count once their time has passed (the browser re-checks on its own clock)
  const asOf = Date.now();
  const liveChapters = n.chapters.filter((c) => !c.soon || +new Date(c.at) <= asOf);
  const readId = text ? null : extractDriveId(n.read_online_url);
  const dl = { apiKey: s.google_api_key || "", size: n.pdf_size || 0, site: s.site_name };
  if (readId) {
    // open the connections to Google's viewer in the page's first bytes (before any JS runs)
    preconnect("https://drive.google.com");
    preconnect("https://www.gstatic.com", { crossOrigin: "anonymous" });
    preconnect("https://drive.google.com", { crossOrigin: "use-credentials" });
  }
  const dlId = text ? null : extractDriveId(n.download_url);
  // outside links: say honestly where they go (a WhatsApp channel or a YouTube playlist is not a PDF)
  const readOut = !text && !readId && n.read_online_url ? outsideLink(n.read_online_url) : null;
  const dlOut = !text && !dlId && n.download_url ? outsideLink(n.download_url) : null;
  // a "download" that is not a file is hidden; if it goes to the same page as "read", show one button only
  const showDl = !text && !!n.download_url && s.download_enabled !== false && (dlId ? true : dlOut?.kind === "file" || (!!dlOut && n.download_url !== n.read_online_url && !readOut));
  const cover = n.image ? thumbUrl(n.image, 400) : placeholderCover(n.title);
  const imgText = await getImageText([n.image, n.writer?.profile_pic || "", ...htmlImagePaths(n.description)]);
  const coverText = imgText[n.image] || null;
  const writerText = n.writer?.profile_pic ? imgText[n.writer.profile_pic] || null : null;
  const hasSeries = n.series && n.seasons.length > 1;
  const updated = n.updated_at.slice(0, 10) > n.posted_date.slice(0, 10);
  const count = text ? liveChapters.length : n.episodes.length;
  const facts = text
    ? [liveChapters.length ? `${liveChapters.length} episodes` : "Episodes coming soon"]
    : [n.file_type || (n.download_url || n.read_online_url ? "PDF" : ""), n.pages ? `${n.pages} pages` : "", count > 1 ? `${count} parts` : ""].filter(Boolean);

  return (
    <>
      <JsonLd data={bookSchema(base, { ...n, writer: n.writer, facts: n.facts, episodes: text ? liveChapters : n.episodes }, coverText)} />
      <JsonLd data={breadcrumb(base, [...(n.category ? [{ name: n.category.name, path: categoryPath(n.category) }] : []), { name: n.title, path: novelPath(n.slug) }])} />
      {hasSeries ? (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "ItemList",
            name: `${n.series!.name} — Seasons`,
            itemListOrder: "https://schema.org/ItemListOrderAscending",
            numberOfItems: n.seasons.length,
            itemListElement: n.seasons.map((x, i) => ({ "@type": "ListItem", position: i + 1, url: `${base}${novelPath(x.slug)}`, name: x.title })),
          }}
        />
      ) : null}
      <NovelTracker id={n.id} catId={n.category?.id || 0} />

      <article className="nv">
        <div className="nv-top">
          <div className="xa-side">
            <BackBtn />
          </div>
          <SiteLogo name={s.site_name || "Kitab Nagri"} logo={s.site_logo} />
          <div className="xa-side xa-end">
            <ShareBtn title={n.title} url={url} />
            <SaveButton card={{ id: n.id, title: n.title, slug: n.slug, image: n.image, writer_name: n.writer?.name || "" }} />
          </div>
        </div>
        <header className="nv-head">
          <div className="nv-cv">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cover} srcSet={n.image ? coverSrcSet(n.image) : undefined} sizes="(min-width: 1024px) 220px, 120px" alt={coverText?.alt || `${n.title} novel cover`} title={coverText?.title || undefined} fetchPriority="high" loading="eager" decoding="async" width={220} height={220} />
          </div>
          <div className="nv-info">
            <h1 className="nv-t xs">{n.title}</h1>
            {n.writer ? (
              <p className="nv-by">
                by <Link prefetch={false} href={writerPath(n.writer)}>{n.writer.name}</Link>
              </p>
            ) : null}
            {facts.length ? <p className="nv-facts">{facts.join(", ")}</p> : null}
            {n.categories.length ? (
              <nav className="nv-chips" aria-label="Genres of this novel">
                {n.categories.map((c) => (
                  <Link key={c.slug} href={categoryPath(c)} prefetch={false} title={c.name}>
                    {shortCat(c.name)}
                  </Link>
                ))}
              </nav>
            ) : null}

            {text ? (
              <div className="nv-act">
                <TextReading pid={n.id} novel={n.title} writer={n.writer?.name || ""} site={s.site_name || "Kitab Nagri"} chapters={n.chapters} asOf={asOf} />
              </div>
            ) : n.read_online_url || n.download_url ? (
              <div className="nv-act">
                {readId ? (
                  <ReadButton pid={n.id} driveId={readId} title={n.title} totalPages={n.pages || 0} cover={cover} dl={dl} preload={s.reader_preload !== false} label={n.words.read} />
                ) : n.read_online_url ? (
                  <a href={n.read_online_url} target="_blank" rel="nofollow noopener noreferrer" className="sp-btn sp-btn-read">
                    {readOut?.kind === "page" ? (
                      <>
                        <i className={readOut.icon} aria-hidden="true"></i> {n.words.read !== DEFAULT_WORDS.read ? n.words.read : readOut.label}
                      </>
                    ) : (
                      <>
                        <Ico name="read" /> {n.words.read}
                      </>
                    )}
                  </a>
                ) : null}
                {showDl ? (
                  dlId ? (
                    <DownloadButton pid={n.id} driveId={dlId} title={n.title} dl={dlId === readId ? dl : { apiKey: dl.apiKey, site: dl.site }} label={n.words.download} />
                  ) : (
                    <a href={n.download_url} target="_blank" rel="nofollow noopener noreferrer" className="sp-btn sp-btn-dl">
                      {dlOut?.kind === "page" ? (
                        <>
                          <i className={dlOut.icon} aria-hidden="true"></i> {n.words.download !== DEFAULT_WORDS.download ? n.words.download : dlOut.label}
                        </>
                      ) : (
                        <>
                          <Ico name="download" /> {n.words.download}
                        </>
                      )}
                    </a>
                  )
                ) : null}
              </div>
            ) : null}
          </div>
        </header>

        <div className="nv-body">
          <AdZone page="novel" at="after:hero" />

          {!text && n.episodes.length ? (
            <section className="nv-sec">
              <EpisodeList pid={n.id} title={n.title} cover={cover} episodes={n.episodes} dl={{ site: s.site_name }} downloads={s.download_enabled !== false} heading={n.words.list} />
            </section>
          ) : null}

          {hasSeries ? (
            <section className="nv-sec" aria-label={`${n.series!.name} seasons`}>
              <div className="xs-h">
                <h2 className="xs">{n.series!.name}</h2>
              </div>
              <div className="nv-series">
                {n.seasons.map((x) => {
                  const label = x.season_number ? `Season ${x.season_number}` : "Part";
                  const full = (x.season_number ? `Season ${x.season_number}: ` : "") + x.title;
                  return x.id === n.id ? (
                    <span key={x.id} aria-current="page" title={full}>
                      {label}
                    </span>
                  ) : (
                    <Link key={x.id} prefetch={false} href={novelPath(x.slug)} title={full}>
                      {label}
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="nv-sec" aria-label="Novel details">
            <div className="xs-h">
              <h2 className="xs">Details</h2>
            </div>
            <dl className="nv-box nv-dl">
              <div>
                <dt>Novel name</dt>
                <dd>{n.title}</dd>
              </div>
              {n.writer ? (
                <div>
                  <dt>Writer</dt>
                  <dd>
                    <Link prefetch={false} href={writerPath(n.writer)}>{n.writer.name}</Link>
                  </dd>
                </div>
              ) : null}
              {n.categories.length ? (
                <div>
                  <dt>Genre</dt>
                  <dd>
                    {n.categories.map((c, i) => (
                      <span key={c.slug}>
                        {i ? ", " : ""}
                        <Link prefetch={false} href={categoryPath(c)}>{c.name}</Link>
                      </span>
                    ))}
                  </dd>
                </div>
              ) : null}
              {text ? (
                <div>
                  <dt>Format</dt>
                  <dd>Online reading, {liveChapters.length ? `${liveChapters.length} episodes` : "episodes coming soon"}</dd>
                </div>
              ) : null}
              {n.file_type && !text ? (
                <div>
                  <dt>File</dt>
                  <dd>
                    {n.file_type}
                    {n.file_size ? `, ${n.file_size}` : ""}
                  </dd>
                </div>
              ) : null}
              {n.pages && !text ? (
                <div>
                  <dt>Pages</dt>
                  <dd>{n.pages}</dd>
                </div>
              ) : null}
              {n.series ? (
                <div>
                  <dt>Series</dt>
                  <dd>
                    {n.series.name}
                    {n.season_number ? `, season ${n.season_number}` : ""}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt>{updated ? "Updated" : "Added"}</dt>
                <dd>
                  <time dateTime={updated ? n.updated_at : n.posted_date}>{fmtDate(updated ? n.updated_at : n.posted_date)}</time>
                </dd>
              </div>
            </dl>
          </section>
          <AdZone page="novel" at="after:table" />

          {s.comments_enabled !== false ? (
            <section className="nv-sec">
              <Comments postId={n.id} writerId={n.writer?.id} comments={comments} />
            </section>
          ) : null}
          <AdZone page="novel" at="after:comments" />

          {n.relatedCategory.length && n.category ? (
            <section className="nv-sec" aria-label={`More ${n.category.name}`}>
              <div className="xs-h">
                <h2 className="xs">More {shortCat(n.category.name)} novels</h2>
                <Link prefetch={false} href={categoryPath(n.category)}>See all</Link>
              </div>
              <div className="xshelf">
                {n.relatedCategory.map((p) => (
                  <BookCard key={p.id} post={p} sizes="160px" />
                ))}
              </div>
            </section>
          ) : null}

          {n.description ? (
            <section className="nv-sec" aria-label="About this novel">
              <div className="nv-box kn-prose kn-far" style={farHeight(n.description)} dangerouslySetInnerHTML={{ __html: withImageText(normalizeHeadings(cleanDescription(n.description)), imgText) }} />
            </section>
          ) : null}
          <AdZone page="novel" at="after:description" />

          {n.writer ? (
            <section className="nv-sec" aria-label={`About ${n.writer.name}`}>
              <div className="xs-h">
                <h2 className="xs">About the writer</h2>
                <Link prefetch={false} href={writerPath(n.writer)}>All novels</Link>
              </div>
              <Link prefetch={false} href={writerPath(n.writer)} className="nv-wr">
                <span className="xav" style={{ "--av": avatarColor(n.writer.name) } as React.CSSProperties}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {n.writer.profile_pic ? <img src={mediaUrl(n.writer.profile_pic)} alt={writerText?.alt || n.writer.name} title={writerText?.title || undefined} width={52} height={52} loading="lazy" /> : initial(n.writer.name)}
                </span>
                <span>
                  <b>{n.writer.name}</b>
                  <span>{n.writer.short_bio || `All novels by ${n.writer.name}, to read online or download as PDF.`}</span>
                </span>
              </Link>
              {n.relatedWriter.length ? (
                <div className="xshelf">
                  {n.relatedWriter.map((p) => (
                    <BookCard key={p.id} post={p} sizes="160px" />
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}
          <AdZone page="novel" at="after:author" />

          {n.related?.length ? (
            <section className="nv-sec" aria-label="You may also like">
              <div className="xs-h">
                <h2 className="xs">You may also like</h2>
              </div>
              <div className="xshelf">
                {n.related.map((p) => (
                  <BookCard key={p.id} post={p} sizes="160px" />
                ))}
              </div>
            </section>
          ) : null}
          <AdZone page="novel" at="after:related" />

          <AdZone page="novel" at="bottom" />
        </div>
      </article>
    </>
  );
}
