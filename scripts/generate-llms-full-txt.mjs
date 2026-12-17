/* =========================================================
   llms-full.txt generator — concatenates the full text of the
   site's substantive, evergreen pages as clean Markdown, so an
   LLM/agent can ingest everything in one fetch.

   (llms-full.txt is a Mintlify-popularized convention, not part
   of the core llmstxt.org spec; llms.txt links to it.)

   Scope: main content pages + every A Thousand Words blog post.
   Skipped: the gallery (images), the quote form, legal pages, and
   the programmatic areas-we-serve pages (thin, near-duplicate copy)
   — those stay linked from llms.txt instead.

   Dependency-free: a focused HTML→Markdown pass that pulls the main
   content region and converts block elements. Run via:
     node scripts/generate-llms-full-txt.mjs   (part of npm run regen:seo)
   ========================================================= */

import { readFileSync, existsSync, writeFileSync } from "node:fs";

const SITE = "https://evergrainphotobooth.com";

/* ---- Which pages to inline (file, public URL path) ----------------- */
const MAIN = [
  ["index.html", "/"],
  ["the-booth.html", "/the-booth"],
  ["packages.html", "/packages"],
  ["add-ons.html", "/add-ons"],
  ["our-story.html", "/our-story"],
  ["faq.html", "/faq"],
];

/* Blog posts come from the index so new posts are picked up automatically. */
const blog = JSON.parse(readFileSync("data/blog-index.json", "utf8"));
const BLOG = (blog.posts || [])
  .slice()
  .sort((a, b) => a.url.localeCompare(b.url))
  .map((p) => [p.url.replace(/^\//, "") + ".html", p.url]);

/* ---- HTML → Markdown (focused, block-level) ------------------------ */
const ENTITIES = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'",
  "&apos;": "'", "&nbsp;": " ", "&mdash;": "—", "&ndash;": "–",
  "&hellip;": "…", "&rsquo;": "’", "&lsquo;": "‘",
  "&rdquo;": "”", "&ldquo;": "“", "&times;": "×", "&middot;": "·",
  "&larr;": "←", "&rarr;": "→", "&copy;": "©", "&trade;": "™", "&reg;": "®",
};
const decode = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m);

/* Isolate the main content region of a page. */
function mainRegion(html) {
  // Blog posts: the article body is the gold.
  const body = html.match(/<div[^>]*class="[^"]*blog-article__body[^"]*"[^>]*>([\s\S]*?)<\/div>\s*(?:<aside|<div[^>]*class="[^"]*blog-article__(?:back|share|foot)|<\/article)/i);
  if (body) return body[1];
  const main = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  return main ? main[1] : html;
}

/* Strip whole non-content blocks before converting. */
function stripNoise(frag) {
  return frag
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<svg[\s\S]*?<\/svg>/gi, "")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, "")
    .replace(/<nav[\s\S]*?<\/nav>/gi, "")
    .replace(/<header[\s\S]*?<\/header>/gi, "")
    .replace(/<footer[\s\S]*?<\/footer>/gi, "")
    .replace(/<form[\s\S]*?<\/form>/gi, "")
    // table of contents / breadcrumb / back-link widgets
    .replace(/<(?:nav|div|ul|aside)[^>]*class="[^"]*(?:table-of-contents|breadcrumb|blog-article__back|skip-link)[^"]*"[^>]*>[\s\S]*?<\/(?:nav|div|ul|aside)>/gi, "");
}

function htmlToMarkdown(frag) {
  let s = stripNoise(frag);

  // Links: keep text + absolute URL.
  s = s.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, txt) => {
    const text = txt.replace(/<[^>]+>/g, "").trim();
    if (!text) return "";
    let url = href.trim();
    if (url.startsWith("/")) url = SITE + url;
    if (!url || url.startsWith("#") || url.startsWith("javascript:") || url.startsWith("mailto:") || url.startsWith("tel:"))
      return text;
    return `[${text}](${url})`;
  });

  // Inline emphasis.
  s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, t) => `**${t.trim()}**`);
  s = s.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, t) => `*${t.trim()}*`);

  // Headings → markdown (clamp to ## and deeper so it nests under the per-page ##).
  s = s.replace(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi, (_, t) => `\n\n### ${clean(t)}\n\n`);
  s = s.replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi, (_, t) => `\n\n### ${clean(t)}\n\n`);
  s = s.replace(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi, (_, t) => `\n\n#### ${clean(t)}\n\n`);
  s = s.replace(/<h4\b[^>]*>([\s\S]*?)<\/h4>/gi, (_, t) => `\n\n##### ${clean(t)}\n\n`);

  // List items.
  s = s.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => `\n- ${clean(t)}`);

  // Block separators.
  s = s.replace(/<\/(p|div|section|article|ul|ol|tr|blockquote|figure|figcaption)>/gi, "\n\n");
  s = s.replace(/<br\s*\/?>/gi, "\n");

  // Drop all remaining tags.
  s = s.replace(/<[^>]+>/g, "");

  // Decode + tidy whitespace.
  s = decode(s)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .split("\n").map((l) => l.trimEnd()).join("\n")
    .trim();
  return s;
}

/* Clean inline text (no block markup expected). */
function clean(t) {
  return decode(t.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

function titleOf(html, fallback) {
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1) return clean(h1[1]);
  const t = html.match(/<title>([^<]*)<\/title>/i);
  if (t) return clean(t[1]).replace(/\s*[|·—-]\s*Evergrain.*$/i, "").trim();
  return fallback;
}

/* ---- Build --------------------------------------------------------- */
const parts = [];
parts.push("# Evergrain Photobooth — full site content");
parts.push("");
parts.push(
  "> Luxury open-air DSLR photo booth rental serving Los Angeles and Orange County. " +
    "This file concatenates the full text of Evergrain's main pages and every " +
    "A Thousand Words blog post as Markdown, for LLMs and AI agents."
);
parts.push("");
parts.push(`Source site: ${SITE} · Curated index: ${SITE}/llms.txt`);
parts.push("");

let pageCount = 0;
function addPage(file, path, group) {
  if (!existsSync(file)) {
    console.warn(`  skip (missing): ${file}`);
    return;
  }
  const html = readFileSync(file, "utf8");
  const title = titleOf(html, path);
  const md = htmlToMarkdown(mainRegion(html));
  if (!md || md.length < 40) {
    console.warn(`  skip (thin): ${file}`);
    return;
  }
  parts.push("---");
  parts.push("");
  parts.push(`## ${title}`);
  parts.push(`URL: ${SITE}${path}`);
  if (group) parts.push(`Section: ${group}`);
  parts.push("");
  parts.push(md);
  parts.push("");
  pageCount++;
}

for (const [file, path] of MAIN) addPage(file, path, "Main pages");
for (const [file, path] of BLOG) addPage(file, path, "A Thousand Words (blog)");

const out = parts.join("\n") + "\n";
writeFileSync("llms-full.txt", out);
console.log(`Wrote llms-full.txt (${(out.length / 1024).toFixed(1)} KB, ${pageCount} pages).`);
