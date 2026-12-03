/* =========================================================
   Gallery — four infinite marquee rows, alternating scroll
   direction (← → ← →), loaded from the R2 gallery folder.

   Filenames follow  <size>_<name>_<index>.<ext>  e.g.
   "2x6_wine_o_clock_2.jpg", "6x4_Family_4.jpg".

   • Row 1 — every 2x6 file  (scrolls left)
   • Row 2 — every 4x6 file  (scrolls right)
   • Row 3 — half the 6x4 files (scrolls left)
   • Row 4 — the other half   (scrolls right)

   Each row is a seamless, infinite marquee that fades into the
   background at both edges and pauses while hovered. Every row
   runs at one consistent pace (SPEED px/sec). Clicking a photo
   opens a lightbox; while it's open that row stays frozen until
   the viewer closes it (× button, click outside the image, or Esc).

   Photos are ordered by their trailing index with the NEWEST
   (highest index) on the LEFT, so dropping in a higher-numbered
   photo makes it appear first — no code change.
   ========================================================= */
(function () {
  const mount = document.querySelector("[data-gallery-marquees]");
  if (!mount) return;

  const R2 = "https://pub-09ff8dfde6ef4e79bf4d6b9a00d6737d.r2.dev";

  // Gentle, consistent marquee pace across every row, in pixels/second.
  // Lower = slower.
  const SPEED = 20;

  // Pre-generated thumbnails live in R2 under thumbs/gallery/<file>
  // (pixel-identical to the former Supabase on-the-fly render). The
  // original is used as a fallback if a thumbnail hasn't been generated.
  const thumb = (name) => `${R2}/thumbs/gallery/${encodeURIComponent(name)}`;
  const full = (name) => `${R2}/images/gallery/${encodeURIComponent(name)}`;

  // "6x4_Dominic's_1st_birthday_6.jpg" -> "Dominic's 1st birthday"
  const label = (name) =>
    name
      .replace(/^\d+x\d+_/i, "")
      .replace(/_\d+\.[^.]+$/, "")
      .replace(/_/g, " ")
      .trim();

  // -> { name, fmt: "2x6", index: 6 } or null
  const parse = (name) => {
    const m = name.match(/^(\d+x\d+)_.*?_(\d+)\.[^.]+$/i);
    if (m) return { name, fmt: m[1].toLowerCase(), index: Number(m[2]) };
    const f = (name.match(/^(\d+x\d+)_/i) || [])[1];
    return f ? { name, fmt: f.toLowerCase(), index: 0 } : null;
  };

  async function listFiles() {
    const res = await fetch("/js/data/media-manifest.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("Gallery list failed: " + res.status);
    const names = (await res.json()).gallery || [];
    return names.filter((n) => /\.(jpe?g|png|webp|avif)$/i.test(n));
  }

  const itemHTML = (it) =>
    `<figure class="gm-item" data-name="${it.name.replace(/"/g, "&quot;")}">` +
      `<img src="${thumb(it.name)}" data-full="${full(it.name)}" ` +
      `onerror="this.onerror=null;this.src=this.dataset.full" ` +
      `alt="${label(it.name).replace(/"/g, "&quot;")}" ` +
      `loading="lazy" decoding="async" draggable="false" /></figure>`;

  // Build one marquee row: two copies of the items so the -50% loop is
  // seamless. Duration is derived from the real width of one copy, so every
  // row moves at the same gentle pace regardless of how many photos it holds.
  function renderRow(el, items, dir) {
    if (!el) return;
    if (!items.length) { el.style.display = "none"; return; }
    const one = items.map(itemHTML).join("");
    el.innerHTML = `<div class="gm-track">${one}${one}</div>`;
    const track = el.querySelector(".gm-track");
    track.style.setProperty("--dir", dir === "right" ? "reverse" : "normal");
    const setWidth = track.scrollWidth / 2;
    track.style.setProperty("--dur", Math.max(24, setWidth / SPEED) + "s");
  }

  /* ---------------- Lightbox ---------------- */
  const lb = document.querySelector("[data-gm-lightbox]");
  const lbImg = document.querySelector("[data-gm-lightbox-img]");
  let frozenRow = null;

  function openLightbox(fig) {
    if (!lb || !lbImg) return;
    const name = fig.getAttribute("data-name");
    const imgEl = fig.querySelector("img");
    lbImg.src = full(name);
    lbImg.onerror = () => { lbImg.onerror = null; lbImg.src = imgEl?.currentSrc || thumb(name); };
    lbImg.alt = imgEl?.alt || "";
    frozenRow = fig.closest(".gm-row");
    frozenRow?.classList.add("is-frozen"); // keep THIS row paused while open
    lb.hidden = false;
    requestAnimationFrame(() => lb.classList.add("is-open"));
    document.body.style.overflow = "hidden";
  }
  function closeLightbox() {
    if (!lb) return;
    lb.classList.remove("is-open");
    frozenRow?.classList.remove("is-frozen");
    frozenRow = null;
    document.body.style.overflow = "";
    setTimeout(() => { lb.hidden = true; lbImg?.removeAttribute("src"); }, 180);
  }
  if (lb) {
    mount.addEventListener("click", (e) => {
      const fig = e.target.closest(".gm-item");
      if (fig) openLightbox(fig);
    });
    document.querySelector("[data-gm-lightbox-close]")?.addEventListener("click", closeLightbox);
    lb.addEventListener("click", (e) => { if (e.target === lb) closeLightbox(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && lb.classList.contains("is-open")) closeLightbox(); });
  }

  (async () => {
    let files;
    try {
      files = await listFiles();
    } catch (err) {
      mount.removeAttribute("aria-busy");
      return; // fail quietly
    }

    const byFmt = { "2x6": [], "4x6": [], "6x4": [] };
    files.map(parse).forEach((p) => { if (p && byFmt[p.fmt]) byFmt[p.fmt].push(p); });
    // Newest (highest index) first → shows on the left.
    Object.values(byFmt).forEach((a) => a.sort((x, y) => y.index - x.index));

    // Row 1 ← left, Row 2 → right, Row 3 ← left, Row 4 → right
    renderRow(mount.querySelector('[data-gal-row="2x6"]'), byFmt["2x6"], "left");
    renderRow(mount.querySelector('[data-gal-row="4x6"]'), byFmt["4x6"], "right");
    const rowA = [], rowB = [];
    byFmt["6x4"].forEach((p, i) => (i % 2 === 0 ? rowA : rowB).push(p));
    renderRow(mount.querySelector('[data-gal-row="6x4-a"]'), rowA, "left");
    renderRow(mount.querySelector('[data-gal-row="6x4-b"]'), rowB, "right");

    mount.removeAttribute("aria-busy");
  })();
})();
