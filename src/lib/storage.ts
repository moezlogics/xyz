import "server-only";
import path from "node:path";
import fs from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { col, nextId } from "./db";
import { slugify } from "./utils";

export function storageDir(...parts: string[]) {
  const base = path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.STORAGE_DIR || "./storage");
  return path.join(/*turbopackIgnore: true*/ base, ...parts);
}

/** Resolve "images/foo.webp" safely inside storage (blocks ../ escapes). */
export function storagePath(rel: string): string | null {
  const base = storageDir();
  const abs = path.resolve(/*turbopackIgnore: true*/ base, rel.replace(/^\/+/, ""));
  return abs.startsWith(base + path.sep) ? abs : null;
}

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|svg)$/i;

export interface SavedImage {
  id: number;
  path: string; // "images/123-abc-name.webp"
  width: number;
  height: number;
}

/**
 * Store an uploaded image the same way the PHP admin did:
 * {mediaId}-{uniq}-{seo-name}.webp + -x200 / -x400 / -x800 copies, and a media row.
 * Quality is kept high (90 for the main file, 82 for the copies) so covers with text stay crisp.
 */
/** The real reason, in plain words, when a picture can't be stored. */
function saveError(e: unknown, dir: string): Error {
  const code = (e as NodeJS.ErrnoException)?.code || "";
  if (code === "EACCES" || code === "EPERM" || code === "EROFS")
    return new Error(`The site isn't allowed to save pictures in ${dir}. Run deploy.sh again as root (it gives the site its folders back), then upload again.`);
  if (code === "ENOSPC") return new Error("The server's disk is full, so the picture couldn't be saved.");
  if (code === "ENOENT") return new Error(`The pictures folder ${dir} couldn't be made. Check STORAGE_DIR in .env.`);
  const msg = (e as Error)?.message || String(e);
  if (/unsupported image format|Input buffer|corrupt|VipsJpeg|pngload|webpload/i.test(msg)) return new Error("This file couldn't be read as a picture. Save it again as JPG or PNG and upload that.");
  return new Error(`The picture couldn't be saved: ${msg}`);
}

export async function saveImage(file: File, opts: { dir?: "images" | "uploads/profiles"; alt?: string; prefix?: string; maxWidth?: number; hint?: string } = {}): Promise<SavedImage> {
  try {
    return await storeImage(file, opts);
  } catch (e) {
    if (e instanceof Error && /^(Only image files|Image is larger)/.test(e.message)) throw e;
    console.error("[upload]", e);
    throw saveError(e, storageDir(opts.dir || "images"));
  }
}

async function storeImage(file: File, opts: { dir?: "images" | "uploads/profiles"; alt?: string; prefix?: string; maxWidth?: number; hint?: string }): Promise<SavedImage> {
  const dir = opts.dir || "images";
  const original = file.name || "image";
  if (!IMAGE_EXT.test(original) && !/^image\//.test(file.type)) throw new Error("Only image files are allowed");
  if (file.size > 15 * 1024 * 1024) throw new Error("Image is larger than 15 MB");

  const buf = Buffer.from(await file.arrayBuffer());
  const sharp = (await import("sharp")).default;
  const id = await nextId("media");
  const base = slugify(original.replace(/\.[^.]+$/, "")).slice(0, 80) || "image";
  const uniq = randomBytes(6).toString("hex").slice(0, 13);
  const stem = `${opts.prefix ? opts.prefix + "_" : id + "-"}${uniq}-${base}`;
  const outDir = storageDir(dir);
  await fs.mkdir(outDir, { recursive: true });

  const isSvg = /\.svg$/i.test(original) || file.type === "image/svg+xml";
  let rel: string;
  let width = 0;
  let height = 0;
  if (isSvg) {
    rel = `${dir}/${stem}.svg`;
    await fs.writeFile(path.join(outDir, `${stem}.svg`), buf);
  } else {
    const img = sharp(buf, { animated: false }).rotate();
    // very large camera photos are brought down to 2000px (still sharp, but not 8 MB)
    const pipeline = img.resize({ width: opts.maxWidth || 2000, withoutEnlargement: true });
    const out = await pipeline.webp({ quality: 90, smartSubsample: true }).toBuffer({ resolveWithObject: true });
    width = out.info.width;
    height = out.info.height;
    rel = `${dir}/${stem}.webp`;
    await fs.writeFile(path.join(outDir, `${stem}.webp`), out.data);
    for (const w of [200, 400, 800]) {
      // picture already this small or smaller: the copy is the main file itself (never compressed twice)
      const v = width <= w ? out.data : await sharp(out.data).resize({ width: w }).webp({ quality: 82, smartSubsample: true }).toBuffer();
      await fs.writeFile(path.join(outDir, `${stem}-x${w}.webp`), v);
    }
  }

  await (await col.media()).insertOne({
    _id: id,
    filename: path.basename(rel),
    original_name: original,
    path: rel,
    alt_text: opts.alt || base.replace(/-/g, " "),
    caption: "",
    description: "",
    mime: isSvg ? "image/svg+xml" : "image/webp",
    filesize: buf.length,
    width,
    height,
    created_at: new Date(),
  });
  // alt/caption/description by AI, in the background (the upload does not wait)
  void import("./imageSeo").then((m) => m.queueImageMeta(id, rel, opts.hint)).catch(() => {});
  return { id, path: rel, width, height };
}

export async function deleteStoredFile(rel: string) {
  const abs = storagePath(rel);
  if (!abs) return;
  await fs.rm(abs, { force: true });
  if (/\.webp$/i.test(abs)) {
    for (const v of ["-w200", "-w400", "-x200", "-x400", "-x800"]) await fs.rm(abs.replace(/\.webp$/i, `${v}.webp`), { force: true });
  }
}
