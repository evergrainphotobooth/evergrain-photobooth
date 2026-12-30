/* =========================================================
   Gallery — infinite marquee rows, alternating scroll direction,
   loaded from the R2 gallery folder.

   Rows are defined by the CMS in js/data/gallery-rows.json:
     { "rows": [ { "id", "format": "2x6|4x6|6x4", "direction":
                   "left|right", "images": ["images/gallery/..."] } ] }
   The CMS decides WHICH photos are in a row; their order is shuffled
   on every page load, so rows never read in filename/number order.
   Each row is a seamless, infinite marquee that fades into the
   background at both edges and pauses while hovered. Every row runs
   at one consistent pace (SPEED px/sec). Clicking a photo opens a
   lightbox; that row stays frozen until the viewer closes it
   (× button, click outside the image, or Esc).

   If the config is missing, it falls back to the legacy behaviour:
   bucket images by the <size>_ prefix in their filename and lay them
   out as 2x6 ← / 4x6 → / 6x4 ← / 6x4 → (also shuffled).
   ========================================================= */
(function () {
  const mount = document.querySelector("[data-gallery-marquees]");
  if (!mount) return;

  const R2 = "https://pub-09ff8dfde6ef4e79bf4d6b9a00d6737d.r2.dev";
  const GALLERY_PREFIX = "images/gallery/";

  // Gentle, consistent marquee pace across every row, in pixels/second.
  const SPEED = 20;

  const encKey = (key) => key.split("/").map(encodeURIComponent).join("/");
  const baseOf = (key) => key.split("/").pop();
  // Pre-generated thumbnails live under thumbs/gallery/<file> for images in the
  // gallery folder; anything else loads its full object directly.
  const thumbUrl = (key) =>
    key.startsWith(GALLERY_PREFIX)
      ? `${R2}/thumbs/gallery/${encodeURIComponent(baseOf(key))}`
      : `${R2}/${encKey(key)}`;
  const fullUrl = (key) => `${R2}/${encKey(key)}`;

  // "6x4_Dominic's_1st_birthday_6.jpg" -> "Dominic's 1st birthday"
  const label = (key) =>
    baseOf(key)
      .replace(/^\d+x\d+_/i, "")
      .replace(/_\d+\.[^.]+$/, "")
      .replace(/\.[^.]+$/, "")
      .replace(/_/g, " ")
      .trim();

  const itemHTML = (key) =>
    `<figure class="gm-item" data-full="${fullUrl(key).replace(/"/g, "&quot;")}">` +
      `<img src="${thumbUrl(key)}" data-fallback="${fullUrl(key)}" ` +
      `onerror="this.onerror=null;this.src=this.dataset.fallback" ` +
      `alt="${label(key).replace(/"/g, "&quot;")}" ` +
      `loading="lazy" decoding="async" draggable="false" /></figure>`;

  // Build one marquee row: two copies of the items so the -50% loop is seamless.
  // Duration is derived from one copy's width → every row shares one pace.
  function renderRow(el, keys, dir) {
    if (!el) return;
    if (!keys.length) { el.style.display = "none"; return; }
    const one = keys.map(itemHTML).join("");
    el.innerHTML = `<div class="gm-track">${one}${one}</div>`;
    const track = el.querySelector(".gm-track");
    track.style.setProperty("--dir", dir === "right" ? "reverse" : "normal");
    const setWidth = track.scrollWidth / 2;
    track.style.setProperty("--dur", Math.max(24, setWidth / SPEED) + "s");
    if (TOUCH) addDrifter(el, track, keys.length, dir);
  }

  /* ---------------- Touch screens ----------------
     On phones/tablets each row is a native horizontal scroller (see
     .gm--touch in pages.css). We drift it by scrollLeft at the same pace,
     pause while the visitor touches or swipes, and wrap seamlessly between
     the two identical copies of the items. */
  const TOUCH = window.matchMedia("(hover: none), (pointer: coarse)").matches;
  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const RESUME_MS = 2500;
  const drifters = [];
  if (TOUCH) mount.classList.add("gm--touch");

  function addDrifter(row, track, count, dir) {
    const d = { row, track, count, step: dir === "right" ? -1 : 1, period: 0, pos: 0, set: -1, holdUntil: 0, touching: false, visible: true };
    const measure = () => {
      const items = track.children;
      d.period = items[count] ? items[count].offsetLeft - items[0].offsetLeft : 0;
    };
    measure();
    d.pos = d.step < 0 ? d.period : 0;
    track.scrollLeft = d.set = Math.round(d.pos);
    const hold = () => { d.holdUntil = performance.now() + RESUME_MS; };
    track.addEventListener("touchstart", () => { d.touching = true; }, { passive: true });
    track.addEventListener("touchend", () => { d.touching = false; hold(); }, { passive: true });
    track.addEventListener("touchcancel", () => { d.touching = false; hold(); }, { passive: true });
    track.addEventListener("scroll", () => {
      // Ignore the scroll events our own drift causes; anything else is the visitor.
      if (Math.abs(track.scrollLeft - d.set) > 2) { d.set = -1; hold(); }
    }, { passive: true });
    window.addEventListener("resize", measure);
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(([e]) => { d.visible = e.isIntersecting; }).observe(row);
    }
    drifters.push(d);
    if (drifters.length === 1 && !REDUCED) requestAnimationFrame(tick);
  }

  let last = 0;
  function tick(now) {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    for (const d of drifters) {
      if (!d.period || !d.visible || d.touching || now < d.holdUntil || d.row.classList.contains("is-frozen")) continue;
      if (d.set === -1) d.pos = d.track.scrollLeft; // pick up where the visitor left it
      d.pos += d.step * SPEED * dt;
      if (d.pos >= d.period) d.pos -= d.period;
      if (d.pos < 0) d.pos += d.period;
      d.track.scrollLeft = d.pos;
      d.set = d.track.scrollLeft;
    }
    requestAnimationFrame(tick);
  }

  /* ---------------- Lightbox ---------------- */
  const lb = document.querySelector("[data-gm-lightbox]");
  const lbImg = document.querySelector("[data-gm-lightbox-img]");
  let frozenRow = null;

  function openLightbox(fig) {
    if (!lb || !lbImg) return;
    const imgEl = fig.querySelector("img");
    lbImg.src = fig.getAttribute("data-full") || imgEl?.src || "";
    lbImg.onerror = () => { lbImg.onerror = null; lbImg.src = imgEl?.currentSrc || imgEl?.src || ""; };
    lbImg.alt = imgEl?.alt || "";
    frozenRow = fig.closest(".gm-row");
    frozenRow?.classList.add("is-frozen");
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

  /* ---------------- Data ---------------- */
  async function loadConfig() {
    try {
      const r = await fetch("/js/data/gallery-rows.json", { cache: "no-cache" });
      if (!r.ok) return null;
      const d = await r.json();
      return Array.isArray(d.rows) && d.rows.length ? d.rows : null;
    } catch (e) { return null; }
  }

  async function loadManifestKeys() {
    const res = await fetch("/js/data/media-manifest.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("Gallery list failed: " + res.status);
    return ((await res.json()).gallery || []).filter((n) => /\.(jpe?g|png|webp|avif)$/i.test(n));
  }

  // Legacy layout when no config exists: bucket by <size>_ prefix, newest first.
  function fallbackRows(names) {
    const parse = (n) => {
      const m = n.match(/^(\d+x\d+)_.*?_(\d+)\.[^.]+$/i);
      if (m) return { name: n, fmt: m[1].toLowerCase(), index: Number(m[2]) };
      const f = (n.match(/^(\d+x\d+)_/i) || [])[1];
      return f ? { name: n, fmt: f.toLowerCase(), index: 0 } : null;
    };
    const byFmt = { "2x6": [], "4x6": [], "6x4": [] };
    names.map(parse).forEach((p) => { if (p && byFmt[p.fmt]) byFmt[p.fmt].push(p); });
    Object.values(byFmt).forEach((a) => a.sort((x, y) => y.index - x.index));
    const toKeys = (arr) => arr.map((p) => GALLERY_PREFIX + p.name);
    const a = [], b = [];
    byFmt["6x4"].forEach((p, i) => (i % 2 === 0 ? a : b).push(p));
    return [
      { format: "2x6", direction: "left",  images: toKeys(byFmt["2x6"]) },
      { format: "4x6", direction: "right", images: toKeys(byFmt["4x6"]) },
      { format: "6x4", direction: "left",  images: toKeys(a) },
      { format: "6x4", direction: "right", images: toKeys(b) },
    ];
  }

  // Fisher–Yates; returns a new array.
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function renderRows(rows) {
    mount.innerHTML = "";
    let dirFlip = "left";
    rows.forEach((row) => {
      const fmt = ["2x6", "4x6", "6x4"].includes(row.format) ? row.format : "6x4";
      const dir = row.direction === "left" || row.direction === "right" ? row.direction : dirFlip;
      dirFlip = dirFlip === "left" ? "right" : "left";
      const keys = shuffle((row.images || []).filter((k) => typeof k === "string" && k));
      if (!keys.length) return;
      const el = document.createElement("div");
      el.className = `gm-row gm-row--${fmt}`;
      mount.appendChild(el);
      renderRow(el, keys, dir);
    });
    mount.removeAttribute("aria-busy");
  }

  (async () => {
    const cfg = await loadConfig();
    if (cfg) { renderRows(cfg); return; }
    try {
      renderRows(fallbackRows(await loadManifestKeys()));
    } catch (e) {
      mount.removeAttribute("aria-busy"); // fail quietly
    }
  })();
})();
