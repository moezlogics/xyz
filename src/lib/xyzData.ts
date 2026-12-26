import "server-only";
import { unstable_cache } from "next/cache";
import { col } from "./db";
import { getArchive } from "./data";
import { categoryBase, categoryPath, writerBase, writerPath } from "./urls";

const TAGS = { tags: ["content"], revalidate: 3600 };

/** Writers with the most novels on the site (for the home page row). */
export const getTopWriters = unstable_cache(
  async (limit: number = 16) => {
    const counts = await (await col.posts())
      .aggregate<{ _id: number; n: number }>([{ $match: { status: "active", writer_id: { $type: "number" } } }, { $group: { _id: "$writer_id", n: { $sum: 1 } } }, { $sort: { n: -1, _id: 1 } }, { $limit: limit }])
      .toArray();
    const rows = await (await col.writers()).find({ _id: { $in: counts.map((c) => c._id) } }, { projection: { name: 1, slug: 1, base: 1, profile_pic: 1 } }).toArray();
    const byId = new Map(rows.map((w) => [w._id, w]));
    return counts
      .map((c) => {
        const w = byId.get(c._id);
        return w ? { name: w.name, href: writerPath({ slug: w.slug, base: writerBase(w) }), image: w.profile_pic && !/default/i.test(w.profile_pic) ? w.profile_pic : "", count: c.n } : null;
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
  },
  ["xyz-top-writers"],
  TAGS,
);

/** The biggest genres, each with its newest novels (home page shelves). */
export const getGenreShelves = unstable_cache(
  async (shelves: number = 4, per: number = 12) => {
    const counts = await (await col.posts())
      .aggregate<{ _id: number; n: number }>([{ $match: { status: "active" } }, { $unwind: "$category_ids" }, { $group: { _id: "$category_ids", n: { $sum: 1 } } }, { $sort: { n: -1, _id: 1 } }, { $limit: shelves }])
      .toArray();
    const cats = await (await col.categories()).find({ _id: { $in: counts.map((c) => c._id) } }, { projection: { name: 1, slug: 1, base: 1 } }).toArray();
    const byId = new Map(cats.map((c) => [c._id, c]));
    const out = [];
    for (const c of counts) {
      const cat = byId.get(c._id);
      if (!cat || c.n < 4) continue;
      const { items } = await getArchive({ categoryId: cat._id }, 1, per);
      out.push({ id: cat._id, name: cat.name, href: categoryPath({ slug: cat.slug, base: categoryBase(cat) }), count: c.n, items });
    }
    return out;
  },
  ["xyz-genre-shelves"],
  TAGS,
);
