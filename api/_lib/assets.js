/* =========================================================
   CMS Assets dispatcher (module, not a route)

   Handles the R2-backed Assets manager actions, delegated from
   upload-image.js (action starts with "assets-") so we stay under Vercel
   Hobby's 12-function cap. Auth is enforced by the calling route.
   ========================================================= */

import { list, head, del, copy, put, presignPut, putBucketCors, publicUrl, r2cfg, r2Configured } from "./r2.js";

import { getJson, putJson, commitMultiple } from "./github.js";

// R2 folders whose contents the public site reads from the committed
// js/data/media-manifest.json, plus the thumbnail folders the site loads
// (thumbs/<consumer>/<file>). Keep in sync with GALLERY_THUMBS in admin/assets.html.
const MANIFEST_PATH = "js/data/media-manifest.json";
const GALLERY_CONFIG_PATH = "js/data/gallery-rows.json";
const SITE_FOLDERS = {
  "images/gallery": { manifestKey: "gallery", thumbs: ["thumbs/gallery", "thumbs/region-gallery"] },
  "images/add-ons": { manifestKey: "addons", thumbs: ["thumbs/addons"] },
  // Homepage "Find us on Instagram" carousel (js/instagram.js) — videos too.
  "images/instagram": { manifestKey: "instagram", thumbs: ["thumbs/instagram"], media: /\.(jpe?g|png|webp|avif|mp4|webm|mov|m4v)$/i },
};
const SITE_IMG_RE = /\.(jpe?g|png|webp|avif)$/i;
const folderOf = (k) => (k.includes("/") ? k.slice(0, k.lastIndexOf("/")) : "");
const baseName = (k) => k.split("/").pop();

// Rewrite one manifest list from what's actually in R2. Commits (→ Vercel
// redeploy) only when the list changed.
async function syncManifest(folder, cfg) {
  const site = SITE_FOLDERS[folder];
  if (!site) return { changed: false };
  const names = (await list(folder + "/", cfg))
    .map((o) => o.key.slice(folder.length + 1))
    .filter((n) => n && !n.includes("/") && (site.media || SITE_IMG_RE).test(n))
    .sort();
  const cur = await getJson(MANIFEST_PATH);
  if (!cur) throw new Error("media-manifest.json not found in repo");
  const before = cur.data[site.manifestKey] || [];
  if (JSON.stringify(before) === JSON.stringify(names)) return { changed: false, count: names.length };
  cur.data[site.manifestKey] = names;
  const added = names.filter((n) => !before.includes(n));
  const removed = before.filter((n) => !names.includes(n));
  const files = [{ path: MANIFEST_PATH, content: JSON.stringify(cur.data, null, 2) + "\n" }];

  // The gallery page draws only the CMS row layout (gallery-rows.json), so new
  // uploads must be placed in it too, and deleted files taken out. Photos the
  // owner removed from a row on purpose aren't in `added`, so they stay hidden.
  let placed = [], unplaced = [];
  if (folder === "images/gallery") {
    const rowsFile = await getJson(GALLERY_CONFIG_PATH);
    if (rowsFile && Array.isArray(rowsFile.data?.rows) && rowsFile.data.rows.length) {
      ({ placed, unplaced } = placeInRows(rowsFile.data.rows, folder, added, removed));
      if (placed.length || removed.length) {
        files.push({ path: GALLERY_CONFIG_PATH, content: JSON.stringify(rowsFile.data, null, 2) + "\n" });
      }
    }
  }
  await commitMultiple(files, `CMS: sync ${site.manifestKey} with R2 (${names.length} files${placed.length ? `, +${placed.length} on gallery page` : ""})`);
  return { changed: true, count: names.length, added, removed, placed, unplaced };
}

// Mutates `rows`: drops removed files, and puts each added file at the front
// of the first row whose format matches its "<size>_" prefix, highest
// trailing index first (rows lead with the newest photo).
function placeInRows(rows, folder, added, removed) {
  const gone = new Set(removed.map((n) => `${folder}/${n}`));
  for (const r of rows) r.images = (r.images || []).filter((k) => !gone.has(k));
  const inRows = new Set(rows.flatMap((r) => r.images));
  const idx = (n) => Number((n.match(/_(\d+)\.[^.]+$/) || [])[1] || 0);
  const placed = [], unplaced = [];
  for (const n of [...added].sort((a, b) => idx(a) - idx(b))) { // ascending → unshift leaves highest first
    const key = `${folder}/${n}`;
    if (inRows.has(key)) continue;
    const fmt = (n.match(/^(\d+x\d+)_/i) || [])[1]?.toLowerCase();
    const row = fmt && rows.find((r) => r.format === fmt);
    if (!row) { unplaced.push(n); continue; }
    row.images.unshift(key);
    inRows.add(key);
    placed.push(n);
  }
  return { placed, unplaced };
}

// Server-proxied upload cap: Vercel rejects request bodies over ~4.5 MB and
// base64 adds ~33%, so keep raw files ≤ 3 MB on this path.
const PROXY_MAX_BYTES = 3 * 1024 * 1024;

const TYPE_BY_EXT = {
  jpg: "image", jpeg: "image", png: "image", webp: "image", gif: "image", avif: "image", svg: "image",
  mp4: "video", webm: "video", mov: "video", ogg: "video", ogv: "video", m4v: "video",
};
const extOf = (k) => (k.split(".").pop() || "").toLowerCase();

export async function handleAssets(req, res, b) {
  if (!r2Configured()) {
    return res.status(500).json({ error: "R2 not configured — add the R2_* env vars in Vercel, then redeploy." });
  }
  const cfg = r2cfg();
  try {
    switch (b.action) {
      case "assets-list": {
        const items = (await list(b.prefix || "", cfg)).map((o) => ({
          key: o.key,
          name: o.key.split("/").pop(),
          folder: o.key.includes("/") ? o.key.slice(0, o.key.lastIndexOf("/")) : "",
          size: o.size,
          lastModified: o.lastModified,
          type: TYPE_BY_EXT[extOf(o.key)] || "file",
          url: publicUrl(o.key, cfg),
        }));
        return res.status(200).json({ ok: true, items, publicBase: cfg.publicBase });
      }
      case "assets-head": {
        if (!b.key) return res.status(400).json({ error: "key required" });
        const h = await head(b.key, cfg);
        return res.status(200).json({ ok: true, key: b.key, url: publicUrl(b.key, cfg), ...h });
      }
      case "assets-presign": {
        if (!b.key) return res.status(400).json({ error: "key required" });
        const uploadUrl = presignPut(b.key, b.contentType || "application/octet-stream", 900, cfg);
        return res.status(200).json({ ok: true, uploadUrl, url: publicUrl(b.key, cfg), key: b.key });
      }
      case "assets-cors": {
        // Allow the CMS origin (and the production site) to PUT presigned uploads.
        const origins = new Set();
        const reqOrigin = req.headers.origin || (req.headers.host ? `https://${req.headers.host}` : "");
        if (/^https?:\/\/[^/]+$/.test(reqOrigin)) origins.add(reqOrigin);
        for (const o of String(process.env.R2_CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean)) origins.add(o);
        if (!origins.size) return res.status(400).json({ error: "No origin to allow" });
        await putBucketCors([...origins], cfg);
        return res.status(200).json({ ok: true, origins: [...origins] });
      }
      case "assets-upload": {
        // Fallback for small files when the direct-to-R2 PUT is blocked.
        if (!b.key || typeof b.data !== "string") return res.status(400).json({ error: "key and data required" });
        const bytes = Buffer.from(b.data, "base64");
        if (!bytes.length) return res.status(400).json({ error: "Empty file" });
        if (bytes.length > PROXY_MAX_BYTES) return res.status(413).json({ error: "File too large for proxied upload" });
        await put(b.key, bytes, b.contentType || "application/octet-stream", {}, cfg);
        return res.status(200).json({ ok: true, key: b.key, url: publicUrl(b.key, cfg) });
      }
      case "assets-meta": {
        if (!b.key) return res.status(400).json({ error: "key required" });
        const cur = await head(b.key, cfg).catch(() => ({ contentType: "application/octet-stream" }));
        await copy(b.key, b.key, { replace: true, contentType: b.contentType || cur.contentType, metadata: b.metadata || {} }, cfg);
        return res.status(200).json({ ok: true });
      }
      case "assets-rename": {
        if (!b.key || !b.newKey) return res.status(400).json({ error: "key and newKey required" });
        if (b.key === b.newKey) return res.status(200).json({ ok: true, key: b.key, url: publicUrl(b.key, cfg) });
        await copy(b.key, b.newKey, {}, cfg);
        await del(b.key, cfg);
        // Carry site thumbnails along when the file stays in the same site folder.
        const site = SITE_FOLDERS[folderOf(b.key)];
        if (site && folderOf(b.key) === folderOf(b.newKey)) {
          for (const t of site.thumbs) {
            const from = `${t}/${baseName(b.key)}`, to = `${t}/${baseName(b.newKey)}`;
            await copy(from, to, {}, cfg).then(() => del(from, cfg)).catch(() => {});
          }
        }
        return res.status(200).json({ ok: true, key: b.newKey, url: publicUrl(b.newKey, cfg) });
      }
      case "assets-delete": {
        if (!b.key) return res.status(400).json({ error: "key required" });
        await del(b.key, cfg);
        const site = SITE_FOLDERS[folderOf(b.key)];
        if (site) for (const t of site.thumbs) await del(`${t}/${baseName(b.key)}`, cfg).catch(() => {});
        return res.status(200).json({ ok: true });
      }
      case "assets-sync-site": {
        // Update the website's media manifest for every site folder touched.
        const folders = [...new Set((Array.isArray(b.folders) ? b.folders : Object.keys(SITE_FOLDERS)))]
          .filter((f) => SITE_FOLDERS[f]);
        const results = {};
        for (const f of folders) results[f] = await syncManifest(f, cfg);
        return res.status(200).json({ ok: true, results });
      }
      case "assets-gallery-get": {
        // The CMS-managed gallery layout (rows → format, direction, images).
        const cur = await getJson(GALLERY_CONFIG_PATH);
        return res.status(200).json({ ok: true, config: cur && cur.data ? cur.data : { rows: [] } });
      }
      case "assets-gallery-save": {
        const incoming = b.config;
        if (!incoming || !Array.isArray(incoming.rows)) return res.status(400).json({ error: "config.rows required" });
        const rows = incoming.rows.map((r, i) => ({
          id: String(r.id || `row-${i + 1}`).slice(0, 64),
          format: ["2x6", "4x6", "6x4"].includes(r.format) ? r.format : "6x4",
          direction: r.direction === "left" || r.direction === "right" ? r.direction : (i % 2 === 0 ? "left" : "right"),
          images: Array.isArray(r.images) ? r.images.filter((k) => typeof k === "string" && k && !k.includes("..")).slice(0, 300) : [],
        }));
        const cur = await getJson(GALLERY_CONFIG_PATH);
        await putJson(GALLERY_CONFIG_PATH, { rows }, cur ? cur.sha : undefined, "CMS: update gallery rows");
        return res.status(200).json({ ok: true, rows: rows.length });
      }
      default:
        return res.status(400).json({ error: `Unknown assets action: ${b.action}` });
    }
  } catch (e) {
    console.error("assets action:", b.action, e);
    return res.status(502).json({ error: String(e.message || e) });
  }
}
