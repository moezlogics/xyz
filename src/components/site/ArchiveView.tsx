import { Fragment } from "react";
import Link from "next/link";
import { getArchive, getCategory, getImageText, getWriter, getWriterGenres } from "@/lib/data";
import { searchWriters } from "@/lib/search";
import { categorySchemas, writerSchemas } from "@/lib/seo";
import { getSettings, siteUrl } from "@/lib/settings";
import JsonLd from "../JsonLd";
import BookCard from "./BookCard";
import { normalizeHeadings, thumbUrl } from "@/lib/utils";
import { socialList } from "@/lib/socials";
import LoadMore from "./LoadMore";
import { AdUnitView, AdZone } from "../ads/AdSlot";
import { adsAt, toAdConfig } from "@/lib/ads";
import { pagedPath, writerPath } from "@/lib/urls";
import { avatarColor, initial, shortCat } from "@/lib/xyzText";

export default async function ArchiveView({ kind, id, search, page = 1 }: { kind: "category" | "writer" | "search"; id?: number; search?: string; page?: number }) {
  const base = siteUrl();
  const s = await getSettings();
  let heading = "Search Results";
  let bottom = "";
  let slug = "";
  let path = ""; // the listing's real first-page address (/category/x/, /tag/x/ or /x/)
  let schema: unknown[] = [];
  const filter: { categoryId?: number; writerId?: number; search?: string } = {};

  let cat: Awaited<ReturnType<typeof getCategory>> = null;
  let writer: Awaited<ReturnType<typeof getWriter>> = null;
  if (kind === "category" && id) {
    cat = (await getCategory(id))!;
    heading = cat.h1 || cat.name;
    bottom = cat.description;
    slug = cat.slug;
    path = cat.path;
    filter.categoryId = id;
  } else if (kind === "writer" && id) {
    writer = (await getWriter(id))!;
    heading = writer.name;
    bottom = writer.bio;
    slug = writer.slug;
    path = writer.path;
    filter.writerId = id;
  } else {
    filter.search = search || "";
  }

  const [{ items, totalPages, total }, foundWriters] = await Promise.all([
    getArchive(filter, page, 12),
    kind === "search" && page === 1 ? searchWriters(filter.search || "", 8) : Promise.resolve([]),
  ]);
  // schema.org for this page (built from the page's own content)
  if (cat) {
    const it = cat.image ? (await getImageText([cat.image]))[cat.image] : null;
    schema = categorySchemas(base, s, { name: cat.name, heading: cat.h1 || "", slug: cat.slug, base: cat.base, description: cat.description, image: cat.image }, { novels: items, total, imageText: it, page, perPage: 12 });
  }
  let writerGenres: string[] = [];
  let writerPicAlt = "";
  if (writer) {
    const [it, genres] = await Promise.all([writer.profile_pic ? getImageText([writer.profile_pic]) : Promise.resolve({} as Awaited<ReturnType<typeof getImageText>>), getWriterGenres(writer.id)]);
    schema = writerSchemas(base, s, { ...writer, facts: writer.facts as Parameters<typeof writerSchemas>[2]["facts"] }, { novels: items, total, genres: genres.names, created: genres.first, modified: genres.last, imageText: writer.profile_pic ? it[writer.profile_pic] : null, page, perPage: 12 });
    writerGenres = genres.names.slice(0, 3);
    writerPicAlt = (writer.profile_pic && it[writer.profile_pic]?.alt) || `${writer.name}, Urdu novelist`;
  }
  const socials = writer ? socialList(writer.socials) : [];
  const adConf = toAdConfig(s);
  const archFeed = adsAt(adConf, "archive", "feed");
  const archEvery = adConf.archiveEvery;
  const query = new URLSearchParams();
  if (filter.categoryId) query.set("category", String(filter.categoryId));
  if (filter.writerId) query.set("writer", String(filter.writerId));
  if (filter.search) query.set("search", filter.search);

  const icon = cat?.image ? thumbUrl(cat.image, 200) : "";
  return (
    <div className="xw-page">
      {schema.map((d, i) => (
        <JsonLd key={i} data={d} />
      ))}
      <header className="xl-head">
        {writer ? (
          writer.profile_pic ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="xl-ic" src={thumbUrl(writer.profile_pic, 200)} alt={writerPicAlt} width={78} height={78} decoding="async" />
          ) : (
            <span className="xav" style={{ "--av": avatarColor(writer.name) } as React.CSSProperties} aria-hidden="true">
              {initial(writer.name)}
            </span>
          )
        ) : icon ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="xl-ic" src={icon} alt="" width={78} height={78} decoding="async" />
        ) : null}
        <div>
          <h1 className="xs">{kind === "search" ? `Results for “${search}”` : heading}</h1>
          <p className="xl-meta">
            {total} {total === 1 ? "novel" : "novels"}
            {page > 1 ? `, page ${page} of ${totalPages}` : ""}
            {writerGenres.length ? `. Writes ${writerGenres.map(shortCat).join(", ")}` : ""}
          </p>
          {writer && page === 1 && writer.short_bio ? <p className="xl-bio">{writer.short_bio}</p> : null}
          {writer && socials.length ? (
            <ul className="xl-soc" aria-label={`${writer.name} on social media`}>
              {socials.map((x) => (
                <li key={x.k}>
                  <a href={x.url} target="_blank" rel="nofollow noopener noreferrer external" title={`${writer.name} on ${x.label}`}>
                    <i className={x.icon} aria-hidden="true"></i>
                    <span>{x.label.replace(/ \(.*\)$/, "").replace(/ channel$/, "")}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </header>

      {foundWriters.length ? (
        <section className="xsec" aria-label="Writers">
          <div className="xs-h">
            <h2 className="xs">Writers</h2>
          </div>
          <div className="xwr">
            {foundWriters.map((w) => (
              <Link key={w.id} href={writerPath(w)} prefetch={false}>
                <span className="xav" style={{ "--av": avatarColor(w.name) } as React.CSSProperties}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {w.image ? <img src={thumbUrl(w.image, 200)} alt="" width={64} height={64} loading="lazy" /> : initial(w.name)}
                </span>
                {w.name}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <AdZone page="archive" at="top" />
      {kind === "search" && foundWriters.length && items.length ? (
        <div className="xs-h">
          <h2 className="xs">Novels</h2>
        </div>
      ) : (
        <h2 className="sr-only">{kind === "search" ? `Novels matching “${search}”` : /novels?\s*$/i.test(heading) ? heading : `${heading} novels`}</h2>
      )}
      <div id="posts-container" className="xgrid">
        {items.length ? (
          items.map((p, i) => (
            <Fragment key={p.id}>
              <BookCard post={p} eager={i < 3} />
              {archFeed.length && (i + 1) % archEvery === 0 && i < items.length - 1 ? <AdUnitView unit={archFeed[Math.floor(i / archEvery) % archFeed.length]!} className="kn-ad--feed" suffix={`a-${i}`} /> : null}
            </Fragment>
          ))
        ) : (
          <p className="xl-empty col-span-full">{kind === "search" ? "No novel matches this search. Check the spelling, or search the writer’s name." : "Novels for this page are being added. Check back soon."}</p>
        )}
        {totalPages > page ? <LoadMore query={query.toString()} totalPages={totalPages} start={page} initialCount={(page - 1) * 12 + items.length} /> : null}
      </div>
      {path && page > 1 ? (
        <a href={path} className="kn-first">
          Back to the first page
        </a>
      ) : null}
      {path && totalPages > 1 ? (
        <>
          <PageLinks base={path} page={page} pages={totalPages} />
          <noscript>
            <style>{`.kn-pages{position:static!important;width:auto;height:auto;margin:22px 0 0!important;overflow:visible;clip-path:none;white-space:normal}`}</style>
          </noscript>
        </>
      ) : null}
      <AdZone page="archive" at="bottom" />

      {/* the description is shown on page 1 only, so pages 2, 3… don't repeat the same text */}
      {bottom && page === 1 ? <div className="xl-desc kn-prose" data-slug={slug} dangerouslySetInnerHTML={{ __html: normalizeHeadings(bottom) }} /> : null}
      <AdZone page="archive" at="end" />
    </div>
  );
}

/** Plain page links (WordPress /page/N/ format) so search engines can reach every novel. */
function PageLinks({ base, page, pages }: { base: string; page: number; pages: number }) {
  const href = (n: number) => pagedPath(base, n);
  const nums = [...new Set([1, 2, page - 1, page, page + 1, pages - 1, pages].filter((n) => n >= 1 && n <= pages))].sort((a, b) => a - b);
  return (
    <nav className="kn-pages" aria-label="Pages">
      {page > 1 ? (
        <a href={href(page - 1)} rel="prev">
          ‹ Previous
        </a>
      ) : null}
      {nums.map((n, i) => (
        <span key={n} style={{ display: "contents" }}>
          {i > 0 && n - nums[i - 1] > 1 ? <span className="gap">…</span> : null}
          {n === page ? <b aria-current="page">{n}</b> : <a href={href(n)}>{n}</a>}
        </span>
      ))}
      {page < pages ? (
        <a href={href(page + 1)} rel="next">
          Next ›
        </a>
      ) : null}
    </nav>
  );
}
