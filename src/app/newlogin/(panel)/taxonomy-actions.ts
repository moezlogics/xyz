"use server";
import { cleanSocials } from "@/lib/socials";
import { col, nextId } from "@/lib/db";
import { back, bustSite, imageFrom, int, requireAdmin, str } from "@/lib/admin";
import { slugify } from "@/lib/utils";
import { slugMoved } from "@/lib/redirects";
import { queueFacts } from "@/lib/entityFacts";
import { CATEGORY_BASE, RESERVED_SLUGS, WRITER_BASE, categoryBase, categoryPath, writerBase, writerPath } from "@/lib/urls";

type Kind = "categories" | "writers" | "series";
const PATH: Record<Kind, string> = { categories: "/newlogin/categories/", writers: "/newlogin/writers/", series: "/newlogin/series/" };

/**
 * Is this address already used? Every category has its own slug, and so does every writer.
 * A page at the root (/slug/) also shares its address with novels, pages and the other
 * root categories / writers. Under /category/ or /tag/ only the same kind can clash.
 */
async function slugTaken(kind: "categories" | "writers", slug: string, base: string, exclude?: number) {
  const notMe = exclude ? { _id: { $ne: exclude } } : {};
  const same = kind === "categories" ? await (await col.categories()).findOne({ slug, ...notMe }, { projection: { _id: 1 } }) : await (await col.writers()).findOne({ slug, ...notMe }, { projection: { _id: 1 } });
  if (same) return true;
  if (base !== "") return false;
  if (RESERVED_SLUGS.has(slug)) return true;
  const [other, p, pg] = await Promise.all([
    kind === "categories" ? (await col.writers()).findOne({ slug, base: "" }, { projection: { _id: 1 } }) : (await col.categories()).findOne({ slug, base: "" }, { projection: { _id: 1 } }),
    (await col.posts()).findOne({ slug }, { projection: { _id: 1 } }),
    (await col.pages()).findOne({ slug }, { projection: { _id: 1 } }),
  ]);
  return !!(other || p || pg);
}

/** The "Page address" choice from the form ("" = root). Missing field → keep what was saved. */
function baseFrom(fd: FormData, kind: "categories" | "writers", current?: string | null): string {
  if (!fd.has("base")) return kind === "categories" ? categoryBase({ base: current }) : writerBase({ base: current });
  const v = str(fd, "base");
  return kind === "categories" ? (v === "" ? "" : CATEGORY_BASE) : v === "" ? "" : WRITER_BASE;
}

export async function addTerm(fd: FormData) {
  await requireAdmin();
  const kind = str(fd, "kind") as Kind;
  const name = str(fd, "name", 120);
  if (!name) back(PATH[kind], "Name is required", "err");
  let slug = slugify(str(fd, "slug") || name);
  if (kind === "series") {
    const s = await col.series();
    if (await s.findOne({ slug })) back(PATH[kind], "This series already exists", "err");
    await s.insertOne({ _id: await nextId("series"), name, slug, created_at: new Date() });
  } else {
    // new ones start at the default address (/category/slug/, /tag/slug/); the edit page can move them
    const base = kind === "categories" ? CATEGORY_BASE : WRITER_BASE;
    if (await slugTaken(kind, slug, base)) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
    const id = await nextId(kind);
    if (kind === "categories") await (await col.categories()).insertOne({ _id: id, name, slug, base, description: "", image: "", meta_title: "", meta_description: "" });
    else await (await col.writers()).insertOne({ _id: id, name, slug, base, bio: "", short_bio: "", profile_pic: "", meta_title: "", meta_description: "" });
  }
  bustSite();
  back(PATH[kind], `"${name}" added`);
}

export async function saveTerm(fd: FormData) {
  await requireAdmin();
  const kind = str(fd, "kind") as Kind;
  const id = int(fd, "id")!;
  const name = str(fd, "name", 120);
  const slug = slugify(str(fd, "slug") || name);
  const edit = `${PATH[kind]}edit/${id}/`;
  if (!name || !slug) back(edit, "Name is required", "err");
  // remember the old address so it can redirect to the new one
  const before = kind === "categories" ? await (await col.categories()).findOne({ _id: id }, { projection: { slug: 1, base: 1 } }) : kind === "writers" ? await (await col.writers()).findOne({ _id: id }, { projection: { slug: 1, base: 1 } }) : null;
  const base = kind === "series" ? "" : baseFrom(fd, kind, before?.base);
  if (kind !== "series" && (await slugTaken(kind, slug, base, id)))
    back(edit, base === "" ? "That address is already used by another category, writer, novel or page" : `That URL slug is already used by another ${kind === "categories" ? "category" : "writer"}`, "err");
  // full addresses before / after (a category or writer can also move between /slug/ and /category/slug/ or /tag/slug/)
  const pathOf = (t: { slug: string; base?: string | null }) => (kind === "categories" ? categoryPath(t) : writerPath(t));
  const oldPath = before && kind !== "series" ? pathOf(before) : "";
  const newPath = kind !== "series" ? pathOf({ slug, base }) : "";
  if (kind === "categories") {
    await (await col.categories()).updateOne(
      { _id: id },
      { $set: { name, h1: str(fd, "h1", 160), slug, base, description: str(fd, "description"), image: await imageFrom(fd, "image", name), meta_title: str(fd, "meta_title", 255), meta_description: str(fd, "meta_description", 500) } },
    );
  } else if (kind === "writers") {
    await (await col.writers()).updateOne(
      { _id: id },
      { $set: { name, slug, base, bio: str(fd, "description"), short_bio: str(fd, "short_bio", 600), socials: cleanSocials((k) => str(fd, `social_${k}`, 300)), profile_pic: await imageFrom(fd, "image", name), meta_title: str(fd, "meta_title", 255), meta_description: str(fd, "meta_description", 500) } },
    );
  } else {
    await (await col.series()).updateOne({ _id: id }, { $set: { name, slug } });
  }
  const moved = !!oldPath && oldPath !== newPath;
  if (moved) await slugMoved(oldPath, newPath);
  // writer bio changed: read its facts for the writer's schema.org data (background)
  if (kind === "writers") queueFacts("writer", id);
  bustSite();
  back(edit, moved ? `Saved ✓ — the old link ${oldPath} now redirects to ${newPath}` : "Saved ✓");
}

export async function deleteTerm(fd: FormData) {
  await requireAdmin();
  const kind = str(fd, "kind") as Kind;
  const id = int(fd, "id")!;
  const posts = await col.posts();
  if (kind === "categories") {
    await (await col.categories()).deleteOne({ _id: id });
    // detach from novels (like ON DELETE SET NULL)
    await posts.updateMany({ category_id: id }, { $set: { category_id: null } });
    await posts.updateMany({ category_ids: id }, { $pull: { category_ids: id, additional_categories: id } });
    const orphan = await posts.find({ category_id: null, "category_ids.0": { $exists: true } }).toArray();
    for (const p of orphan) await posts.updateOne({ _id: p._id }, { $set: { category_id: p.category_ids[0], additional_categories: p.category_ids.slice(1) } });
  } else if (kind === "writers") {
    await (await col.writers()).deleteOne({ _id: id });
    await posts.updateMany({ writer_id: id }, { $set: { writer_id: null } });
    // the writer's Studio login goes with the profile
    await (await col.members()).deleteMany({ writer_id: id, created_by: "admin" });
    await (await col.members()).updateMany({ writer_id: id }, { $set: { writer_id: null }, $inc: { sess_v: 1 } });
  } else {
    await (await col.series()).deleteOne({ _id: id });
    await posts.updateMany({ series_id: id }, { $set: { series_id: null, season_number: null } });
  }
  bustSite();
  back(PATH[kind], "Deleted");
}
