import { Fragment } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { preload } from "react-dom";
import { coverSrcSet, farHeight, normalizeHeadings, thumbUrl } from "@/lib/utils";
import { getSettings, siteUrl } from "@/lib/settings";
import { getArchive, getCarouselCategories, getPostsByIdsOrdered, getTrendingPosts } from "@/lib/data";
import { getGenreShelves, getTopWriters } from "@/lib/xyzData";
import { buildMeta } from "@/lib/seo";
import BookCard from "@/components/site/BookCard";
import JsonLd from "@/components/JsonLd";
import { HomeRecentLoadMore } from "@/components/site/HomeClient";
import { AdUnitView, AdZone } from "@/components/ads/AdSlot";
import { adsAt, toAdConfig } from "@/lib/ads";
import { categoryPath, novelPath } from "@/lib/urls";
import { avatarColor, initial, shortCat } from "@/lib/xyzText";
import Ic from "@/components/xyz/Ic";
import { SheetBtn } from "@/components/xyz/AppClient";
import GenreCarousel from "@/components/xyz/GenreCarousel";

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  const title = s.homepage_title || `${s.site_name}${s.tagline ? " - " + s.tagline : ""}`;
  return buildMeta(s, siteUrl(), { title, description: s.homepage_description || s.seo_description, path: "/" });
}

/** `far`: expected height of a row far down the page; phones lay it out only when it comes near the screen. */
function Shelf({ title, href, far, children }: { title: string; href?: string; far?: number; children: React.ReactNode }) {
  return (
    <section className={`xsec${far ? " kn-far" : ""}`} style={far ? ({ "--far": `${far}px` } as React.CSSProperties) : undefined} aria-label={title}>
      <div className="xs-h">
        <h2 className="xs">{title}</h2>
        {href ? (
          <Link href={href} prefetch={false}>
            See all
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export default async function HomePage() {
  const s = await getSettings();
  const [cats, writers, recentArchive, famous, trending, shelves] = await Promise.all([
    getCarouselCategories(),
    getTopWriters(16),
    getArchive({}, 1, 18),
    getPostsByIdsOrdered((s.homepage_famous_ids || []).slice(0, 18)),
    getTrendingPosts(10),
    getGenreShelves(4, 12),
  ]);
  const recent = recentArchive.items;
  const adConf = toAdConfig(s);
  const homeFeed = adsAt(adConf, "home", "feed");
  const homeEvery = adConf.archiveEvery;
  // the first big cover on a phone is the first new novel: start downloading it from the <head>
  const lcp = recent[0]?.image;
  if (lcp) preload(thumbUrl(lcp, 400), { as: "image", imageSrcSet: coverSrcSet(lcp), imageSizes: "(min-width: 1024px) 16vw, 31vw", fetchPriority: "high" });
  const base = siteUrl();
  const title = s.homepage_title || s.site_name;

  return (
    <div className="xw-page">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebPage",
          "@id": `${base}/#webpage`,
          url: `${base}/`,
          name: title,
          description: s.homepage_description || s.seo_description,
          isPartOf: { "@id": `${base}/#website` },
          about: { "@id": `${base}/#organization` },
          inLanguage: "en",
          ...(s.homepage_featured_image ? { primaryImageOfPage: { "@type": "ImageObject", url: `${base}/${s.homepage_featured_image.replace(/^\/+/, "")}` } } : {}),
          ...(recent.length
            ? {
                mainEntity: {
                  "@type": "ItemList",
                  name: "New novels",
                  itemListOrder: "https://schema.org/ItemListOrderDescending",
                  numberOfItems: recent.length,
                  itemListElement: recent.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: `${base}${novelPath(p.slug)}`, name: p.title })),
                },
              }
            : {}),
        }}
      />
      <h1 className="sr-only">{title}</h1>

      <SheetBtn sheet="search" className="xh-search" label="Search novels and writers">
        <Ic n="search" />
        Search a novel or writer
      </SheetBtn>



      {cats.length ? (
        <Shelf title="Genres">
          <GenreCarousel label="Genres">
            {cats.map((c, i) => (
              <Link key={c.slug} href={categoryPath(c)} prefetch={false} title={c.name} role="listitem">
                {c.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumbUrl(c.image, 200)} alt="" width={76} height={76} loading={i < 6 ? "eager" : "lazy"} decoding="async" />
                ) : (
                  <b style={{ backgroundColor: avatarColor(c.name) }} aria-hidden="true">
                    {initial(shortCat(c.name))}
                  </b>
                )}
                <span>{shortCat(c.name)}</span>
              </Link>
            ))}
          </GenreCarousel>
        </Shelf>
      ) : null}
      <AdZone page="home" at="after:cats" />

      {recent.length ? (
        <Shelf title="New on Kitab Nagri">
          <div className="xgrid">
            {recent.map((p, i) => (
              <Fragment key={p.id}>
                <BookCard post={p} eager={i < 3} />
                {homeFeed.length && (i + 1) % homeEvery === 0 && i < recent.length - 1 ? <AdUnitView unit={homeFeed[Math.floor(i / homeEvery) % homeFeed.length]!} className="kn-ad--feed" suffix={`h-${i}`} /> : null}
              </Fragment>
            ))}
            {recentArchive.total > recent.length ? <HomeRecentLoadMore initialIds={recent.map((p) => p.id)} total={recentArchive.total} /> : null}
          </div>
        </Shelf>
      ) : (
        <p className="xl-empty">New novels will show here soon.</p>
      )}
      <AdZone page="home" at="after:recent" />


      {famous.length ? (
        <Shelf title={s.homepage_famous_title?.trim() || "Famous novels"} far={246}>
          <div className="xshelf">
            {famous.map((p) => (
              <BookCard key={p.id} post={p} sizes="160px" />
            ))}
          </div>
        </Shelf>
      ) : null}
      <AdZone page="home" at="after:famous" />

      {shelves.map((g) => (
        <Shelf key={g.id} title={shortCat(g.name)} href={g.href} far={246}>
          <div className="xshelf">
            {g.items.map((p) => (
              <BookCard key={p.id} post={p} sizes="160px" />
            ))}
          </div>
        </Shelf>
      ))}

      {writers.length ? (
        <Shelf title="Popular writers" far={160}>
          <div className="xwr">
            {writers.map((w) => (
              <Link key={w.href} href={w.href} prefetch={false}>
                <span className="xav" style={{ "--av": avatarColor(w.name) } as React.CSSProperties}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {w.image ? <img src={thumbUrl(w.image, 200)} alt="" width={64} height={64} loading="lazy" decoding="async" /> : initial(w.name)}
                </span>
                {w.name}
                <small>
                  {w.count} {w.count === 1 ? "novel" : "novels"}
                </small>
              </Link>
            ))}
          </div>
        </Shelf>
      ) : null}
      <AdZone page="home" at="after:writers" />

      {trending.length >= 4 ? (
        <Shelf title="Most read" far={253}>
          <ol className="xrank" style={{ listStyle: "none", margin: 0 }}>
            {trending.map((p, i) => (
              <li key={p.id} className="xr">
                <b aria-hidden="true">{i + 1}</b>
                <BookCard post={p} sizes="160px" />
              </li>
            ))}
          </ol>
        </Shelf>
      ) : null}
      <AdZone page="home" at="after:trending" />

      {s.homepage_content || s.homepage_content_title ? (
        <section className="xh-note kn-prose" aria-label="About this site">
          {s.homepage_content_title ? <h2 className="xs">{s.homepage_content_title}</h2> : null}
          {s.homepage_content ? <div className="kn-far" style={farHeight(s.homepage_content)} dangerouslySetInnerHTML={{ __html: normalizeHeadings(s.homepage_content) }} /> : null}
        </section>
      ) : null}
      <AdZone page="home" at="bottom" />
    </div>
  );
}
