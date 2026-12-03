/* =========================================================
   Page header editor (CMS)

   Drop <div data-page-header="<key>" data-ph-label="Gallery"
          data-ph-path="/gallery"></div> at the top of a CMS page and
   include this script. It renders a card with the public page's hero
   H1 + subheader, loaded from data/settings.json (pageHeaders.<key>)
   and saved back through /api/admin/settings. The public page patches
   its hero at runtime via js/site-settings.js (data-cms-h1/-lede).

   Several editors can live on one page (e.g. Services → packages +
   add-ons); each saves independently with a read-modify-write so it
   never clobbers the others.
   ========================================================= */
(function () {
  const mounts = [...document.querySelectorAll("[data-page-header]")];
  if (!mounts.length) return;

  const API = "/api/admin/settings";
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  async function getSettings() {
    const r = await fetch(API, { cache: "no-cache" });
    if (!r.ok) throw new Error(`Couldn't load settings (${r.status})`);
    const d = await r.json();
    return d.settings || {};
  }
  async function putPageHeaders(pageHeaders) {
    const r = await fetch(API, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: { pageHeaders } }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Save failed (${r.status})`);
    return d;
  }

  function render(mount) {
    const key = mount.getAttribute("data-page-header");
    const label = mount.getAttribute("data-ph-label") || "";
    const path = mount.getAttribute("data-ph-path") || "";
    mount.innerHTML = `
      <div class="admin-card">
        <div class="card-head" style="display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap;margin-bottom:1rem;">
          <div>
            <h2 class="admin-card__title" style="margin:0;">Page header${label ? " — " + esc(label) : ""}</h2>
            <p style="margin:.15rem 0 0;font-size:.85rem;color:var(--gray-500);">The big title &amp; intro at the top of ${path ? `<a href="${esc(path)}" target="_blank" rel="noopener">${esc(path)}</a>` : "the page"}.</p>
          </div>
          <div style="display:flex;align-items:center;gap:.6rem;">
            <span class="text-meta" data-ph-status></span>
            <button type="button" class="btn btn--primary btn--sm" data-ph-save disabled>Save header</button>
          </div>
        </div>
        <div class="field">
          <label class="field__label">Heading (H1)</label>
          <input class="field__input" data-ph-h1 type="text" placeholder="Page heading" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label class="field__label">Subheader</label>
          <textarea class="field__textarea" data-ph-lede rows="2" placeholder="Short intro line under the heading"></textarea>
        </div>
      </div>`;

    const h1 = mount.querySelector("[data-ph-h1]");
    const lede = mount.querySelector("[data-ph-lede]");
    const saveBtn = mount.querySelector("[data-ph-save]");
    const statusEl = mount.querySelector("[data-ph-status]");
    let saved = { h1: "", lede: "" };

    const dirty = () => h1.value !== saved.h1 || lede.value !== saved.lede;
    const refresh = () => { saveBtn.disabled = !dirty(); if (dirty()) { statusEl.textContent = "Unsaved changes"; statusEl.style.color = "#B4462F"; } };
    h1.addEventListener("input", refresh);
    lede.addEventListener("input", refresh);

    return { key, h1, lede, saveBtn, statusEl, setSaved(v) { saved = v; }, isDirty: dirty };
  }

  const editors = mounts.map(render);

  // Load current values into every editor.
  (async () => {
    try {
      const s = await getSettings();
      const ph = s.pageHeaders || {};
      editors.forEach((ed) => {
        const v = ph[ed.key] || {};
        ed.h1.value = v.h1 || "";
        ed.lede.value = v.lede || "";
        ed.setSaved({ h1: ed.h1.value, lede: ed.lede.value });
        ed.saveBtn.disabled = true;
      });
    } catch (e) {
      editors.forEach((ed) => { ed.statusEl.style.color = "#B4462F"; ed.statusEl.textContent = e.message; });
    }
  })();

  // Wire saves (read-modify-write so editors don't clobber one another).
  editors.forEach((ed) => {
    ed.saveBtn.addEventListener("click", async () => {
      ed.saveBtn.disabled = true;
      const orig = ed.saveBtn.textContent;
      ed.saveBtn.textContent = "Saving…";
      ed.statusEl.style.color = "var(--gray-600)";
      ed.statusEl.textContent = "Saving…";
      try {
        const s = await getSettings();
        const ph = { ...(s.pageHeaders || {}) };
        ph[ed.key] = { h1: ed.h1.value.trim(), lede: ed.lede.value.trim() };
        await putPageHeaders(ph);
        ed.setSaved({ h1: ed.h1.value, lede: ed.lede.value });
        ed.statusEl.style.color = "#2F7A4F";
        ed.statusEl.textContent = "✓ Saved — live on the site in about a minute.";
      } catch (e) {
        ed.statusEl.style.color = "#B4462F";
        ed.statusEl.textContent = e.message || "Save failed";
        ed.saveBtn.disabled = false;
      } finally {
        ed.saveBtn.textContent = orig;
      }
    });
  });
})();
