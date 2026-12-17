/* =========================================================
   llms.txt generator — writes a curated, spec-compliant
   Markdown map of the site for LLMs / AI agents.

   Spec: https://llmstxt.org/  (H1 title [required] → blockquote
   summary → optional detail → ## sections with "- [name](url): note"
   link lists → reserved "## Optional" for droppable links).

   Data sources (so the file never goes stale):
     data/services.json      → live package names + prices
     data/blog-index.json    → all posts, grouped by category
     areas-we-serve/*.html    → service-area region pages
     filesystem               → which main pages exist

   Run via:  node scripts/generate-llms-txt.mjs   (part of npm run regen:seo)
   ========================================================= */

import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";

const SITE = "https://evergrainphotobooth.com";
const U = (path) => SITE + path;

const readJSON = (p) => JSON.parse(readFileSync(p, "utf8"));

/* ---- Brand facts ---------------------------------------------------- */
const PHONE = "(626) 560-8330";
const EMAIL = "evergrainphotobooth@gmail.com";

/* ---- Packages (live prices from services.json) --------------------- */
const services = readJSON("data/services.json");
const packages = (services.packages || []).map((p) => ({
  name: p.name,
  price: p.price,
  featured: !!(p.featured || p.badge || p.popular),
}));
const pkgLine = packages
  .map((p) => `${p.name} ($${p.price}${p.featured ? ", most popular" : ""})`)
  .join(", ");

/* ---- Main pages ---------------------------------------------------- */
const MAIN_PAGES = [
  ["/", "Home", "Overview of the open-air DSLR photo booth experience"],
  ["/the-booth", "The Booth", "What the booth is, how it works, and what's included"],
  ["/packages", "Packages", "The three rental tiers and full feature comparison"],
  ["/add-ons", "Add-Ons", "Custom templates, backdrops, prints, extra time, and more"],
  ["/gallery", "Gallery", "Real photos from weddings, corporate events, and celebrations"],
  ["/our-story", "Our Story", "Who we are and why we built Evergrain"],
  ["/faq", "FAQ", "Common questions on pricing, space, setup, timing, and coverage"],
  ["/get-started", "Get Started", "Request a quote and check your date"],
  ["/areas-we-serve", "Areas We Serve", "Neighborhoods and regions across LA & OC"],
].filter(([path]) => {
  const f = path === "/" ? "index.html" : `${path.slice(1)}.html`;
  const alt = `${path.slice(1)}/index.html`;
  return existsSync(f) || existsSync(alt);
});

/* ---- Service-area regions ----------------------------------------- */
const titleCase = (slug) =>
  slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const regions = readdirSync("areas-we-serve")
  .filter((f) => f.endsWith(".html") && f !== "index.html" && f !== "category.html")
  .map((f) => f.replace(/\.html$/, ""))
  .sort()
  .map((slug) => ({ slug, name: titleCase(slug) }));

/* ---- Blog (A Thousand Words), grouped by category ----------------- */
const blog = readJSON("data/blog-index.json");
const categories = blog.categories || [];
const posts = blog.posts || [];
// Primary category per post, so each post appears once, under its own section.
const byCategory = new Map(categories.map((c) => [c.slug, []]));
for (const post of posts) {
  const slug = post.category?.slug;
  if (byCategory.has(slug)) byCategory.get(slug).push(post);
}

/* ---- Compose ------------------------------------------------------- */
const lines = [];
const push = (s = "") => lines.push(s);

push("# Evergrain Photobooth");
push();
push(
  "> Evergrain Photobooth is a luxury open-air DSLR photo booth rental serving " +
    "Los Angeles and Orange County. We bring a handcrafted walnut booth, real DSLR " +
    "image quality, studio lighting, curated props, instant sharing, and an on-site " +
    "attendant to weddings, corporate events, birthdays, and brand activations."
);
push();
push(
  "A full page-by-page copy of the site's text for LLMs is available at " +
    `[${U("/llms-full.txt")}](${U("/llms-full.txt")}).`
);
push();

push("## Key facts");
push("- Service: open-air DSLR photo booth rental (setup, on-site attendant, prints, and an online gallery are included)");
push("- Service area: Los Angeles County, Orange County, and surrounding Southern California");
push(`- Packages: ${pkgLine}; add-ons available`);
push(`- Contact: ${PHONE} · ${EMAIL}`);
push(`- Booking: request a quote at ${U("/get-started")}`);
push();

push("## Main pages");
for (const [path, name, desc] of MAIN_PAGES) push(`- [${name}](${U(path)}): ${desc}`);
push();

if (regions.length) {
  push("## Service areas");
  push("Open-air DSLR photo booth rental across these Southern California regions (each page lists the neighborhoods we cover).");
  push(`- [Areas We Serve](${U("/areas-we-serve")}): index of every region and neighborhood we serve`);
  for (const r of regions) push(`- [${r.name}](${U("/areas-we-serve/" + r.slug)})`);
  push();
}

// One H2 section per blog category (spec-compliant: section + link list).
for (const cat of categories) {
  const items = byCategory.get(cat.slug) || [];
  if (!items.length) continue;
  push(`## A Thousand Words — ${cat.name}`);
  if (cat.blurb) push(cat.blurb);
  for (const post of items) push(`- [${post.title}](${U(post.url)})`);
  push();
}

// Reserved section: links an agent may skip when context is tight.
push("## Optional");
push(`- [A Thousand Words (blog home)](${U("/a-thousand-words")}): all guides and inspiration`);
if (existsSync("privacy-policy.html")) push(`- [Privacy Policy](${U("/privacy-policy")})`);
if (existsSync("terms.html")) push(`- [Terms](${U("/terms")})`);
push();

const out = lines.join("\n");
writeFileSync("llms.txt", out);
const linkCount = (out.match(/^- \[/gm) || []).length;
console.log(`Wrote llms.txt (${out.length} bytes, ${linkCount} links, ${posts.length} blog posts).`);
