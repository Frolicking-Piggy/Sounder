/**
 * SounderDashboard — Multi-website manager, Category Targeting Picker,
 * Auto-updating Banner Embed Code, Live Auto-Rotating Preview,
 * PayPal Billing, and Friendly Banner Activity Summary.
 */
(function (global) {
  'use strict';

  const Store = global.SounderStore;
  const Widget = global.SounderWidget;

  let currentUser = null;
  let configData = null;
  let allActiveCompanies = [];
  let selectedCompanyId = null;
  let categoryChangeSeq = 0;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function activeSectionName() {
    return document.querySelector('.tab-panel.active')?.getAttribute('data-panel') || 'companies';
  }

  function sectionErrorEl(section) {
    const name = section || activeSectionName();
    if (name === 'billing') return document.getElementById('billing-error');
    if (name === 'analytics') return document.getElementById('analytics-error');
    if (name === 'account') return document.getElementById('account-error');
    return document.getElementById('companies-error');
  }

  function showToast(text, kind = 'success', section) {
    if (kind === 'error' || kind === 'warn') {
      const err = sectionErrorEl(section);
      if (err) {
        err.hidden = false;
        err.textContent = text;
        err.scrollIntoView({ block: 'nearest' });
        return;
      }
    }
    const el = document.getElementById('dash-toast');
    if (!el) return;
    el.className = `alert alert-${kind}`;
    el.textContent = text;
    el.hidden = false;
    clearTimeout(el._timer);
    el._timer = setTimeout(() => { el.hidden = true; }, 5000);
  }

  function clearSectionErrors() {
    ['billing-error', 'companies-error', 'analytics-error', 'account-error'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.hidden = true;
        el.textContent = '';
      }
    });
  }

  function getSelectedCompany() {
    if (!currentUser || !Array.isArray(currentUser.companies) || !currentUser.companies.length) return null;
    return currentUser.companies.find(c => c.id === selectedCompanyId) || currentUser.companies[0];
  }

  async function persistUser(toastMsg) {
    try {
      currentUser = await Store.saveAccount(currentUser);
      currentUser.handle = currentUser.username || currentUser.handle;
    } catch (err) {
      showToast(err.message || 'Could not save your account.', 'error', 'companies');
      return;
    }
    allActiveCompanies = await Store.getAllActiveCompanies();
    syncAllViews();
    if (toastMsg) showToast(toastMsg, 'success');
  }

  function initTabs() {
    const btns = document.querySelectorAll('.tab-btn[data-tab]');
    const panels = document.querySelectorAll('.tab-panel[data-panel]');
    btns.forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab');
        btns.forEach(b => b.classList.toggle('active', b === btn));
        panels.forEach(p => p.classList.toggle('active', p.getAttribute('data-panel') === target));
        if (target === 'analytics') {
          if (!canOpenAnalytics()) {
            showToast('Banner activity is included with Dominant Hogs and Matriarchs.', 'warn', 'analytics');
            document.querySelector('.tab-btn[data-tab="companies"]')?.click();
            return;
          }
          renderAnalytics();
        }
      });
    });
  }

  function renderHeader() {
    const nameEl = document.getElementById('dash-user-name');
    const metaEl = document.getElementById('dash-user-meta');
    const tierBadge = document.getElementById('dash-tier-badge');
    const tierInfo = configData?.tiers?.[currentUser.tier] || { name: currentUser.tier, weight: 1 };

    if (nameEl) nameEl.textContent = `${currentUser.name} (@${currentUser.username || currentUser.handle})`;
    if (metaEl) metaEl.textContent = `${currentUser.email || ''} · ${(currentUser.companies || []).length} website${(currentUser.companies || []).length === 1 ? '' : 's'} in your Sounder account`;
    if (tierBadge) {
      const cls = currentUser.tier === 'matriarch' ? 'pill pill-matriarch' : (currentUser.tier === 'dominant_hog' ? 'pill pill-dominant' : 'pill pill-subordinate');
      tierBadge.className = cls;
      tierBadge.textContent = `${tierInfo.name} · ${tierInfo.weight}× Share`;
    }
  }

  function renderCompanyPills() {
    const grid = document.getElementById('business-overview-grid');
    const wrap = document.getElementById('company-pills');
    if (!Array.isArray(currentUser.companies) || !currentUser.companies.length) {
      if (grid) {
        grid.innerHTML = `<div class="comic-card" style="grid-column:1/-1;text-align:center;"><h3>No websites added yet</h3><p class="form-help">Click <strong>+ Add Website / Business</strong> to add your first business. You can sign in and use the account before a website is added.</p></div>`;
      }
      if (wrap) wrap.innerHTML = '';
      const inlineAdd = document.getElementById('btn-add-company-inline');
      if (inlineAdd) inlineAdd.textContent = '+ Add Website / Business';
      return;
    }
    const active = getSelectedCompany();
    selectedCompanyId = active ? active.id : null;
    const inlineAdd = document.getElementById('btn-add-company-inline');
    if (inlineAdd) inlineAdd.textContent = '+ Add Another Website';

    if (grid) {
      grid.innerHTML = currentUser.companies.map(co => {
        const isSelected = co.id === selectedCompanyId;
        const offerings = Array.isArray(co.offerings) ? co.offerings : [];
        const tagsHtml = offerings.length
          ? offerings.slice(0, 4).map(o => `<span class="biz-product-tag">${esc(o.title)}</span>`).join('') +
            (offerings.length > 4 ? `<span class="biz-product-tag">+${offerings.length - 4} more</span>` : '')
          : `<span class="form-help" style="margin:0;">No products added yet — click Edit to add items</span>`;

        return `
          <article class="business-overview-card ${isSelected ? 'active' : ''} ${co.status === 'paused' ? 'paused' : ''}" data-biz-card="${esc(co.id)}">
            <div>
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
                <span class="company-logo-box" style="width:40px;height:40px;">
                  <img src="./assets/img/${esc(co.logo || 'boar.svg')}" alt="" width="24" height="24" />
                </span>
                <div style="min-width:0;flex:1;">
                  <strong style="display:block;font-family:var(--font-display);font-size:1.1rem;line-height:1.15;">${esc(co.name)}</strong>
                  <span style="font-size:0.78rem;color:var(--ink-soft);">${esc(co.category)} · ${co.status === 'paused' ? 'Paused' : 'Live'}</span>
                </div>
              </div>
              <div style="font-size:0.78rem;font-weight:700;color:var(--pine);margin-bottom:6px;">
                ${offerings.length} unique product${offerings.length === 1 ? '' : 's'} / service${offerings.length === 1 ? '' : 's'}
              </div>
              <div class="biz-product-tags">${tagsHtml}</div>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:8px;border-top:1px solid rgba(31,27,22,0.12);">
              <span style="font-size:0.78rem;color:var(--ink-soft);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(co.url.replace(/^https?:\/\//, ''))}</span>
              <button type="button" class="btn btn-sm ${isSelected ? 'btn-primary' : 'btn-ghost'} btn-select-biz" data-company-id="${esc(co.id)}">
                ${isSelected ? 'Editing ✓' : 'Edit & Products'}
              </button>
            </div>
          </article>
        `;
      }).join('');

      grid.querySelectorAll('.btn-select-biz').forEach(btn => {
        btn.addEventListener('click', () => {
          selectedCompanyId = btn.getAttribute('data-company-id');
          renderCompanyPills();
          populateCompanyForm();
          renderCategoryPicker();
          renderLivePreviewAndEmbed();
        });
      });
    }

    if (wrap) {
      wrap.innerHTML = currentUser.companies.map(co => `
        <button type="button"
          class="company-pill-btn ${co.id === selectedCompanyId ? 'active' : ''} ${co.status === 'paused' ? 'paused' : ''}"
          data-company-id="${esc(co.id)}">
          <img src="./assets/img/${esc(co.logo || 'boar.svg')}" alt="" width="20" height="20" />
          <span>${esc(co.name)}</span>
          ${co.status === 'paused' ? '<small>(Paused)</small>' : ''}
        </button>
      `).join('');
    }
  }

  /* ================= Interactive Category Picker & Live Snippet Updater ================= */
  function renderCategoryPicker() {
    const wrap = document.getElementById('dash-category-chips');
    const summaryEl = document.getElementById('dash-category-match-summary');
    const co = getSelectedCompany();
    if (!wrap) return;
    if (!co) {
      wrap.innerHTML = '';
      if (summaryEl) summaryEl.textContent = 'Add a website to choose partner categories.';
      return;
    }

    const categories = Array.isArray(configData?.categories) ? configData.categories : [];
    const selected = Array.isArray(co.bannerConfig?.selectedCategories) ? co.bannerConfig.selectedCategories : [];
    const isAll = selected.length === 0;

    const chipsHtml = [
      `<label class="category-chip ${isAll ? 'selected-all' : ''}" data-cat-chip="__all__">
        <input type="checkbox" value="__all__" ${isAll ? 'checked' : ''} />
        <span>All Categories</span>
      </label>`,
      ...categories.map(cat => {
        const checked = selected.includes(cat);
        return `
          <label class="category-chip ${checked ? 'selected' : ''}" data-cat-chip="${esc(cat)}">
            <input type="checkbox" value="${esc(cat)}" ${checked ? 'checked' : ''} />
            <span>${esc(cat)}</span>
          </label>
        `;
      })
    ].join('');

    wrap.innerHTML = chipsHtml;

    wrap.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', async () => {
        const mySeq = ++categoryChangeSeq;
        co.bannerConfig = co.bannerConfig || {};
        if (cb.value === '__all__') {
          co.bannerConfig.selectedCategories = [];
        } else {
          const cur = new Set(co.bannerConfig.selectedCategories || []);
          if (cb.checked) cur.add(cb.value);
          else cur.delete(cb.value);
          co.bannerConfig.selectedCategories = Array.from(cur);
        }
        currentUser = Store.saveUserOverride(currentUser);
        const latestCompanies = await Store.getAllActiveCompanies();
        if (mySeq !== categoryChangeSeq) return;
        allActiveCompanies = latestCompanies;
        renderCategoryPicker();
        renderLivePreviewAndEmbed();
      });
    });

    if (summaryEl) {
      const matching = getPreviewPoolForCompany(co);
      const uniqueOwners = new Set(matching.map(c => c.ownerHandle)).size;
      const catLabel = selected.length ? selected.join(', ') : 'All Categories';
      summaryEl.textContent = `Showing ${matching.length} partner business${matching.length === 1 ? '' : 'es'} across ${uniqueOwners} pack member${uniqueOwners === 1 ? '' : 's'} for: ${catLabel}.`;
    }
  }

  function getPreviewPoolForCompany(co) {
    const selectedCats = Array.isArray(co.bannerConfig?.selectedCategories) ? co.bannerConfig.selectedCategories : [];
    let pool = Widget.filterByCategories(allActiveCompanies, selectedCats);
    const withoutSelf = pool.filter(c => c.slug !== co.slug);
    if (withoutSelf.length > 0) pool = withoutSelf;
    return pool.length ? pool : allActiveCompanies;
  }

  function renderOfferingsRows(co) {
    const container = document.getElementById('offerings-list');
    if (!container) return;
    const offerings = Array.isArray(co.offerings) ? co.offerings : [];
    const headingEl = document.getElementById('offerings-heading');
    if (headingEl) {
      headingEl.textContent = `Products & Services for ${co.name} (${offerings.length} item${offerings.length === 1 ? '' : 's'})`;
    }

    const maxShown = currentUser.tier === 'matriarch' ? 4 : (currentUser.tier === 'dominant_hog' ? 3 : 0);
    const tierHint = currentUser.tier === 'subordinate_hog'
      ? 'Subordinate Hog banners stay slim without a pop-down drawer, but every product you save here appears in the Pack Directory and showcases automatically if you switch to Dominant Hogs (top 3) or Matriarchs (top 4).'
      : `Your top ${maxShown} products appear inside ${co.name}’s hover/tap Showcase Drawer — use the ↑ and ↓ buttons to choose which items appear first.`;

    const hintEl = document.getElementById('offerings-tier-hint');
    if (hintEl) hintEl.textContent = tierHint;

    if (!offerings.length) {
      container.innerHTML = `<p class="form-help">No products or services added for <strong>${esc(co.name)}</strong> yet. Click <strong>+ Add Product / Service</strong> to create its own unique product catalog.</p>`;
      return;
    }

    container.innerHTML = offerings.map((o, idx) => `
      <div class="offering-editor-row" data-off-idx="${idx}">
        <div class="form-grid">
          <div class="form-field">
            <label>Item #${idx + 1} Name</label>
            <input type="text" class="off-title" value="${esc(o.title)}" placeholder="e.g. Starter Gift Box" />
          </div>
          <div class="form-field">
            <label>Price or Offer</label>
            <input type="text" class="off-price" value="${esc(o.price)}" placeholder="e.g. $15/mo or Free" />
          </div>
          <div class="form-field">
            <label>Short Benefit</label>
            <input type="text" class="off-sub" value="${esc(o.subtitle)}" placeholder="One quick line explaining why people love it" />
          </div>
          <div class="form-field">
            <label>Link Address</label>
            <input type="url" class="off-url" value="${esc(o.url)}" placeholder="https://..." />
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-top:4px;">
          <select class="off-tag" style="max-width:170px;">
            <option value="Product" ${o.tag === 'Product' ? 'selected' : ''}>Product</option>
            <option value="Service" ${o.tag === 'Service' ? 'selected' : ''}>Service</option>
            <option value="Feature" ${o.tag === 'Feature' ? 'selected' : ''}>Feature</option>
            <option value="Deal" ${o.tag === 'Deal' ? 'selected' : ''}>Deal</option>
          </select>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <button type="button" class="btn btn-sm btn-ghost off-move-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} aria-label="Move item up">↑</button>
            <button type="button" class="btn btn-sm btn-ghost off-move-down" data-idx="${idx}" ${idx === offerings.length - 1 ? 'disabled' : ''} aria-label="Move item down">↓</button>
            <button type="button" class="btn btn-sm btn-coral off-remove" data-idx="${idx}">Remove</button>
          </div>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('.off-move-up').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.getAttribute('data-idx'));
        const synced = syncFormFieldsIntoCompany();
        if (!synced) return;
        if (i > 0 && i < synced.offerings.length) {
          [synced.offerings[i - 1], synced.offerings[i]] = [synced.offerings[i], synced.offerings[i - 1]];
          await persistUser(`Reordered products for "${synced.name}".`);
        }
      });
    });

    container.querySelectorAll('.off-move-down').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.getAttribute('data-idx'));
        const synced = syncFormFieldsIntoCompany();
        if (!synced) return;
        if (i >= 0 && i < synced.offerings.length - 1) {
          [synced.offerings[i], synced.offerings[i + 1]] = [synced.offerings[i + 1], synced.offerings[i]];
          await persistUser(`Reordered products for "${synced.name}".`);
        }
      });
    });

    container.querySelectorAll('.off-remove').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.getAttribute('data-idx'));
        const synced = syncFormFieldsIntoCompany();
        if (!synced) return;
        synced.offerings.splice(i, 1);
        await persistUser(`Removed product from "${synced.name}".`);
      });
    });
  }

  function populateCompanyForm() {
    const editorWrap = document.getElementById('company-editor-wrap');
    const co = getSelectedCompany();
    if (!co) {
      if (editorWrap) editorWrap.hidden = true;
      return;
    }
    if (editorWrap) editorWrap.hidden = false;

    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v == null ? '' : v; };
    const t = Array.isArray(co.taglines) ? co.taglines : [co.tagline || ''];
    const ad = co.adSlot || {};
    const cfg = co.bannerConfig || {};

    setVal('co-name', co.name);
    setVal('co-url', co.url);
    setVal('co-package', co.packageName || '');
    setVal('co-category', co.category);
    setVal('co-logo', co.logo || 'boar.svg');
    setVal('co-tagline-a', t[0] || co.tagline || '');
    setVal('co-tagline-b', t[1] || '');
    setVal('co-tagline-c', t[2] || '');
    setVal('co-perk', co.perk || '');
    setVal('co-cta', co.ctaLabel || 'Visit');
    setVal('co-badge', co.badgeText || '');

    setVal('ad-mode', ad.mode || 'open');
    setVal('ad-sponsor-name', ad.sponsorName || '');
    setVal('ad-headline', ad.headline || '');
    setVal('ad-cta', ad.ctaLabel || '');
    setVal('ad-url', ad.url || '');
    setVal('ad-rate', ad.rate || '$99/mo');
    setVal('ad-booking-url', ad.bookingUrl || '');

    setVal('cfg-position', cfg.position || 'top');
    setVal('cfg-theme', cfg.theme || 'auto');
    setVal('cfg-rotate-interval', String(cfg.rotateIntervalSec || 7));
    setVal('cfg-accent', cfg.accentColor || '#FF5A5F');
    setVal('cfg-bg', cfg.bgColor || '#FFF8E7');
    setVal('cfg-font', cfg.fontStyle || 'fredoka');
    setVal('cfg-hide-paths', (cfg.hidePaths || []).join(', '));
    setVal('cfg-announcement', cfg.announcement || '');
    setVal('cfg-sponsor-bar', cfg.sponsorBarUrl || '');

    const pauseBtn = document.getElementById('btn-toggle-pause');
    if (pauseBtn) {
      pauseBtn.textContent = co.status === 'paused' ? 'Resume Listing' : 'Pause Listing';
    }

    renderOfferingsRows(co);
  }

  function readOfferingsFromForm() {
    const rows = document.querySelectorAll('#offerings-list .offering-editor-row');
    const out = [];
    rows.forEach(row => {
      const title = row.querySelector('.off-title')?.value?.trim() || '';
      if (!title) return;
      out.push({
        title,
        price: row.querySelector('.off-price')?.value?.trim() || '',
        subtitle: row.querySelector('.off-sub')?.value?.trim() || '',
        url: row.querySelector('.off-url')?.value?.trim() || '',
        tag: row.querySelector('.off-tag')?.value || 'Product'
      });
    });
    return out.slice(0, 12);
  }

  function syncFormFieldsIntoCompany() {
    const co = getSelectedCompany();
    if (!co) return null;

    const getVal = id => (document.getElementById(id)?.value || '').trim();
    const taglines = [getVal('co-tagline-a'), getVal('co-tagline-b'), getVal('co-tagline-c')].filter(Boolean);

    const updated = Store.normalizeCompany({
      ...co,
      name: getVal('co-name') || co.name,
      slug: Store.slugify(getVal('co-name') || co.slug),
      url: getVal('co-url') || co.url,
      packageName: getVal('co-package'),
      category: getVal('co-category') || co.category,
      logo: getVal('co-logo') || 'boar.svg',
      tagline: taglines[0] || co.tagline,
      taglines: taglines.length ? taglines : [co.tagline],
      perk: getVal('co-perk'),
      ctaLabel: getVal('co-cta') || 'Visit',
      badgeText: getVal('co-badge'),
      offerings: canUseProducts() ? readOfferingsFromForm() : [],
      adSlot: canUseSponsors() ? {
        mode: getVal('ad-mode') === 'sponsor' ? 'sponsor' : 'open',
        sponsorName: getVal('ad-sponsor-name'),
        headline: getVal('ad-headline'),
        ctaLabel: getVal('ad-cta'),
        url: getVal('ad-url'),
        rate: getVal('ad-rate'),
        bookingUrl: getVal('ad-booking-url')
      } : { mode: 'open', sponsorName: '', headline: '', ctaLabel: '', url: '', rate: '', bookingUrl: '' },
      bannerConfig: {
        ...(co.bannerConfig || {}),
        position: getVal('cfg-position') || 'top',
        theme: getVal('cfg-theme') || 'auto',
        rotateIntervalSec: Number(getVal('cfg-rotate-interval')) || 7,
        accentColor: getVal('cfg-accent') || '#FF5A5F',
        bgColor: getVal('cfg-bg') || '#FFF8E7',
        fontStyle: getVal('cfg-font') || 'fredoka',
        hidePaths: getVal('cfg-hide-paths').split(',').map(s => s.trim()).filter(Boolean),
        announcement: getVal('cfg-announcement'),
        sponsorBarUrl: canUseSponsors() ? getVal('cfg-sponsor-bar') : ''
      }
    });

    const idx = currentUser.companies.findIndex(c => c.id === co.id);
    if (idx >= 0) currentUser.companies[idx] = updated;
    selectedCompanyId = updated.id;
    return updated;
  }

  async function saveCompanyForm(e) {
    if (e) e.preventDefault();
    const updated = syncFormFieldsIntoCompany();
    if (!updated) return;
    await persistUser(`Saved updates for "${updated.name}"! Your website snippet and live preview are up to date.`);
  }

  function renderLivePreviewAndEmbed() {
    const co = getSelectedCompany();
    const mount = document.getElementById('dash-live-preview');
    const ownMount = document.getElementById('dash-own-card-preview');
    const codeEl = document.getElementById('dash-embed-code');
    if (!co) {
      if (mount) mount.innerHTML = '<p class="form-help">Add a website to preview the partner banner.</p>';
      if (ownMount) ownMount.innerHTML = '';
      if (codeEl) codeEl.textContent = 'Add a website to get the banner code.';
      const mobileEl = document.getElementById('dash-mobile-embed-code');
      if (mobileEl) mobileEl.textContent = 'Add a website to get the mobile banner code.';
      return;
    }

    const cfg = co.bannerConfig || {};
    const selectedCats = Array.isArray(cfg.selectedCategories) ? cfg.selectedCategories : [];
    const rotateSec = Number(cfg.rotateIntervalSec) || 7;

    // Live auto-rotating partner banner preview matching selected categories across ALL pack users
    if (mount && Widget) {
      const pool = getPreviewPoolForCompany(co);
      Widget.renderInto(mount, pool, {
        theme: cfg.theme || 'auto',
        weightedInitial: true,
        autoRotate: true,
        rotateIntervalSec: rotateSec,
        closable: false,
        silentStats: true,
        defaultDrawerOpen: false
      });
    }

    // Preview of how THIS business looks on partner websites
    if (ownMount && Widget) {
      Widget.renderInto(ownMount, [{
        ...co,
        tier: currentUser.tier,
        ownerHandle: currentUser.handle,
        ownerName: currentUser.name
      }], {
        forceTier: currentUser.tier,
        theme: cfg.theme || 'auto',
        autoRotate: false,
        closable: false,
        silentStats: true,
        defaultDrawerOpen: false
      });
    }

    if (codeEl) {
      const publicBase = String(configData?.site?.publicBaseUrl || '').trim();
      const scriptUrl = new URL('js/widget.js', publicBase).href;
      const attrs = [
        `src="${scriptUrl}"`,
        `data-company="${co.slug}"`,
        `data-position="${cfg.position || 'top'}"`,
        `data-theme="${cfg.theme || 'auto'}"`
      ];
      if (selectedCats.length > 0) {
        attrs.push(`data-categories="${selectedCats.join(',')}"`);
      }
      if (rotateSec !== 7) {
        attrs.push(`data-rotate-interval="${rotateSec}"`);
      }
      codeEl.textContent = `<script ${attrs.join(' ')} defer></script>`;
    }
    const mobileEl = document.getElementById('dash-mobile-embed-code');
    if (mobileEl && co) {
      const publicBase = String(configData?.site?.publicBaseUrl || '').trim();
      const mobileUrl = new URL('js/mobile-banner.js', publicBase).href;
      const packageAttr = co.packageName ? ` data-package="${co.packageName}"` : '';
      mobileEl.textContent = `<script src="${mobileUrl}" data-company="${co.slug}" data-username="${currentUser.username || currentUser.handle}" data-app="${co.appId || co.slug + '-app'}"${packageAttr} data-heartbeat-token="${currentUser.mobileHeartbeatToken || ''}" defer></script>`;
      const req = document.getElementById('dash-banner-requirement');
      if (req && !co.packageName) {
        req.textContent = 'Subordinate Hog accounts must keep the Sounder banner on a website already listed on this account, or on the mobile app, to stay active. A missing banner on some other site does not change this account. Enter the mobile app package name above before using app analytics.';
      }
    }
  }

  /* ================= Pack Tiers Tab (Verified Membership + Hosted Upgrade Links) ================= */
  let verifiedUserRecord = null;

  function tierDisplayName(t) {
    if (t === 'matriarch') return 'Matriarchs (3× Share)';
    if (t === 'dominant_hog') return 'Dominant Hogs (2× Share)';
    return 'Subordinate Hog (1× Share)';
  }

  function renderAccountStatus() {
    const el = document.getElementById('dash-account-status');
    if (!el || !currentUser) return;
    const paid = currentUser.tier === 'dominant_hog' || currentUser.tier === 'matriarch' || currentUser.founder;
    if (paid) {
      el.className = 'alert alert-success';
      el.textContent = 'Your paid or founder account stays active without requiring the Sounder banner.';
      return;
    }
    const hasWebsite = Array.isArray(currentUser.companies) && currentUser.companies.length > 0;
    const active = (currentUser.listingStatus || 'active') === 'active';
    el.className = active ? 'alert alert-success' : 'alert alert-warn';
    if (!hasWebsite) {
      el.textContent = 'Your account has no website yet. Add a website from this dashboard when you are ready. A Subordinate Hog account stays inactive until the Sounder banner is on a listed website or the mobile app.';
      return;
    }
    el.textContent = active
      ? 'Your Subordinate Hog account is active. Keep the Sounder banner on your website or mobile app so partner listings continue.'
      : 'Your Subordinate Hog account is inactive because the Sounder banner was not found on a website listed on this account. Add the website script or the mobile banner to become active again.';
  }

  function renderBilling() {
    const verifiedTier = currentUser.tier || 'subordinate_hog';
    const verifiedBilling = currentUser.payment || null;
    const liveBilling = true;
    const headingEl = document.getElementById('verified-membership-heading');
    const noteEl = document.getElementById('verified-membership-note');
    const badgeEl = document.getElementById('verified-membership-badge');
    const noticeEl = document.getElementById('billing-mode-notice');
    const portalBtn = document.getElementById('btn-manage-subscription');
    const domCheckoutBtn = document.getElementById('btn-checkout-dominant');
    const matCheckoutBtn = document.getElementById('btn-checkout-matriarch');

    if (headingEl) {
      headingEl.textContent = verifiedUserRecord
        ? `Verified Membership: ${tierDisplayName(verifiedTier)}`
        : 'Starter Membership: Subordinate Hog (1× Share)';
    }

    if (badgeEl) {
      const cls = verifiedTier === 'matriarch' ? 'pill pill-matriarch' : (verifiedTier === 'dominant_hog' ? 'pill pill-dominant' : 'pill pill-subordinate');
      badgeEl.className = cls;
      badgeEl.textContent = verifiedUserRecord ? `Verified · ${tierDisplayName(verifiedTier)}` : 'Unverified Preview';
    }

    if (noteEl) {
      if (verifiedBilling && verifiedBilling.currentPeriodEnd && verifiedTier !== 'subordinate_hog') {
        const renewDate = new Date(verifiedBilling.currentPeriodEnd).toLocaleDateString();
        noteEl.textContent = `Your verified pack membership is active through ${renewDate}.`;
      } else if (verifiedUserRecord) {
        noteEl.textContent = 'Your verified rank determines your real rotation share across all partner websites in the pack.';
      } else {
        noteEl.textContent = 'New accounts start at Subordinate Hog (1×) across partner websites until a paid membership is verified.';
      }
    }

    if (portalBtn) {
      portalBtn.href = '#manage-subscription';
      portalBtn.hidden = false;
    }
    const verifiedRank = tierRank(verifiedTier);
    const downBtn = document.getElementById('btn-downgrade-free');
    if (downBtn) setTierActionButton(downBtn, 'subordinate_hog', verifiedRank, 'Switch to Subordinate Hog');
    if (domCheckoutBtn) {
      domCheckoutBtn.href = '#upgrade-dominant';
      domCheckoutBtn.hidden = false;
      setTierActionButton(domCheckoutBtn, 'dominant_hog', verifiedRank, verifiedRank > 2 ? 'Switch to Dominant Hogs' : 'Upgrade to Dominant Hogs →');
    }
    if (matCheckoutBtn) {
      matCheckoutBtn.href = '#upgrade-matriarch';
      matCheckoutBtn.hidden = false;
      setTierActionButton(matCheckoutBtn, 'matriarch', verifiedRank, 'Upgrade to Matriarchs →');
    }

    if (noticeEl) {
      noticeEl.innerHTML = '<strong>Membership changes stay in your account.</strong> Choose PayPal, Paddle, or Razorpay before a first upgrade starts. The selected payment method is the one that opens. A paid account upgrades, downgrades, or cancels with that same payment method. Dominant Hogs to Matriarchs updates the subscription, Matriarchs to Dominant Hogs updates it, and Subordinate Hog cancels it. Your pack rank changes only after the payment platform confirms the matching subscription request.';
    }
    const founderBox = document.getElementById('founder-tier-switch');
    if (founderBox) founderBox.hidden = !currentUser.founder;
    Store.loadFx().then(fx => {
      const note = document.getElementById('billing-price-note');
      if (!note) return;
      const prices = configData.prices;
      note.textContent = `Dominant Hogs ${Store.formatPrice(prices.dominantUsd, fx)}. Matriarchs ${Store.formatPrice(prices.matriarchUsd, fx)}.`;
    });

    document.querySelectorAll('[data-preview-tier]').forEach(btn => {
      const t = btn.getAttribute('data-preview-tier');
      const shortName = t === 'matriarch' ? 'Matriarchs (3×)' : t === 'dominant_hog' ? 'Dominant Hogs (2×)' : 'Subordinate Hog (1×)';
      const blocked = tierRank(t) === verifiedRank;
      btn.classList.toggle('btn-primary', false);
      btn.classList.toggle('btn-ghost', true);
      btn.disabled = blocked;
      btn.textContent = blocked ? tierAlreadyLabel(t, verifiedRank) : `Preview ${shortName}`;
    });
  }

  function tierRank(tier) {
    if (tier === 'matriarch') return 3;
    if (tier === 'dominant_hog') return 2;
    return 1;
  }

  function tierAlreadyLabel(tier, verifiedRank) {
    if (tierRank(tier) === verifiedRank) {
      if (tier === 'matriarch') return 'Already on Matriarchs';
      if (tier === 'dominant_hog') return 'Already on Dominant Hogs';
      return 'Already on Subordinate Hog';
    }
    return 'Already on a higher tier';
  }

  function setTierActionButton(btn, tier, verifiedRank, availableLabel) {
    const blocked = tierRank(tier) === verifiedRank;
    btn.textContent = blocked ? tierAlreadyLabel(tier, verifiedRank) : availableLabel;
    btn.setAttribute('aria-disabled', blocked ? 'true' : 'false');
    if (btn.tagName === 'BUTTON') btn.disabled = blocked;
    btn.classList.toggle('btn-ghost', blocked || tierRank(tier) < verifiedRank);
    btn.classList.toggle('btn-coral', !blocked && tier === 'dominant_hog' && tierRank(tier) > verifiedRank);
    btn.classList.toggle('btn-gold', !blocked && tier === 'matriarch');
  }

  /* ================= Account-Level & Individual Business Analytics + Visual Charts ================= */
  let latestScopedStats = null;
  let activeAnalyticsScope = 'account';

  function formatShortDate(isoDay) {
    const parts = String(isoDay || '').split('-');
    if (parts.length !== 3) return isoDay;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const m = months[Number(parts[1]) - 1] || parts[1];
    return `${m} ${Number(parts[2])}`;
  }

  function renderDailyTrendChart(daily) {
    const mount = document.getElementById('chart-daily-trend');
    const readout = document.getElementById('chart-trend-readout');
    if (!mount) return;
    const series = Array.isArray(daily) ? daily : [];
    if (!series.length) {
      mount.innerHTML = `<p class="form-help">No daily activity yet for this selection.</p>`;
      return;
    }

    const W = 720, H = 230;
    const pad = { top: 18, right: 20, bottom: 34, left: 48 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const maxImps = Math.max(10, ...series.map(d => d.impressions || 0));
    const maxClicks = Math.max(5, ...series.map(d => d.clicks || 0));
    const xAt = (i) => pad.left + (series.length > 1 ? (i / (series.length - 1)) * plotW : plotW / 2);
    const yImp = (v) => pad.top + plotH - (v / maxImps) * plotH;
    const yClick = (v) => pad.top + plotH - (v / maxClicks) * (plotH * 0.72);

    const impPts = series.map((d, i) => `${xAt(i).toFixed(1)},${yImp(d.impressions).toFixed(1)}`).join(' ');
    const areaPts = `${xAt(0).toFixed(1)},${(pad.top + plotH).toFixed(1)} ${impPts} ${xAt(series.length - 1).toFixed(1)},${(pad.top + plotH).toFixed(1)}`;
    const clickPts = series.map((d, i) => `${xAt(i).toFixed(1)},${yClick(d.clicks).toFixed(1)}`).join(' ');

    const gridLines = [0, 0.25, 0.5, 0.75, 1].map(frac => {
      const y = pad.top + plotH * (1 - frac);
      const val = Math.round(maxImps * frac);
      return `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="rgba(31,27,22,0.11)" stroke-dasharray="${frac === 0 ? '' : '3 3'}" />
        <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#756B5E" font-size="11" font-family="DM Sans, sans-serif">${val.toLocaleString()}</text>
      `;
    }).join('');

    const xLabels = series.map((d, i) => {
      if (series.length > 7 && i % 3 !== 0 && i !== series.length - 1) return '';
      return `<text x="${xAt(i).toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="#756B5E" font-size="11" font-family="DM Sans, sans-serif">${esc(formatShortDate(d.day))}</text>`;
    }).join('');

    const dots = series.map((d, i) => {
      const cx = xAt(i).toFixed(1);
      const cyI = yImp(d.impressions).toFixed(1);
      const cyC = yClick(d.clicks).toFixed(1);
      const ctr = d.impressions > 0 ? ((d.clicks / d.impressions) * 100).toFixed(1) : '0.0';
      const tip = `${formatShortDate(d.day)}: ${d.impressions.toLocaleString()} views · ${d.clicks.toLocaleString()} clicks (${ctr}% click rate) · ${d.drawerOpens} showcase opens`;
      return `
        <g class="trend-pt" data-tip="${esc(tip)}" tabindex="0" style="cursor:pointer;">
          <circle cx="${cx}" cy="${cyI}" r="4.5" fill="#1B4332" stroke="#FBF8F2" stroke-width="1.8"><title>${esc(tip)}</title></circle>
          <circle cx="${cx}" cy="${cyC}" r="4" fill="#C4553A" stroke="#FBF8F2" stroke-width="1.5"><title>${esc(tip)}</title></circle>
        </g>
      `;
    }).join('');

    mount.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="14-day daily views and clicks chart">
        <defs>
          <linearGradient id="sounderPineFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#1B4332" stop-opacity="0.22" />
            <stop offset="100%" stop-color="#1B4332" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        ${gridLines}
        <polygon points="${areaPts}" fill="url(#sounderPineFill)" />
        <polyline points="${impPts}" fill="none" stroke="#1B4332" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />
        <polyline points="${clickPts}" fill="none" stroke="#C4553A" stroke-width="2.2" stroke-dasharray="5 3" stroke-linejoin="round" stroke-linecap="round" />
        ${xLabels}
        ${dots}
      </svg>
    `;

    mount.querySelectorAll('.trend-pt').forEach(g => {
      const show = () => { if (readout) readout.textContent = g.getAttribute('data-tip') || ''; };
      g.addEventListener('mouseenter', show);
      g.addEventListener('focus', show);
      g.addEventListener('click', show);
    });
  }

  function renderBusinessCompareChart(entries) {
    const mount = document.getElementById('chart-biz-compare');
    if (!mount) return;
    const rows = entries.slice(0, 6);
    if (!rows.length) {
      mount.innerHTML = `<p class="form-help">Add a website to compare its views and clicks here.</p>`;
      return;
    }

    const W = 440;
    const rowH = 42;
    const pad = { top: 10, right: 64, bottom: 12, left: 132 };
    const H = pad.top + pad.bottom + rows.length * rowH;
    const barW = W - pad.left - pad.right;
    const maxVal = Math.max(10, ...rows.map(([, r]) => r.impressions || 0));

    const bars = rows.map(([slug, r], idx) => {
      const y = pad.top + idx * rowH;
      const wImp = Math.max(4, ((r.impressions || 0) / maxVal) * barW);
      const wClick = Math.max(r.clicks > 0 ? 4 : 0, ((r.clicks || 0) / maxVal) * barW);
      const label = (r.name || slug).slice(0, 17);
      const tip = `${r.name || slug}: ${(r.impressions || 0).toLocaleString()} views, ${(r.clicks || 0).toLocaleString()} clicks`;
      return `
        <g>
          <title>${esc(tip)}</title>
          <text x="${pad.left - 10}" y="${y + 18}" text-anchor="end" fill="#1F1B16" font-size="12" font-weight="600" font-family="DM Sans, sans-serif">${esc(label)}</text>
          <rect x="${pad.left}" y="${y + 6}" width="${barW}" height="14" rx="4" fill="#EDE4D3" />
          <rect x="${pad.left}" y="${y + 6}" width="${wImp.toFixed(1)}" height="14" rx="4" fill="#1B4332" />
          <rect x="${pad.left}" y="${y + 22}" width="${wClick.toFixed(1)}" height="7" rx="3.5" fill="#C4553A" />
          <text x="${W - 6}" y="${y + 17}" text-anchor="end" fill="#4E463D" font-size="11.5" font-weight="700" font-family="DM Sans, sans-serif">${(r.impressions || 0).toLocaleString()}</text>
        </g>
      `;
    }).join('');

    mount.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Views and clicks by business">${bars}</svg>`;
  }

  function renderInteractionMixChart(totals) {
    const mount = document.getElementById('chart-interactions');
    if (!mount) return;
    const items = [
      { label: 'Showcase Opens', val: totals.drawerOpens || 0, color: '#1B4332' },
      { label: 'Button Clicks', val: totals.clicks || 0, color: '#C4553A' },
      { label: 'Product Clicks', val: totals.offeringClicks || 0, color: '#C5933B' },
      { label: 'Sponsor Clicks', val: totals.sponsorClicks || 0, color: '#241C16' }
    ];
    const maxVal = Math.max(5, ...items.map(i => i.val));
    const W = 440;
    const rowH = 44;
    const pad = { top: 10, right: 64, bottom: 12, left: 124 };
    const H = pad.top + pad.bottom + items.length * rowH;
    const barW = W - pad.left - pad.right;

    const bars = items.map((item, idx) => {
      const y = pad.top + idx * rowH;
      const w = item.val > 0 ? Math.max(6, (item.val / maxVal) * barW) : 2;
      return `
        <g>
          <title>${esc(item.label)}: ${item.val.toLocaleString()}</title>
          <text x="${pad.left - 10}" y="${y + 22}" text-anchor="end" fill="#1F1B16" font-size="12" font-weight="600" font-family="DM Sans, sans-serif">${esc(item.label)}</text>
          <rect x="${pad.left}" y="${y + 9}" width="${barW}" height="18" rx="5" fill="#EDE4D3" />
          <rect x="${pad.left}" y="${y + 9}" width="${w.toFixed(1)}" height="18" rx="5" fill="${item.color}" />
          <text x="${W - 6}" y="${y + 22}" text-anchor="end" fill="#1F1B16" font-size="12" font-weight="700" font-family="DM Sans, sans-serif">${item.val.toLocaleString()}</text>
        </g>
      `;
    }).join('');

    mount.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Interaction breakdown chart">${bars}</svg>`;
  }

  function renderAnalyticsScopeBar() {
    const bar = document.getElementById('analytics-scope-bar');
    if (!bar || !currentUser) return;
    const owned = currentUser.companies || [];

    // If previously selected individual company was deleted, reset cleanly to Account Overview
    if (activeAnalyticsScope.startsWith('company:')) {
      const slug = activeAnalyticsScope.slice('company:'.length);
      if (!owned.some(c => c.slug === slug)) activeAnalyticsScope = 'account';
    }

    const buttons = [
      { scope: 'account', label: `All My Websites (${owned.length})` },
      ...owned.map(c => ({ scope: `company:${c.slug}`, label: c.name })),
      { scope: 'network', label: 'Pack Network' }
    ];

    bar.innerHTML = buttons.map(b => `
      <button type="button"
        class="btn btn-sm ${activeAnalyticsScope === b.scope ? 'btn-primary' : 'btn-ghost'}"
        data-analytics-scope="${esc(b.scope)}">
        ${esc(b.label)}
      </button>
    `).join('');

    bar.querySelectorAll('[data-analytics-scope]').forEach(btn => {
      btn.addEventListener('click', async () => {
        activeAnalyticsScope = btn.getAttribute('data-analytics-scope') || 'account';
        await renderAnalytics();
      });
    });
  }

  async function renderAnalytics() {
    renderAnalyticsScopeBar();
    const gate = document.getElementById('analytics-paid-gate');
    const paid = canOpenAnalytics();
    if (gate) gate.hidden = !!paid;
    if (!paid) {
      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      ['stat-impressions','stat-clicks','stat-drawers','stat-offerings','stat-sponsors','stat-active-sites'].forEach(id => setTxt(id, '0'));
      setTxt('stat-ctr', '0.0%');
      return;
    }
    let networkStats;
    try {
      const remote = await Store.loadPaidStats({
        company: activeAnalyticsScope.startsWith('company:') ? activeAnalyticsScope.slice(8) : '',
        source: document.getElementById('analytics-source-filter')?.value || '',
        sourceType: document.getElementById('analytics-source-type')?.value || '',
        sources: document.getElementById('analytics-source-group')?.value || ''
      });
      networkStats = {
        totals: remote.totals || {},
        byCompany: remote.byCompany || {},
        daily: remote.daily || [],
        dailyByCompany: {},
        days: (remote.daily || []).map(d => d.day)
      };
    } catch {
      networkStats = await Store.loadNetworkStats(configData);
    }
    const ownedWithTier = (currentUser?.companies || []).map(c => ({ ...c, tier: currentUser.tier }));
    const scoped = Store.buildScopedAnalytics(networkStats, ownedWithTier, activeAnalyticsScope);
    latestScopedStats = scoped;

    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    const imps = scoped.totals.impressions || 0;
    const clicks = scoped.totals.clicks || 0;
    const ctr = imps > 0 ? `${((clicks / imps) * 100).toFixed(1)}%` : '0.0%';

    const entries = Object.entries(scoped.byCompany || {})
      .sort((a, b) => (b[1].impressions || 0) - (a[1].impressions || 0));

    if (scoped.scope === 'account') {
      setTxt('analytics-scope-heading', `Account Overview — All ${entries.length} of Your Websites`);
      setTxt('analytics-scope-subtitle', `Combined views, clicks, and showcase activity across every business on ${currentUser.name}’s account.`);
      setTxt('stat-sites-label', 'Websites in Your Account');
      setTxt('chart-trend-title', '14-Day Account Views & Clicks (All Your Websites)');
      setTxt('chart-compare-title', 'Compare Your Websites Side by Side');
    } else if (scoped.scope === 'network') {
      setTxt('analytics-scope-heading', 'Full Pack Network Overview');
      setTxt('analytics-scope-subtitle', 'Combined activity across every active partner business in the Sounder pack.');
      setTxt('stat-sites-label', 'Active Pack Websites');
      setTxt('chart-trend-title', '14-Day Pack-Wide Views & Clicks');
      setTxt('chart-compare-title', 'Top Pack Websites by Views');
    } else {
      setTxt('analytics-scope-heading', `Individual Business Report — ${scoped.scopeLabel}`);
      setTxt('analytics-scope-subtitle', `Dedicated performance metrics and 14-day trend specifically for ${scoped.scopeLabel}.`);
      setTxt('stat-sites-label', 'Focused Website');
      setTxt('chart-trend-title', `14-Day Views & Clicks — ${scoped.scopeLabel}`);
      setTxt('chart-compare-title', `Summary Bar — ${scoped.scopeLabel}`);
    }

    setTxt('stat-impressions', imps.toLocaleString());
    setTxt('stat-clicks', clicks.toLocaleString());
    setTxt('stat-drawers', (scoped.totals.drawerOpens || 0).toLocaleString());
    setTxt('stat-offerings', (scoped.totals.offeringClicks || 0).toLocaleString());
    setTxt('stat-sponsors', (scoped.totals.sponsorClicks || 0).toLocaleString());
    setTxt('stat-active-sites', entries.length.toLocaleString());
    setTxt('stat-ctr', ctr);

    renderDailyTrendChart(scoped.daily);
    renderBusinessCompareChart(entries);
    renderInteractionMixChart(scoped.totals);

    const tbody = document.getElementById('analytics-table-body');
    if (tbody) {
      if (!entries.length) {
        tbody.innerHTML = `<tr><td colspan="8" style="padding:14px;text-align:center;font-weight:600;color:var(--ink-muted);">No websites in this report yet. Add a website or click "Add Sample Activity" above.</td></tr>`;
      } else {
        tbody.innerHTML = entries.map(([slug, r]) => {
          const rowCtr = r.impressions > 0 ? `${((r.clicks / r.impressions) * 100).toFixed(1)}%` : '0.0%';
          const tierName = r.tier === 'matriarch' ? 'Matriarchs' : r.tier === 'dominant_hog' ? 'Dominant Hogs' : 'Subordinate Hog';
          return `
            <tr>
              <td data-label="Business" style="font-weight:700;">${esc(r.name || slug)}</td>
              <td data-label="Tier">${esc(tierName)}</td>
              <td data-label="Views" style="font-weight:700;">${(r.impressions || 0).toLocaleString()}</td>
              <td data-label="Clicks" style="font-weight:700;">${(r.clicks || 0).toLocaleString()}</td>
              <td data-label="Click Rate" style="font-weight:700;">${rowCtr}</td>
              <td data-label="Showcase Opens">${(r.drawerOpens || 0).toLocaleString()}</td>
              <td data-label="Products">${(r.offeringClicks || 0).toLocaleString()}</td>
              <td data-label="Sponsors">${(r.sponsorClicks || 0).toLocaleString()}</td>
            </tr>
          `;
        }).join('');
      }
    }
  }

  function verifiedFeatureTier() {
    const user = verifiedUserRecord || currentUser;
    if (user?.founder) return 'matriarch';
    return user?.tier || 'subordinate_hog';
  }

  function canUseProducts() {
    const tier = verifiedFeatureTier();
    return tier === 'dominant_hog' || tier === 'matriarch';
  }

  function canUseSponsors() {
    return verifiedFeatureTier() === 'matriarch';
  }

  function canOpenAnalytics() {
    return canUseProducts();
  }

  function applyTierFeatureVisibility() {
    const offerings = document.getElementById('offerings-section');
    const sponsors = document.getElementById('sponsor-section');
    const sponsorBar = document.getElementById('sponsor-bar-field');
    const analyticsTab = document.getElementById('tab-analytics');
    if (offerings) offerings.hidden = !canUseProducts();
    if (sponsors) sponsors.hidden = !canUseSponsors();
    if (sponsorBar) sponsorBar.hidden = !canUseSponsors();
    if (analyticsTab) analyticsTab.hidden = !canOpenAnalytics();
    if (!canOpenAnalytics()) {
      const analyticsPanel = document.querySelector('.tab-panel[data-panel="analytics"]');
      if (analyticsPanel?.classList.contains('active')) {
        document.querySelector('.tab-btn[data-tab="companies"]')?.click();
      }
    }
  }

  function syncAllViews() {
    renderHeader();
    renderCompanyPills();
    populateCompanyForm();
    renderCategoryPicker();
    renderLivePreviewAndEmbed();
    renderBilling();
    renderAccountStatus();
    applyTierFeatureVisibility();
    renderAnalytics();
  }

  async function init() {
    configData = await Store.loadConfig();
    allActiveCompanies = await Store.getAllActiveCompanies();
    currentUser = await Store.getCurrentUser();
    if (currentUser && currentUser.needsUsername) {
      global.location.href = './choose-username.html';
      return;
    }
    if (currentUser) {
      currentUser.handle = currentUser.username || currentUser.handle;
      currentUser.companies = Array.isArray(currentUser.companies) ? currentUser.companies : [];
    }
    verifiedUserRecord = currentUser;

    const gate = document.getElementById('dash-auth-gate');
    const main = document.getElementById('dash-main');

    document.querySelectorAll('.nav-logout').forEach(btn => { btn.hidden = !currentUser; });

    if (!currentUser) {
      if (gate) gate.hidden = false;
      if (main) main.hidden = true;
      return;
    }

    if (gate) gate.hidden = true;
    if (main) main.hidden = false;

    const catEl = document.getElementById('co-category');
    if (catEl && Array.isArray(configData.categories)) {
      catEl.innerHTML = configData.categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    }
    const logoEl = document.getElementById('co-logo');
    if (logoEl) {
      logoEl.innerHTML = Store.ALLOWED_LOGOS.map(l => `<option value="${esc(l)}">${esc(l.replace('.svg', ''))}</option>`).join('');
    }

    selectedCompanyId = currentUser.companies[0]?.id || null;
    initTabs();

    document.getElementById('company-edit-form')?.addEventListener('submit', saveCompanyForm);

    // Live-update embed code & preview immediately when rotation speed, position, or theme changes
    ['cfg-rotate-interval', 'cfg-position', 'cfg-theme'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', async () => {
        const co = getSelectedCompany();
        if (!co) return;
        co.bannerConfig = co.bannerConfig || {};
        co.bannerConfig.position = document.getElementById('cfg-position')?.value || 'top';
        co.bannerConfig.theme = document.getElementById('cfg-theme')?.value || 'auto';
        co.bannerConfig.rotateIntervalSec = Number(document.getElementById('cfg-rotate-interval')?.value) || 7;
        await persistUser();
        renderLivePreviewAndEmbed();
      });
    });

    const handleAddCompany = async () => {
      const idx = currentUser.companies.length + 1;
      const newCo = Store.normalizeCompany({
        id: `co_site_${Date.now().toString(36)}_${idx}`,
        slug: `my-business-${idx}`,
        name: `My Business #${idx}`,
        url: `https://mybusiness${idx}.demo`,
        logo: 'rocket.svg',
        category: 'Business & Productivity',
        tagline: 'A friendly new small business joining the Sounder wild boar pack!',
        taglines: ['A friendly new small business joining the Sounder wild boar pack!'],
        ctaLabel: 'Check It Out',
        offerings: [],
        status: 'active'
      });
      currentUser.companies.push(newCo);
      selectedCompanyId = newCo.id;
      await persistUser(`Added "${newCo.name}"! Customize its details and unique products below.`);
      document.getElementById('company-edit-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    document.getElementById('btn-add-company')?.addEventListener('click', handleAddCompany);
    document.getElementById('btn-add-company-inline')?.addEventListener('click', handleAddCompany);

    document.getElementById('btn-add-offering')?.addEventListener('click', async () => {
      if (!canUseProducts()) {
        showToast('Subordinate Hog accounts cannot add products or sponsors.', 'warn');
        return;
      }
      const synced = syncFormFieldsIntoCompany();
      if (!synced) return;
      if (synced.offerings.length >= 12) {
        showToast('You can save up to 12 products or services per website.', 'warn');
        return;
      }
      synced.offerings.push({
        title: `${synced.name} Item ${synced.offerings.length + 1}`,
        subtitle: 'Short description of what makes this offering special',
        price: '$15/mo',
        url: synced.url,
        tag: 'Product'
      });
      await persistUser(`Added a new product slot to "${synced.name}" — customize its details and click Save Products & Changes.`);
    });

    document.getElementById('btn-toggle-pause')?.addEventListener('click', async () => {
      const co = getSelectedCompany();
      if (!co) return;
      co.status = co.status === 'paused' ? 'active' : 'paused';
      await persistUser(`"${co.name}" is now ${co.status === 'paused' ? 'paused' : 'live'}.`);
    });

    document.getElementById('btn-delete-company')?.addEventListener('click', async () => {
      const co = getSelectedCompany();
      if (!co) return;
      currentUser.companies = currentUser.companies.filter(c => c.id !== co.id);
      selectedCompanyId = currentUser.companies[0]?.id || null;
      await persistUser(`Removed "${co.name}" from your Sounder account.`);
    });

    document.getElementById('btn-copy-embed')?.addEventListener('click', async () => {
      if (!getSelectedCompany()) {
        showToast('Add a website to get the banner code.', 'warn');
        return;
      }
      const code = document.getElementById('dash-embed-code')?.textContent || '';
      try {
        await navigator.clipboard.writeText(code);
        showToast('Website banner code copied! Paste it into your site header.', 'success');
      } catch {
        showToast('Select and copy the banner code box above.', 'info');
      }
    });

    document.querySelectorAll('[data-preview-tier]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const tier = btn.getAttribute('data-preview-tier');
        const verifiedTier = verifiedUserRecord?.tier || currentUser?.tier || 'subordinate_hog';
        if (tierRank(tier) <= tierRank(verifiedTier)) {
          showToast(tierAlreadyLabel(tier, tierRank(verifiedTier)) + '.', 'info');
          return;
        }
        if (Store.VALID_TIERS.includes(tier)) {
          currentUser.tier = tier;
          await persistUser(`Now previewing the "${tier === 'matriarch' ? 'Matriarchs' : tier === 'dominant_hog' ? 'Dominant Hogs' : 'Subordinate Hog'}" tier!`);
        }
      });
    });

    document.getElementById('btn-export-stats-csv')?.addEventListener('click', () => Store.exportLocalStatsCsv(latestScopedStats, latestScopedStats?.fileSuffix));
    document.getElementById('btn-clear-stats')?.addEventListener('click', async () => {
      Store.clearLocalStats();
      await renderAnalytics();
      showToast('Reset your current browser session activity numbers.', 'info');
    });
    document.getElementById('btn-sim-stats')?.addEventListener('click', async () => {
      if (!canOpenAnalytics()) {
        showToast('Banner activity is included with Dominant Hogs and Matriarchs.', 'warn');
        return;
      }
      const targetSlug = activeAnalyticsScope.startsWith('company:') ? activeAnalyticsScope.slice('company:'.length) : null;
      const co = (targetSlug && currentUser.companies.find(c => c.slug === targetSlug)) || getSelectedCompany() || { slug: 'pinecone-mail', name: 'Pinecone Mail' };
      const variants = ['A', 'B', 'C'];
      for (let i = 0; i < 12; i++) {
        Store.recordLocalEvent({ type: 'impression', companySlug: co.slug, companyName: co.name, tier: currentUser.tier, variant: variants[i % 3] });
      }
      Store.recordLocalEvent({ type: 'click', companySlug: co.slug, companyName: co.name, tier: currentUser.tier, variant: 'A' });
      Store.recordLocalEvent({ type: 'click', companySlug: co.slug, companyName: co.name, tier: currentUser.tier, variant: 'B' });
      Store.recordLocalEvent({ type: 'drawer_open', companySlug: co.slug, companyName: co.name, tier: currentUser.tier, variant: 'A' });
      Store.recordLocalEvent({ type: 'offering_click', companySlug: co.slug, companyName: co.name, tier: currentUser.tier, variant: 'A', target: 'Featured Item' });
      Store.recordLocalEvent({ type: 'sponsor_click', companySlug: co.slug, companyName: co.name, tier: currentUser.tier, variant: 'A', target: 'Sponsor' });
      await renderAnalytics();
      showToast(`Added sample views, clicks & showcase opens for "${co.name}"!`, 'success');
    });

    function logOut() {
      Store.signOut();
      global.location.replace('./login.html');
    }
    document.getElementById('btn-logout')?.addEventListener('click', logOut);
    document.getElementById('btn-logout-mobile')?.addEventListener('click', logOut);
    global.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      const sess = Store.getSession();
      if (!sess || !sess.token) global.location.replace('./login.html');
    });

    // Wire Upgrade & Manage Subscription interactive modals when live checkout URLs are not yet connected
    function selectedCheckoutProvider() {
      const provider = String(document.getElementById('billing-provider')?.value || '').trim();
      return ['paypal', 'paddle', 'razorpay'].includes(provider) ? provider : '';
    }
    function confirmedPaidSubscription() {
      const tier = verifiedUserRecord?.tier || currentUser?.tier || 'subordinate_hog';
      if (tier !== 'dominant_hog' && tier !== 'matriarch') return null;
      const payment = verifiedUserRecord?.payment || currentUser?.payment || null;
      const provider = String(payment?.provider || '').trim();
      const status = String(payment?.status || '').trim().toLowerCase();
      const subscriptionId = String(payment?.subscriptionId || '').trim();
      if (!subscriptionId || !['paypal', 'paddle', 'razorpay'].includes(provider)) return null;
      if (!['active', 'authenticated'].includes(status)) return null;
      return { provider, status, subscriptionId };
    }
    function savedPaymentProvider() {
      return confirmedPaidSubscription()?.provider || '';
    }
    async function beginCheckout(tier, action) {
      const verifiedTier = verifiedUserRecord?.tier || currentUser?.tier || 'subordinate_hog';
      const verifiedRank = tierRank(verifiedTier);
      const targetRank = tierRank(tier);
      if (targetRank === verifiedRank) {
        showToast(tierAlreadyLabel(tier, verifiedRank) + '.', 'info', 'billing');
        return;
      }
      const lowering = targetRank < verifiedRank;
      const requestAction = lowering ? (tier === 'subordinate_hog' ? 'cancel' : 'downgrade') : (action || 'subscribe');
      let provider = selectedCheckoutProvider();
      const saved = savedPaymentProvider();
      if (saved && (lowering || confirmedPaidSubscription())) provider = saved;
      if (!provider) {
        showToast(lowering ? 'This account has no saved payment method to update or cancel.' : 'Choose PayPal, Paddle, or Razorpay before checkout starts.', 'error', 'billing');
        document.getElementById('billing-provider')?.focus();
        return;
      }
      try {
        const res = await Store.startCheckout(provider, tier, requestAction);
        if (provider === 'paddle' && res.checkoutUrl) {
          const paddleNote = document.getElementById('paddle-checkout-note');
          const config = await Store.loadConfig();
          const token = String(config?.paddle?.clientToken || '').trim();
          if (!token) {
            if (paddleNote) {
              paddleNote.hidden = false;
              paddleNote.textContent = 'Paddle checkout is not configured yet.';
            }
            showToast('Paddle checkout is not configured yet.', 'error', 'billing');
            return;
          }
          const transactionId = global.SounderPaddle?.transactionIdFrom(res) || '';
          if (transactionId && global.SounderPaddle) {
            const opened = await global.SounderPaddle.openCheckout({
              transactionId,
              email: currentUser?.email || '',
              username: currentUser?.username || currentUser?.handle || ''
            });
            if (!opened.ok) showToast(opened.message || 'Could not open Paddle checkout.', 'error', 'billing');
            return;
          }
        }
        if (provider === 'razorpay' && res.planChange && res.checkoutUrl) {
          global.location.href = res.checkoutUrl;
          return;
        }
        if (provider === 'razorpay' && !res.updated && res.subscriptionId && res.keyId && global.SounderRazorpay) {
          const opened = await global.SounderRazorpay.openCheckout({
            keyId: res.keyId,
            subscriptionId: res.subscriptionId
          });
          if (!opened.ok) showToast(opened.message || 'Could not open Razorpay checkout.', 'error', 'billing');
          return;
        }
        if (res.checkoutUrl) {
          global.location.href = res.checkoutUrl;
          return;
        }
        if (res.unchanged) {
          showToast('The payment method did not confirm a membership change.', 'error', 'billing');
          return;
        }
        currentUser = await Store.getCurrentUser();
        verifiedUserRecord = currentUser;
        syncAllViews();
        showToast(lowering ? 'Your membership was updated after the payment method confirmed it.' : 'Membership updated.', 'success');
      } catch (err) {
        showToast(err.message || 'Could not start the payment request.', 'error', 'billing');
      }
    }
    document.getElementById('btn-checkout-dominant')?.addEventListener('click', (e) => {
      e.preventDefault();
      openSubscriptionManage();
    });
    document.getElementById('btn-checkout-matriarch')?.addEventListener('click', (e) => {
      e.preventDefault();
      openSubscriptionManage();
    });
    let pendingManageChoice = null;
    function openSubscriptionManage() {
      const panel = document.getElementById('subscription-manage');
      const planEl = document.getElementById('subscription-manage-plan');
      const choices = document.getElementById('subscription-manage-choices');
      const confirmBtn = document.getElementById('btn-confirm-subscription-change');
      const verifiedTier = verifiedUserRecord?.tier || currentUser?.tier || 'subordinate_hog';
      const provider = savedPaymentProvider();
      pendingManageChoice = null;
      if (confirmBtn) {
        confirmBtn.hidden = true;
        confirmBtn.disabled = true;
      }
      if (planEl) {
        planEl.textContent = provider
          ? `You are on ${tierDisplayName(verifiedTier)}. Payment method: ${provider}.`
          : `You are on ${tierDisplayName(verifiedTier)}. No paid subscription is active.`;
      }
      if (choices) {
        const options = [];
        const rank = tierRank(verifiedTier);
        if (rank < 2) options.push(['dominant_hog', 'Upgrade to Dominant Hogs']);
        if (rank < 3) options.push(['matriarch', 'Upgrade to Matriarchs']);
        if (rank > 2) options.push(['dominant_hog', 'Downgrade to Dominant Hogs']);
        if (rank > 1) options.push(['subordinate_hog', 'Cancel and switch to Subordinate Hog']);
        choices.innerHTML = options.length
          ? options.map(([tier, label]) => `<button type="button" class="btn btn-ghost" data-manage-tier="${tier}" aria-pressed="false">${label}</button>`).join('')
          : '<p class="form-help">This account has no membership change to make.</p>';
        choices.querySelectorAll('[data-manage-tier]').forEach(btn => {
          btn.addEventListener('click', () => {
            pendingManageChoice = btn.getAttribute('data-manage-tier');
            if (confirmBtn) {
              confirmBtn.hidden = false;
              confirmBtn.disabled = false;
            }
            choices.querySelectorAll('[data-manage-tier]').forEach(other => {
              const selected = other === btn;
              other.classList.toggle('is-selected', selected);
              other.classList.toggle('btn-primary', selected);
              other.classList.toggle('btn-ghost', !selected);
              other.setAttribute('aria-pressed', selected ? 'true' : 'false');
            });
          });
        });
      }
      if (panel) panel.hidden = false;
      panel?.scrollIntoView({ block: 'nearest' });
    }
    document.getElementById('btn-manage-subscription')?.addEventListener('click', (e) => {
      e.preventDefault();
      document.querySelector('.tab-btn[data-tab="billing"]')?.click();
      openSubscriptionManage();
    });
    document.getElementById('btn-close-subscription-manage')?.addEventListener('click', () => {
      pendingManageChoice = null;
      const panel = document.getElementById('subscription-manage');
      if (panel) panel.hidden = true;
    });
    document.getElementById('btn-confirm-subscription-change')?.addEventListener('click', () => {
      if (!pendingManageChoice) {
        showToast('Choose an upgrade, a downgrade, or a cancellation before confirming.', 'warn', 'billing');
        return;
      }
      const currentRank = tierRank(verifiedUserRecord?.tier || currentUser?.tier || 'subordinate_hog');
      const targetRank = tierRank(pendingManageChoice);
      const action = targetRank > currentRank ? 'subscribe' : (pendingManageChoice === 'subordinate_hog' ? 'cancel' : 'downgrade');
      beginCheckout(pendingManageChoice, action);
    });
    document.getElementById('btn-downgrade-free')?.addEventListener('click', () => {
      openSubscriptionManage();
    });
    document.querySelectorAll('[data-founder-tier]').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          currentUser = await Store.setFounderTier(btn.getAttribute('data-founder-tier'));
          currentUser.handle = currentUser.username;
          verifiedUserRecord = currentUser;
          syncAllViews();
          showToast('Founder tier updated.', 'success');
        } catch (err) {
          showToast(err.message, 'error', 'billing');
        }
      });
    });

    syncAllViews();

    // Support deep-links from pricing.html (?tab=tiers&upgrade=dominant_hog or #tiers)
    // NOTE: Never trusts ?paid=true or ?tier=... to modify verified membership!
    const urlParams = new URLSearchParams(global.location.search);
    const reqTab = urlParams.get('tab') || (global.location.hash === '#tiers' ? 'tiers' : '');
    const reqUpgrade = urlParams.get('upgrade');
    if (reqTab === 'tiers' || reqTab === 'billing' || reqUpgrade) {
      document.querySelector('.tab-btn[data-tab="billing"]')?.click();
    }
    if (reqUpgrade === 'dominant_hog' || reqUpgrade === 'matriarch') {
      showToast('Choose PayPal, Paddle, or Razorpay, then use the upgrade button for that membership.', 'info');
      document.getElementById('billing-provider')?.focus();
    }
    const config = await Store.loadConfig();
    const paddleNote = document.getElementById('paddle-checkout-note');
    if (!String(config?.paddle?.clientToken || '').trim()) {
      if (paddleNote) {
        paddleNote.hidden = false;
        paddleNote.textContent = 'Paddle checkout is not configured yet.';
      }
    } else if (global.SounderPaddle) {
      await global.SounderPaddle.openPaymentLinkCheckout();
    }
    async function confirmReturnedPayment(provider, details) {
      showToast('Checking the completed payment with ' + provider + '…', 'info');
      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          const confirmed = await Store.confirmCheckout(provider, details || {});
          currentUser = await Store.getCurrentUser();
          verifiedUserRecord = currentUser;
          syncAllViews();
          if (!confirmed?.pending && confirmed?.confirmed && currentUser && confirmed?.tier && currentUser.tier === confirmed.tier) {
            showToast('Your verified membership is updated.', 'success');
            return;
          }
        } catch (err) {
          if (attempt === 5) showToast(err.message || 'The payment is complete, and the membership is still updating.', 'warn', 'billing');
        }
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
      showToast(provider === 'paypal'
        ? 'PayPal has not confirmed the new plan yet. The current membership stays until PayPal confirms it.'
        : provider === 'razorpay'
          ? 'Razorpay has not confirmed the new plan yet. The current membership stays until Razorpay confirms it.'
          : provider === 'paddle'
            ? 'Paddle has not confirmed the new plan yet. The current membership stays until Paddle confirms it.'
            : 'The payment is complete, and the membership is still updating.', 'warn', 'billing');
    }
    global.addEventListener('sounder:paddle-checkout', (event) => {
      if (event.detail?.name === 'checkout.completed') {
        const transactionId = event.detail?.data?.transaction_id || event.detail?.data?.id || urlParams.get('_ptxn') || '';
        confirmReturnedPayment('paddle', { transactionId });
      }
    });
    const paidProvider = urlParams.get('paid');
    const returnedSubscription = urlParams.get('subscription_id') || '';
    const returnedTransaction = urlParams.get('_ptxn') || '';
    if (paidProvider === 'paypal' || returnedSubscription.startsWith('I-') || urlParams.get('ba_token')) {
      await confirmReturnedPayment('paypal', { subscriptionId: returnedSubscription });
    } else if (paidProvider === 'paddle' || returnedTransaction) {
      await confirmReturnedPayment('paddle', { transactionId: returnedTransaction });
    } else if (paidProvider === 'razorpay') {
      await confirmReturnedPayment('razorpay', { subscriptionId: returnedSubscription });
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
