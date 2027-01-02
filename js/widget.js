/**
 * Sounder Embeddable Cross-Promotion Banner Widget
 * - Dynamically derives BASE_URL from document.currentScript.src for seamless hosting
 *   on GitHub Pages subpaths (/Sounder/) AND custom domains.
 * - Periodic weighted auto-rotation across ALL matching partner businesses using
 *   TIER_WEIGHTS = { subordinate_hog: 1, dominant_hog: 1.2, matriarch: 1.3 },
 *   avoiding back-to-back repeats and pausing on hover, focus, or open drawer.
 * - Cross-user category filtering via data-categories="Category A,Category B".
 * - Top placement sits in real document flow (prepended first in document.body with
 *   position: sticky; top: 0) and exposes --sounder-bar-height via ResizeObserver.
 */
(function (global) {
  'use strict';

  const TIER_WEIGHTS = Object.freeze({
    subordinate_hog: 1,
    dominant_hog: 2,
    matriarch: 3
  });

  const DEFAULT_ROTATE_INTERVAL_SEC = 7;
  const LOCAL_STATS_KEY = 'sounder_local_stats_v1';

  const currentScriptEl = document.currentScript ||
    Array.from(document.querySelectorAll('script[src]')).find(s => /widget\.js(\?|#|$)/i.test(s.getAttribute('src') || ''));

  function deriveBaseUrl(scriptEl) {
    try {
      const rawSrc = scriptEl && scriptEl.src ? scriptEl.src : global.location.href;
      const u = new URL(rawSrc, global.location.href);
      u.pathname = u.pathname.replace(/\/js\/widget\.js$/i, '/').replace(/\/widget\.js$/i, '/');
      u.search = '';
      u.hash = '';
      return u.href;
    } catch {
      return new URL('./', global.location.href).href;
    }
  }

  const BASE_URL = deriveBaseUrl(currentScriptEl);

  function assetUrl(relPath) {
    return new URL(relPath.replace(/^\.\//, ''), BASE_URL).href;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url, fallback = '#') {
    const raw = String(url || '').trim();
    if (/^https?:\/\//i.test(raw)) return raw;
    return fallback;
  }

  function sanitizeCampaign(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'sounder-host';
  }

  function buildUtmUrl(rawUrl, { medium = 'banner', hostCampaign = '', companySlug = '', tier = 'subordinate_hog' } = {}) {
    const safe = safeUrl(rawUrl, '');
    if (!safe) return '#';
    try {
      const u = new URL(safe);
      const campaign = sanitizeCampaign(hostCampaign || global.location.hostname || 'sounder-host');
      const content = `${sanitizeCampaign(companySlug || 'partner')}_${tier || 'subordinate_hog'}`;
      if (!u.searchParams.has('utm_source')) u.searchParams.set('utm_source', 'sounder');
      if (!u.searchParams.has('utm_medium')) u.searchParams.set('utm_medium', medium);
      if (!u.searchParams.has('utm_campaign')) u.searchParams.set('utm_campaign', campaign);
      if (!u.searchParams.has('utm_content')) u.searchParams.set('utm_content', content);
      return u.href;
    } catch {
      return safe;
    }
  }

  let _analyticsConfigPromise = null;
  let _resolvedAnalyticsEndpoint = null;
  const PAID_TIERS = new Set(['dominant_hog', 'matriarch']);
  const analyticsQueue = [];
  const STORED_LISTINGS_KEY = 'sounder_analytics_stored_listings_v1';
  let analyticsCollectStartedAt = 0;
  let analyticsFlushTimer = null;
  let analyticsBannerEl = null;
  const ANALYTICS_MIN_COLLECT_MS = 60000;

  async function resolveAnalyticsEndpoint(explicitUrl) {
    if (explicitUrl !== undefined && explicitUrl !== null) {
      return String(explicitUrl).trim().replace(/\/+$/, '');
    }
    if (_resolvedAnalyticsEndpoint !== null) return _resolvedAnalyticsEndpoint;
    if (!_analyticsConfigPromise) {
      _analyticsConfigPromise = fetch(assetUrl('data/config.json'), { cache: 'no-cache' })
        .then(r => (r.ok ? r.json() : {}))
        .then(cfg => {
          _resolvedAnalyticsEndpoint = String(cfg?.workers?.analytics || cfg?.analyticsEndpoint || '').trim().replace(/\/+$/, '');
          return _resolvedAnalyticsEndpoint;
        })
        .catch(() => {
          _resolvedAnalyticsEndpoint = '';
          return '';
        });
    }
    return _analyticsConfigPromise;
  }

  function storedListingSet() {
    try {
      const raw = sessionStorage.getItem(STORED_LISTINGS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  }

  function markListingsStored(slugs) {
    const set = storedListingSet();
    for (const slug of slugs) if (slug) set.add(String(slug).toLowerCase());
    try {
      sessionStorage.setItem(STORED_LISTINGS_KEY, JSON.stringify(Array.from(set)));
    } catch {}
  }

  function pageIsActive() {
    return document.visibilityState === 'visible' && document.hidden !== true;
  }

  function bannerIsActive(el) {
    return !!(el && el.isConnected && document.contains(el));
  }

  function canCollectAnalytics(payload) {
    if (!pageIsActive()) return false;
    if (!bannerIsActive(payload.bannerEl || analyticsBannerEl)) return false;
    const featuredPaid = PAID_TIERS.has(payload.tier);
    const hostPaid = PAID_TIERS.has(payload.hostTier);
    if (!featuredPaid && !hostPaid) return false;
    const slug = String(payload.companySlug || '').toLowerCase();
    if (slug && storedListingSet().has(slug)) return false;
    return true;
  }

  function flushAnalyticsQueue(endpoint) {
    if (!analyticsQueue.length) return false;
    if (!analyticsCollectStartedAt || (Date.now() - analyticsCollectStartedAt) < ANALYTICS_MIN_COLLECT_MS) return false;
    if (!pageIsActive()) return false;
    const base = String(endpoint || _resolvedAnalyticsEndpoint || '').trim().replace(/\/+$/, '');
    if (!base) return false;
    const events = analyticsQueue.splice(0, analyticsQueue.length).filter(item => item && item.event && item.company && item.source);
    if (!events.length) return false;
    const body = JSON.stringify({ events });
    const hitUrl = `${base}/batch`;
    const listings = events.map(item => item.company);
    const mark = () => markListingsStored(listings);
    try {
      if (global.navigator && typeof global.navigator.sendBeacon === 'function') {
        const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
        if (global.navigator.sendBeacon(hitUrl, blob)) {
          mark();
          return true;
        }
      }
    } catch {}
    try {
      fetch(hitUrl, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        keepalive: true
      }).then(res => { if (res && res.ok) mark(); }).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  function sendBeaconHit(endpoint, payload) {
    if (!canCollectAnalytics(payload)) return false;
    const source = String(payload.analyticsSource || '').trim();
    if (!source) return false;
    if (!analyticsCollectStartedAt) analyticsCollectStartedAt = Date.now();
    analyticsBannerEl = payload.bannerEl || analyticsBannerEl;
    analyticsQueue.push({
      event: payload.type,
      company: payload.companySlug,
      hostCompany: payload.hostCampaign || '',
      tier: payload.tier || 'subordinate_hog',
      hostTier: payload.hostTier || '',
      source,
      sourceType: payload.sourceType || 'website'
    });
    if (!analyticsFlushTimer) {
      analyticsFlushTimer = setInterval(() => flushAnalyticsQueue(endpoint), 5000);
    }
    return true;
  }

  function matchWildcardPath(pattern, pathname) {
    const p = String(pattern || '').trim();
    if (!p) return false;
    const escaped = p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`, 'i').test(pathname);
  }

  function parseCategories(input) {
    if (!input) return [];
    if (Array.isArray(input)) {
      return input.map(s => String(s || '').trim()).filter(Boolean);
    }
    return String(input)
      .split(',')
      .map(s => s.trim())
      .filter(s => s && s.toLowerCase() !== 'all');
  }

  function filterByCategories(companies, categories) {
    const list = parseCategories(categories);
    if (!list.length) return companies.slice();
    const wanted = new Set(list.map(s => s.toLowerCase()));
    return companies.filter(co => wanted.has(String(co.category || '').trim().toLowerCase()));
  }

  function pickWeighted(companies, rng = Math.random) {
    if (!Array.isArray(companies) || companies.length === 0) return null;
    let totalWeight = 0;
    const weights = companies.map(co => {
      const w = TIER_WEIGHTS[co.tier] || 1;
      totalWeight += w;
      return w;
    });
    if (totalWeight <= 0) return companies[0];
    let r = rng() * totalWeight;
    for (let i = 0; i < companies.length; i++) {
      r -= weights[i];
      if (r < 0) return companies[i];
    }
    return companies[companies.length - 1];
  }

  function pickNextWeighted(companies, currentCompany, rng = Math.random) {
    if (!Array.isArray(companies) || companies.length === 0) return null;
    if (companies.length === 1) return companies[0];
    const currentKey = currentCompany ? (currentCompany.id || currentCompany.slug) : null;
    const candidates = currentKey
      ? companies.filter(c => (c.id || c.slug) !== currentKey)
      : companies;
    return pickWeighted(candidates.length ? candidates : companies, rng);
  }

  function getLocalStats() {
    try {
      const raw = localStorage.getItem(LOCAL_STATS_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {}
    return {
      totals: { impressions: 0, clicks: 0, offeringClicks: 0, sponsorClicks: 0, drawerOpens: 0 },
      variants: { A: 0, B: 0, C: 0 },
      byCompany: {},
      recentEvents: []
    };
  }

  function recordInteraction(detail) {
    const payload = {
      timestamp: new Date().toISOString(),
      hostPath: global.location.pathname,
      ...detail
    };

    try {
      const stats = getLocalStats();
      const slug = payload.companySlug || 'unknown';
      if (!stats.byCompany[slug]) {
        stats.byCompany[slug] = {
          name: payload.companyName || slug,
          tier: payload.tier || 'subordinate_hog',
          impressions: 0,
          clicks: 0,
          offeringClicks: 0,
          sponsorClicks: 0,
          drawerOpens: 0
        };
      }
      const row = stats.byCompany[slug];
      row.name = payload.companyName || row.name;
      row.tier = payload.tier || row.tier;

      if (payload.type === 'impression') { stats.totals.impressions++; row.impressions++; }
      if (payload.type === 'click') { stats.totals.clicks++; row.clicks++; }
      if (payload.type === 'offering_click') { stats.totals.offeringClicks++; row.offeringClicks++; }
      if (payload.type === 'sponsor_click') { stats.totals.sponsorClicks++; row.sponsorClicks++; }
      if (payload.type === 'drawer_open') { stats.totals.drawerOpens++; row.drawerOpens++; }

      if (payload.variant && ['A', 'B', 'C'].includes(payload.variant) && (payload.type === 'impression' || payload.type === 'click')) {
        stats.variants[payload.variant] = (stats.variants[payload.variant] || 0) + 1;
      }

      stats.recentEvents.unshift({
        timestamp: payload.timestamp,
        type: payload.type,
        companySlug: slug,
        companyName: row.name,
        tier: row.tier,
        variant: payload.variant || 'A',
        target: payload.target || ''
      });
      stats.recentEvents = stats.recentEvents.slice(0, 60);
      localStorage.setItem(LOCAL_STATS_KEY, JSON.stringify(stats));
    } catch {}

    try {
      global.dispatchEvent(new CustomEvent('sounder:interaction', { detail: payload }));
    } catch {}

    if (payload.analyticsEndpoint) {
      sendBeaconHit(payload.analyticsEndpoint, payload);
    }
  }

  async function fetchActivePool() {
    const byHandle = new Map();
    try {
      const cfgRes = await fetch(assetUrl('data/config.json'), { cache: 'no-cache' });
      const cfg = cfgRes.ok ? await cfgRes.json() : {};
      const accountsUrl = String(cfg?.workers?.accounts || '').replace(/\/+$/, '');
      if (accountsUrl) {
        const cacheKey = 'sounder_public_listings_v1';
        let listings = null;
        try {
          const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
          if (cached && Date.now() - Number(cached.at || 0) < 60000 && Array.isArray(cached.listings)) listings = cached.listings;
        } catch {}
        if (!listings) {
          const liveRes = await fetch(accountsUrl + '/listings');
          if (liveRes.ok) {
            const live = await liveRes.json();
            listings = live.listings || [];
            try { sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), listings })); } catch {}
          }
        }
        for (const u of (listings || [])) {
          if (u && u.handle) byHandle.set(String(u.handle).toLowerCase(), u);
        }
      }
    } catch {}

    const companies = [];
    for (const u of byHandle.values()) {
      const paid = u.tier === 'dominant_hog' || u.tier === 'matriarch' || u.founder;
      const listingActive = paid || (u.listingStatus || 'active') === 'active';
      if (!listingActive) continue;
      for (const co of (Array.isArray(u.companies) ? u.companies : [])) {
        if ((co.status || 'active') === 'active') {
          companies.push({
            ...co,
            tier: u.tier || 'subordinate_hog',
            ownerHandle: u.handle,
            ownerName: u.name
          });
        }
      }
    }
    return companies;
  }

  /* ================= Top Flow Height & Single-Instance Mount Manager ================= */
  let _activeResizeObserver = null;
  let _activePageInstance = null;
  let _cancelPendingMount = null;
  let _fixedMountSeq = 0;
  let _offsetFixedEls = [];

  function removeAllFixedBannerRoots() {
    if (_cancelPendingMount) {
      _cancelPendingMount();
      _cancelPendingMount = null;
    }
    if (_activePageInstance) {
      _activePageInstance.destroy();
      _activePageInstance = null;
    }
    document.querySelectorAll('#sounder-fixed-banner-root, [data-sounder-fixed-root]').forEach(el => el.remove());
    restoreHostOffsets();
  }

  function restoreHostOffsets() {
    if (_activeResizeObserver) {
      _activeResizeObserver.disconnect();
      _activeResizeObserver = null;
    }
    document.documentElement.style.setProperty('--sounder-bar-height', '0px');
    for (const item of _offsetFixedEls) {
      if (item.el && item.el.isConnected) {
        if (item.prevInlineTop) item.el.style.top = item.prevInlineTop;
        else item.el.style.removeProperty('top');
      }
    }
    _offsetFixedEls = [];
  }

  function syncTopBarHeight(wrapper) {
    if (!wrapper || !wrapper.isConnected) {
      restoreHostOffsets();
      return;
    }
    const barEl = wrapper.querySelector('.sounder-widget-host')?.shadowRoot?.querySelector('.sw-bar');
    const measured = Math.ceil((barEl || wrapper).getBoundingClientRect().height);
    const heightPx = `${Math.max(0, measured)}px`;
    document.documentElement.style.setProperty('--sounder-bar-height', heightPx);

    if (_offsetFixedEls.length === 0) {
      const candidates = document.querySelectorAll('header, nav, [role="banner"], .navbar, .topbar, .site-header');
      candidates.forEach(el => {
        if (el === wrapper || wrapper.contains(el)) return;
        const st = global.getComputedStyle(el);
        const topVal = parseFloat(st.top);
        if (st.position === 'fixed' && !Number.isNaN(topVal) && topVal >= 0 && topVal <= 8) {
          _offsetFixedEls.push({ el, baseTop: topVal, prevInlineTop: el.style.top });
        }
      });
    }
    for (const item of _offsetFixedEls) {
      if (item.el && item.el.isConnected) {
        item.el.style.top = `calc(${item.baseTop}px + ${heightPx})`;
      }
    }
  }

  function buildShadowStyles() {
    return `
      :host {
        all: initial;
        display: block;
        width: 100%;
        max-width: 100%;
        font-family: 'DM Sans', system-ui, -apple-system, sans-serif;
        color: #1F1B16;
        box-sizing: border-box;
      }
      *, *::before, *::after { box-sizing: border-box; }

      .sw-shell {
        position: relative;
        width: 100%;
        max-width: 100%;
        font-family: 'DM Sans', system-ui, -apple-system, sans-serif;
        --sw-fg: #1F1B16;
        --sw-muted: #4E463D;
      }

      .sw-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px 14px;
        width: 100%;
        max-width: 100%;
        background: #FBF8F2;
        color: var(--sw-fg);
        border: 1px solid rgba(31, 27, 22, 0.16);
        border-radius: 10px;
        box-shadow: 0 6px 18px rgba(31, 27, 22, 0.06);
        padding: 5px 16px;
        position: relative;
        transition: background 0.2s ease;
      }

      .sw-bar.sw-swap-anim .sw-left {
        animation: swSlideSwap 0.36s cubic-bezier(0.22, 1, 0.36, 1);
      }

      .sw-shell.sw-edge .sw-bar {
        border-radius: 0;
        border-left: none;
        border-right: none;
        box-shadow: 0 4px 14px rgba(31, 27, 22, 0.08);
      }
      .sw-shell.sw-edge.sw-pos-top .sw-bar { border-top: none; }
      .sw-shell.sw-edge.sw-pos-bottom .sw-bar { border-bottom: none; box-shadow: 0 -4px 14px rgba(31, 27, 22, 0.09); }

      .sw-shell.sw-corner .sw-bar {
        border-radius: 12px;
        max-width: min(400px, calc(100vw - 24px));
        flex-wrap: wrap;
        padding: 12px 16px;
      }

      /* ===== TIER 1: SUBORDINATE HOG (~36px warm ivory linen strip) ===== */
      .sw-tier-subordinate_hog .sw-bar {
        min-height: 36px;
        padding: 5px 16px;
        font-size: 13px;
        background: #FBF8F2;
        color: #1F1B16;
        border-color: rgba(31, 27, 22, 0.16);
      }
      .sw-shell.sw-theme-dark.sw-tier-subordinate_hog .sw-bar {
        background: #1D1915;
        color: #F6F1E7;
        border-color: rgba(246, 241, 231, 0.16);
      }
      .sw-shell.sw-theme-dark.sw-tier-subordinate_hog .sw-tagline { color: #CFC6B7; }
      .sw-tier-subordinate_hog .sw-logo { width: 19px; height: 19px; flex-shrink: 0; }
      .sw-tier-subordinate_hog .sw-name { font-family: 'Fraunces', Georgia, serif; font-weight: 600; font-size: 13.5px; }
      .sw-tier-subordinate_hog .sw-tagline { font-size: 12.5px; color: #4E463D; }
      .sw-tier-subordinate_hog .sw-cta {
        padding: 4px 12px;
        font-size: 12px;
        background: #1B4332;
        color: #FBF8F2;
        border: 2px solid #1F1B16;
        box-shadow: 2.5px 2.5px 0 #1F1B16;
      }

      /* ===== TIER 2: DOMINANT HOGS (~48px rich Deep Forest Pine banner) ===== */
      .sw-tier-dominant_hog .sw-bar {
        min-height: 48px;
        padding: 7px 18px;
        font-size: 14px;
        background: #1B4332;
        color: #FBF8F2;
        border-color: rgba(197, 147, 59, 0.35);
      }
      .sw-tier-dominant_hog .sw-logo { width: 25px; height: 25px; flex-shrink: 0; }
      .sw-tier-dominant_hog .sw-name { font-family: 'Fraunces', Georgia, serif; font-weight: 600; font-size: 15.5px; color: #FBF8F2; }
      .sw-tier-dominant_hog .sw-tagline { font-size: 13.5px; color: rgba(251, 248, 242, 0.86); }
      .sw-tier-dominant_hog .sw-cta {
        padding: 6px 14px;
        font-size: 13px;
        background: #C4553A;
        color: #FBF8F2;
        border: 2px solid #0E0A07;
        box-shadow: 2.5px 2.5px 0 #0E0A07;
      }
      .sw-tier-dominant_hog .sw-drawer-toggle {
        background: #FBF8F2;
        color: #1F1B16;
        border: 2px solid #0E0A07;
        box-shadow: 2.5px 2.5px 0 #0E0A07;
      }
      .sw-tier-dominant_hog .sw-drawer-toggle:hover,
      .sw-tier-dominant_hog .sw-drawer-toggle[aria-expanded="true"] {
        background: #F4EAD3;
        color: #1F1B16;
      }
      .sw-tier-dominant_hog .sw-icon-btn {
        background: #FBF8F2;
        color: #1F1B16;
        border: 2px solid #0E0A07;
        box-shadow: 2px 2px 0 #0E0A07;
      }
      .sw-tier-dominant_hog .sw-icon-btn:hover { background: #C5933B; color: #1F1B16; }

      /* ===== TIER 3: MATRIARCHS (~64px Espresso-Walnut & Brass-Gold spotlight) ===== */
      .sw-tier-matriarch .sw-bar {
        min-height: 64px;
        padding: 10px 20px;
        font-size: 15px;
        background: #241C16;
        color: #FBF8F2;
        border: 1.5px solid #C5933B;
        box-shadow: inset 0 0 0 3px #241C16, inset 0 0 0 4px rgba(197, 147, 59, 0.35), 0 10px 26px rgba(31, 27, 22, 0.18);
      }
      .sw-tier-matriarch .sw-logo-wrap {
        position: relative;
        width: 42px;
        height: 42px;
        border-radius: 50%;
        background: #2F251D;
        border: 1.5px solid #C5933B;
        display: grid;
        place-items: center;
        flex-shrink: 0;
      }
      .sw-tier-matriarch .sw-logo { width: 24px; height: 24px; }
      .sw-crown-badge {
        position: absolute;
        top: -6px;
        right: 0;
        width: 17px;
        height: 17px;
        animation: swCrownWiggle 3s ease-in-out infinite;
        pointer-events: none;
      }
      .sw-tier-matriarch .sw-name { font-family: 'Fraunces', Georgia, serif; font-weight: 600; font-size: 17px; color: #FBF8F2; }
      .sw-tier-matriarch .sw-tagline { font-family: 'Fraunces', Georgia, serif; font-style: italic; font-size: 14px; font-weight: 400; color: rgba(246, 241, 231, 0.86); }
      .sw-tier-matriarch .sw-cta {
        padding: 7px 16px;
        font-size: 13px;
        background: #C5933B;
        color: #1F1B16;
        border: 2px solid #0E0A07;
        box-shadow: 2.5px 2.5px 0 #0E0A07;
      }
      .sw-tier-matriarch .sw-cta:hover { background: #DAA94E; }
      .sw-tier-matriarch .sw-drawer-toggle {
        background: #FBF8F2;
        color: #1F1B16;
        border: 2px solid #0E0A07;
        box-shadow: 2.5px 2.5px 0 #0E0A07;
      }
      .sw-tier-matriarch .sw-drawer-toggle:hover,
      .sw-tier-matriarch .sw-drawer-toggle[aria-expanded="true"] {
        background: #C5933B;
        color: #1F1B16;
      }
      .sw-tier-matriarch .sw-icon-btn {
        background: #FBF8F2;
        color: #1F1B16;
        border: 2px solid #0E0A07;
        box-shadow: 2px 2px 0 #0E0A07;
      }
      .sw-tier-matriarch .sw-icon-btn:hover { background: #C5933B; color: #1F1B16; }

      .sw-left {
        display: flex;
        align-items: center;
        gap: 11px;
        min-width: 0;
        flex: 1 1 220px;
      }

      .sw-text-col {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
        min-width: 0;
        max-width: 100%;
      }

      .sw-name,
      .sw-tagline {
        overflow-wrap: anywhere;
        word-break: break-word;
        max-width: 100%;
      }

      .sw-tier-pill {
        display: inline-flex;
        align-items: center;
        font-family: 'DM Sans', sans-serif;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        font-size: 10px;
        padding: 2px 8px;
        border-radius: 4px;
        max-width: 100%;
      }
      .sw-tier-pill.sub { background: #E8EFE7; color: #1B4332; border: 1px solid rgba(27, 67, 50, 0.22); }
      .sw-tier-pill.dom { background: rgba(251, 248, 242, 0.14); color: #E7C986; border: 1px solid rgba(231, 201, 134, 0.35); }
      .sw-tier-pill.mat { background: rgba(197, 147, 59, 0.18); color: #F4DFA8; border: 1px solid rgba(197, 147, 59, 0.55); }

      .sw-perk {
        display: inline-flex;
        align-items: center;
        background: rgba(217, 228, 218, 0.2);
        color: #E8EFE7;
        border: 1px solid rgba(217, 228, 218, 0.35);
        border-radius: 4px;
        padding: 2px 8px;
        font-size: 11px;
        font-weight: 600;
        max-width: 100%;
      }

      .sw-right {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        flex-shrink: 0;
        max-width: 100%;
      }

      .sw-cta {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        text-decoration: none;
        font-family: 'DM Sans', sans-serif;
        font-weight: 700;
        border-radius: 999px;
        border: 2px solid #1F1B16;
        box-shadow: 2.5px 2.5px 0 #1F1B16;
        white-space: nowrap;
        cursor: pointer;
        transition: transform 0.14s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.14s ease, background 0.14s ease;
      }
      .sw-cta:hover { transform: translate(-1.5px, -1.5px); box-shadow: 4px 4px 0 #0E0A07; }
      .sw-cta:active { transform: translate(1.5px, 1.5px); box-shadow: 1px 1px 0 #0E0A07; }

      .sw-icon-btn {
        background: #FBF8F2;
        color: #1F1B16;
        border: 2px solid #1F1B16;
        border-radius: 999px;
        box-shadow: 2px 2px 0 #1F1B16;
        width: 27px;
        height: 27px;
        display: grid;
        place-items: center;
        font-weight: 800;
        font-size: 11px;
        cursor: pointer;
        padding: 0;
        line-height: 1;
        flex-shrink: 0;
        transition: transform 0.14s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.14s ease, background 0.14s ease;
      }
      .sw-icon-btn:hover { background: #C5933B; color: #1F1B16; transform: translate(-1px, -1px); box-shadow: 3px 3px 0 #0E0A07; }
      .sw-icon-btn:active { transform: translate(1px, 1px); box-shadow: 0.5px 0.5px 0 #0E0A07; }

      .sw-drawer-toggle {
        background: #FBF8F2;
        color: #1F1B16;
        border: 2px solid #1F1B16;
        border-radius: 999px;
        box-shadow: 2.5px 2.5px 0 #1F1B16;
        padding: 4px 11px;
        font-family: 'DM Sans', sans-serif;
        font-weight: 700;
        font-size: 12px;
        cursor: pointer;
        white-space: nowrap;
        transition: transform 0.14s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.14s ease, background 0.14s ease;
      }
      .sw-drawer-toggle:hover { transform: translate(-1.5px, -1.5px); box-shadow: 4px 4px 0 #0E0A07; }
      .sw-drawer-toggle:active { transform: translate(1.5px, 1.5px); box-shadow: 1px 1px 0 #0E0A07; }

      .sw-announce-pill {
        background: #C4553A;
        color: #FBF8F2;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.08em;
        padding: 2px 7px;
        border-radius: 4px;
      }

      /* ===== EDITORIAL LINEN SHOWCASE DRAWER ===== */
      .sw-drawer {
        display: none;
        margin-top: 8px;
        background: #FBF8F2;
        color: #1F1B16;
        border: 1px solid rgba(31, 27, 22, 0.20);
        border-radius: 10px;
        box-shadow: 0 18px 38px rgba(31, 27, 22, 0.14);
        padding: 18px;
        z-index: 20;
        max-width: 100%;
      }
      .sw-shell.sw-edge .sw-drawer {
        position: absolute;
        left: 12px;
        right: 12px;
        max-width: min(980px, calc(100vw - 24px));
        margin: 6px auto 0;
      }
      .sw-shell.sw-pos-bottom.sw-edge .sw-drawer { bottom: calc(100% + 8px); margin-top: 0; }
      .sw-drawer.open { display: block; animation: swSlideIn 0.18s ease-out; }

      .sw-drawer-head {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 6px 10px;
        margin-bottom: 14px;
        padding-bottom: 10px;
        border-bottom: 1px solid rgba(31, 27, 22, 0.14);
      }
      .sw-drawer-title {
        font-family: 'Fraunces', Georgia, serif;
        font-weight: 600;
        font-size: 16px;
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .sw-drawer-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(185px, 100%), 1fr));
        gap: 12px;
      }
      .sw-offering-card {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 6px;
        text-decoration: none;
        color: #1F1B16;
        background: #F6F1E7;
        border: 1px solid rgba(31, 27, 22, 0.14);
        border-radius: 8px;
        padding: 12px;
        min-width: 0;
        overflow-wrap: anywhere;
        transition: border-color 0.14s ease, background 0.14s ease;
      }
      .sw-offering-card:hover { border-color: #1B4332; background: #E8EFE7; }
      .sw-off-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6px; }
      .sw-off-tag { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #1B4332; background: #D9E4DA; padding: 2px 7px; border-radius: 4px; }
      .sw-off-price { font-size: 12px; font-weight: 600; color: #C4553A; }
      .sw-off-title { font-family: 'Fraunces', Georgia, serif; font-weight: 600; font-size: 14.5px; }
      .sw-off-sub { font-size: 12px; color: #4E463D; }

      .sw-ad-box {
        margin-top: 14px;
        padding: 14px 16px;
        border-radius: 8px;
        border: 1px solid rgba(197, 147, 59, 0.55);
        box-shadow: inset 0 0 0 3px #FBF8F2, inset 0 0 0 4px rgba(197, 147, 59, 0.25);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px 14px;
        max-width: 100%;
      }
      .sw-ad-box.sponsor { background: #EDE4D3; }
      .sw-ad-box.open { background: #F6E5DF; border-color: rgba(196, 85, 58, 0.45); }
      .sw-ad-kicker {
        font-family: 'DM Sans', sans-serif;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        font-size: 10px;
        color: #1B4332;
        display: block;
        margin-bottom: 4px;
      }
      .sw-ad-headline { font-family: 'Fraunces', Georgia, serif; font-size: 14px; font-weight: 500; color: #1F1B16; overflow-wrap: anywhere; }

      .sw-drawer-foot {
        margin-top: 12px;
        padding-top: 10px;
        border-top: 1px solid rgba(31, 27, 22, 0.12);
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 6px 10px;
        font-size: 11.5px;
        color: #756B5E;
      }
      .sw-drawer-foot a { color: #1B4332; font-weight: 600; }

      @keyframes swCrownWiggle {
        0%, 100% { transform: rotate(-4deg); }
        50% { transform: rotate(4deg) translateY(-1px); }
      }
      @keyframes swSlideIn {
        from { opacity: 0; transform: translateY(-4px); }
        to { opacity: 1; transform: translateY(0); }
      }
      @keyframes swSlideSwap {
        from { opacity: 0.25; transform: translateX(10px); }
        to { opacity: 1; transform: translateX(0); }
      }
      @media (prefers-reduced-motion: reduce) {
        .sw-crown-badge, .sw-drawer, .sw-bar.sw-swap-anim .sw-left { animation: none !important; }
      }

      @media (max-width: 640px) {
        .sw-bar { flex-wrap: wrap; padding: 6px 12px; gap: 6px 8px; }
        .sw-tier-matriarch .sw-bar { min-height: 54px; padding: 7px 12px; }
        .sw-tier-dominant_hog .sw-bar { min-height: 44px; padding: 6px 12px; }
        .sw-tier-matriarch .sw-logo-wrap { width: 34px; height: 34px; }
        .sw-tier-matriarch .sw-logo { width: 20px; height: 20px; }
        .sw-crown-badge { width: 14px; height: 14px; top: -5px; }
        .sw-tier-matriarch .sw-name { font-size: 15px; }
        .sw-tier-dominant_hog .sw-name { font-size: 14px; }
        .sw-tagline { font-size: 12px !important; line-height: 1.3; }
        .sw-left { flex: 1 1 100%; align-items: flex-start; }
        .sw-right { width: 100%; justify-content: flex-end; }
        .sw-cta { padding: 4px 10px !important; font-size: 12px !important; }
        .sw-drawer { padding: 12px; }
        .sw-shell.sw-edge .sw-drawer { left: 6px; right: 6px; max-width: calc(100vw - 12px); max-height: 68vh; overflow-y: auto; }
      }
    `;
  }

  function renderInto(container, poolOrCompany, options = {}) {
    if (!container) return null;
    const pool = Array.isArray(poolOrCompany) ? poolOrCompany.filter(Boolean) : [poolOrCompany].filter(Boolean);
    if (!pool.length) return null;
    options = options || {};
    options.bannerRoot = options.bannerRoot || container;

    // Clean up any previous auto-rotate timer attached to this container
    if (typeof container._sounderCleanup === 'function') {
      container._sounderCleanup();
    }

    const host = document.createElement('div');
    host.className = 'sounder-widget-host';
    container.innerHTML = '';
    container.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });

    const styleEl = document.createElement('style');
    styleEl.textContent = buildShadowStyles();
    shadow.appendChild(styleEl);

    const shell = document.createElement('div');
    shadow.appendChild(shell);

    let currentCompany = options.weightedInitial && pool.length > 1
      ? pickWeighted(pool)
      : pool[options.startIndex != null ? (options.startIndex % pool.length) : 0];
    let history = [currentCompany];
    let historyPos = 0;

    let drawerOpen = Boolean(options.defaultDrawerOpen);
    let hoverCloseTimer = null;
    let showingAnnouncement = false;
    let isHovered = false;
    let isFocused = false;
    let rotateTimer = null;
    let destroyed = false;

    const hostCampaign = sanitizeCampaign(options.hostCampaign || global.location.hostname || 'sounder-host');
    let analyticsEndpoint = options.analyticsEndpoint !== undefined ? String(options.analyticsEndpoint || '').trim().replace(/\/+$/, '') : '';
    if (options.analyticsEndpoint === undefined && !options.silentStats) {
      resolveAnalyticsEndpoint().then(ep => { analyticsEndpoint = ep; });
    }
    const autoRotateEnabled = options.autoRotate !== false && pool.length > 1;
    const rawInterval = Number(options.rotateIntervalSec);
    const rotateMs = (Number.isFinite(rawInterval) && rawInterval > 0 ? rawInterval : DEFAULT_ROTATE_INTERVAL_SEC) * 1000;

    function stopAutoRotate() {
      if (rotateTimer) {
        clearInterval(rotateTimer);
        rotateTimer = null;
      }
    }

    function shouldPause() {
      return destroyed || isHovered || isFocused || drawerOpen || !host.isConnected;
    }

    function startAutoRotate() {
      stopAutoRotate();
      if (!autoRotateEnabled || destroyed) return;
      rotateTimer = setInterval(() => {
        if (shouldPause()) return;
        advanceWeighted(true);
      }, rotateMs);
    }

    function advanceWeighted(animateSwap) {
      const next = pickNextWeighted(pool, currentCompany);
      if (!next) return;
      currentCompany = next;
      showingAnnouncement = false;
      history = history.slice(0, historyPos + 1);
      history.push(currentCompany);
      if (history.length > 30) history.shift();
      historyPos = history.length - 1;
      render(animateSwap);
      if (typeof options.onLayoutChange === 'function') options.onLayoutChange();
    }

    function resolveTheme(co) {
      const t = options.theme || co.bannerConfig?.theme || 'auto';
      if (t === 'auto') {
        return global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      }
      return t;
    }

    function pickTagline(co, tier) {
      const list = Array.isArray(co.taglines) && co.taglines.length ? co.taglines : [co.tagline || ''];
      if (tier === 'matriarch' && list.length > 1) {
        const idx = Math.floor(Math.random() * Math.min(3, list.length));
        return { text: list[idx], variant: ['A', 'B', 'C'][idx] || 'A' };
      }
      return { text: list[0] || co.tagline || '', variant: 'A' };
    }

    shell.addEventListener('mouseenter', () => {
      isHovered = true;
      clearTimeout(hoverCloseTimer);
      if (options.hoverDrawer !== false) {
        const tier = options.forceTier || currentCompany?.tier || 'subordinate_hog';
        if (tier === 'dominant_hog' || tier === 'matriarch') {
          setDrawerState(true);
        }
      }
    });

    shell.addEventListener('mouseleave', () => {
      isHovered = false;
      clearTimeout(hoverCloseTimer);
      if (options.hoverDrawer !== false) {
        hoverCloseTimer = setTimeout(() => {
          setDrawerState(false);
        }, 220);
      }
    });

    shell.addEventListener('focusin', () => {
      isFocused = true;
    });

    shell.addEventListener('focusout', (e) => {
      if (!shell.contains(e.relatedTarget)) {
        isFocused = false;
      }
    });

    function setDrawerState(openState) {
      const drawer = shell.querySelector('.sw-drawer');
      const toggleBtn = shell.querySelector('.sw-drawer-toggle');
      if (!drawer) {
        drawerOpen = false;
        return;
      }
      const wasOpen = drawerOpen;
      drawerOpen = Boolean(openState);
      drawer.classList.toggle('open', drawerOpen);
      if (toggleBtn) toggleBtn.setAttribute('aria-expanded', drawerOpen ? 'true' : 'false');
      if (drawerOpen && !wasOpen && !options.silentStats && currentCompany) {
        recordInteraction({
          type: 'drawer_open',
          companySlug: currentCompany.slug || currentCompany.id,
          companyName: currentCompany.name,
          tier: options.forceTier || currentCompany.tier || 'subordinate_hog',
          hostCampaign,
          analyticsEndpoint,
          analyticsSource: options.analyticsSource || global.location.href,
          sourceType: options.sourceType || 'website',
          bannerEl: options.bannerRoot || null,
          hostTier: options.hostTier || '',
          variant: 'A'
        });
      }
    }

    function render(animateSwap = false) {
      const co = currentCompany || pool[0];
      const tier = options.forceTier || co.tier || 'subordinate_hog';
      const theme = resolveTheme(co);
      const cfg = co.bannerConfig || {};
      const accent = tier === 'subordinate_hog' ? '#1F7A4C' : (cfg.accentColor || '#FF5A5F');
      const bg = tier === 'matriarch' && cfg.bgColor && cfg.bgColor.toUpperCase() !== '#FFF8E7' && cfg.bgColor.toUpperCase() !== '#FFFDF5' && theme !== 'dark' ? cfg.bgColor : null;
      const fontMap = {
        fredoka: "'Fredoka', 'Nunito', sans-serif",
        bangers: "'Bangers', 'Fredoka', cursive",
        nunito: "'Nunito', system-ui, sans-serif"
      };
      const fontChoice = tier === 'matriarch' ? (fontMap[cfg.fontStyle] || fontMap.fredoka) : fontMap.fredoka;

      const taglineObj = pickTagline(co, tier);
      const hasAnnouncement = tier === 'matriarch' && cfg.announcement && showingAnnouncement;
      const displayCopy = hasAnnouncement ? cfg.announcement : taglineObj.text;

      const isEdge = Boolean(options.edge);
      const pos = options.position || cfg.position || 'top';
      shell.className = `sw-shell sw-tier-${tier} sw-theme-${theme} ${isEdge ? 'sw-edge' : ''} sw-pos-${pos} ${pos === 'corner' ? 'sw-corner' : ''}`;
      shell.style.setProperty('--sw-accent', accent);
      shell.style.setProperty('--sw-font', fontChoice);
      if (bg) shell.style.setProperty('--sw-bg', bg);
      else shell.style.removeProperty('--sw-bg');

      const hasDrawer = tier === 'dominant_hog' || tier === 'matriarch';
      const maxOfferings = tier === 'matriarch' ? 4 : (tier === 'dominant_hog' ? 3 : 0);
      const offerings = hasDrawer && Array.isArray(co.offerings) ? co.offerings.slice(0, maxOfferings) : [];
      const adSlot = tier === 'matriarch' ? (co.adSlot || null) : null;
      const logoSrc = assetUrl(`assets/img/${co.logo || 'boar.svg'}`);
      const crownSrc = assetUrl('assets/img/crown.svg');
      const boarSrc = assetUrl('assets/img/boar.svg');

      const tierPillHtml = tier === 'matriarch'
        ? `<span class="sw-tier-pill mat">MATRIARCH · ${escapeHtml(co.badgeText || '3× SPOTLIGHT')}</span>`
        : tier === 'dominant_hog'
          ? `<span class="sw-tier-pill dom">DOMINANT HOG · 2×</span>`
          : `<span class="sw-tier-pill sub">SOUNDER · 1×</span>`;

      const perkHtml = (tier === 'dominant_hog' || tier === 'matriarch') && co.perk
        ? `<span class="sw-perk">${escapeHtml(co.perk)}</span>`
        : '';

      const logoHtml = tier === 'matriarch'
        ? `<span class="sw-logo-wrap"><img class="sw-logo" src="${logoSrc}" alt="${escapeHtml(co.name)}" /><img class="sw-crown-badge" src="${crownSrc}" alt="Matriarch Crown" /></span>`
        : `<img class="sw-logo" src="${logoSrc}" alt="${escapeHtml(co.name)}" />`;

      const arrowsHtml = pool.length > 1
        ? `<button type="button" class="sw-icon-btn sw-prev" aria-label="Previous partner business" title="Previous partner">◀</button>
           <button type="button" class="sw-icon-btn sw-next" aria-label="Next partner business" title="Next partner">▶</button>`
        : '';

      const drawerBtnHtml = hasDrawer
        ? `<button type="button" class="sw-drawer-toggle" aria-expanded="${drawerOpen ? 'true' : 'false'}">${tier === 'matriarch' ? 'Showcase & Ad ▾' : 'Products ▾'}</button>`
        : '';

      const closeBtnHtml = options.closable !== false
        ? `<button type="button" class="sw-icon-btn sw-close" aria-label="Close Sounder banner" title="Close">✕</button>`
        : '';

      const coSlug = co.slug || co.id;
      const mainCtaHref = buildUtmUrl(co.url, { medium: 'banner', hostCampaign, companySlug: coSlug, tier });

      let drawerHtml = '';
      if (hasDrawer) {
        const offeringsHtml = offerings.length
          ? offerings.map(o => {
              const offHref = buildUtmUrl(o.url || co.url, { medium: 'showcase', hostCampaign, companySlug: coSlug, tier });
              return `
              <a class="sw-offering-card" href="${escapeHtml(offHref)}" target="_blank" rel="noopener noreferrer" data-offering-title="${escapeHtml(o.title)}">
                <div class="sw-off-top">
                  <span class="sw-off-tag">${escapeHtml(o.tag || 'Product')}</span>
                  <span class="sw-off-price">${escapeHtml(o.price || '')}</span>
                </div>
                <div class="sw-off-title">${escapeHtml(o.title)}</div>
                <div class="sw-off-sub">${escapeHtml(o.subtitle || '')}</div>
              </a>
            `;
            }).join('')
          : `<div style="font-size:13px;font-weight:700;color:#5A3E2D;">No products listed yet — add up to ${maxOfferings} offerings in your Sounder dashboard!</div>`;

        let adHtml = '';
        if (tier === 'matriarch' && adSlot) {
          if (adSlot.mode === 'sponsor' && (adSlot.sponsorName || adSlot.headline)) {
            const sponsorHref = buildUtmUrl(adSlot.url || co.url, { medium: 'sponsor', hostCampaign, companySlug: coSlug, tier });
            adHtml = `
              <div class="sw-ad-box sponsor">
                <div style="min-width:0;flex:1 1 200px;">
                  <span class="sw-ad-kicker">SPONSORED SPOT · ${escapeHtml(adSlot.sponsorName || 'PARTNER')}</span>
                  <div class="sw-ad-headline">${escapeHtml(adSlot.headline || 'Featured partner')}</div>
                </div>
                <a class="sw-cta sw-sponsor-link" href="${escapeHtml(sponsorHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(adSlot.ctaLabel || 'Learn More')} →</a>
              </div>
            `;
          } else {
            const openAdHref = buildUtmUrl(adSlot.bookingUrl || adSlot.url || cfg.sponsorBarUrl || co.url, { medium: 'sponsor', hostCampaign, companySlug: coSlug, tier });
            adHtml = `
              <div class="sw-ad-box open">
                <div style="min-width:0;flex:1 1 200px;">
                  <span class="sw-ad-kicker">OPEN AD SPOT · ${escapeHtml(adSlot.rate || '$99/mo')}</span>
                  <div class="sw-ad-headline">${escapeHtml(adSlot.headline || `Advertise here inside ${co.name}'s Matriarch showcase — host keeps 100%.`)}</div>
                </div>
                <a class="sw-cta sw-sponsor-link" href="${escapeHtml(openAdHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(adSlot.ctaLabel || 'Advertise Here')} →</a>
              </div>
            `;
          }
        }

        const sponsorBarHref = cfg.sponsorBarUrl ? buildUtmUrl(cfg.sponsorBarUrl, { medium: 'sponsor', hostCampaign, companySlug: coSlug, tier }) : '';
        const sponsorBarLink = tier === 'matriarch' && sponsorBarHref
          ? `<a class="sw-sponsor-link" href="${escapeHtml(sponsorBarHref)}" target="_blank" rel="noopener noreferrer">Sponsor this bar →</a>`
          : '';

        drawerHtml = `
          <div class="sw-drawer ${drawerOpen ? 'open' : ''}" role="region" aria-label="${escapeHtml(co.name)} showcase drawer">
            <div class="sw-drawer-head">
              <div class="sw-drawer-title">
                <img src="${boarSrc}" alt="" width="20" height="20" />
                <span>${escapeHtml(co.name)} — Products &amp; Services (${offerings.length}/${maxOfferings})</span>
              </div>
              <span style="font-size:12px;font-weight:800;color:#7A3E1D;">${escapeHtml(co.category || 'Small Business')} · ${TIER_WEIGHTS[tier] || 1}× Share</span>
            </div>
            <div class="sw-drawer-grid">${offeringsHtml}</div>
            ${adHtml}
            <div class="sw-drawer-foot">
              <span>Powered by <a href="${assetUrl('index.html')}" target="_blank" rel="noopener noreferrer">Sounder Wild Boar Pack</a></span>
              ${sponsorBarLink}
            </div>
          </div>
        `;
      }

      const ctaText = tier === 'subordinate_hog' ? 'Visit →' : `${escapeHtml(co.ctaLabel || 'Visit')} →`;

      shell.innerHTML = `
        <div class="sw-bar ${animateSwap ? 'sw-swap-anim' : ''}" data-tier="${escapeHtml(tier)}" data-company="${escapeHtml(co.slug || co.id)}" data-category="${escapeHtml(co.category || '')}" data-owner="${escapeHtml(co.ownerHandle || '')}">
          <div class="sw-left">
            ${logoHtml}
            <div class="sw-text-col">
              ${tierPillHtml}
              <strong class="sw-name">${escapeHtml(co.name)}</strong>
              ${hasAnnouncement ? '<span class="sw-announce-pill">NEWS</span>' : ''}
              <span class="sw-tagline">${escapeHtml(displayCopy)}</span>
              ${perkHtml}
            </div>
          </div>
          <div class="sw-right">
            ${drawerBtnHtml}
            <a class="sw-cta sw-main-cta" href="${escapeHtml(mainCtaHref)}" target="_blank" rel="noopener noreferrer">${ctaText}</a>
            ${arrowsHtml}
            ${closeBtnHtml}
          </div>
        </div>
        ${drawerHtml}
      `;

      if (!options.silentStats) {
        recordInteraction({
          type: 'impression',
          companySlug: coSlug,
          companyName: co.name,
          category: co.category || '',
          ownerHandle: co.ownerHandle || '',
          tier,
          hostCampaign,
          analyticsEndpoint,
          analyticsSource: options.analyticsSource || global.location.href,
          sourceType: options.sourceType || 'website',
          bannerEl: options.bannerRoot || null,
          hostTier: options.hostTier || '',
          variant: taglineObj.variant
        });
      }

      const toggleBtn = shell.querySelector('.sw-drawer-toggle');
      if (toggleBtn) {
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          setDrawerState(!drawerOpen);
        });
      }

      const mainCta = shell.querySelector('.sw-main-cta');
      if (mainCta) {
        mainCta.addEventListener('click', () => {
          recordInteraction({
            type: 'click',
            companySlug: coSlug,
            companyName: co.name,
            category: co.category || '',
            tier,
            hostCampaign,
            analyticsEndpoint,
            analyticsSource: options.analyticsSource || global.location.href,
            sourceType: options.sourceType || 'website',
            bannerEl: options.bannerRoot || null,
            hostTier: options.hostTier || '',
            variant: taglineObj.variant,
            target: mainCtaHref
          });
        });
      }

      shell.querySelectorAll('.sw-offering-card').forEach(card => {
        card.addEventListener('click', () => {
          recordInteraction({
            type: 'offering_click',
            companySlug: coSlug,
            companyName: co.name,
            tier,
            hostCampaign,
            analyticsEndpoint,
            analyticsSource: options.analyticsSource || global.location.href,
            sourceType: options.sourceType || 'website',
            bannerEl: options.bannerRoot || null,
            hostTier: options.hostTier || '',
            variant: taglineObj.variant,
            target: card.getAttribute('data-offering-title') || ''
          });
        });
      });

      shell.querySelectorAll('.sw-sponsor-link').forEach(link => {
        link.addEventListener('click', () => {
          recordInteraction({
            type: 'sponsor_click',
            companySlug: coSlug,
            companyName: co.name,
            tier,
            hostCampaign,
            analyticsEndpoint,
            analyticsSource: options.analyticsSource || global.location.href,
            sourceType: options.sourceType || 'website',
            bannerEl: options.bannerRoot || null,
            hostTier: options.hostTier || '',
            variant: taglineObj.variant,
            target: link.getAttribute('href') || ''
          });
        });
      });

      const prevBtn = shell.querySelector('.sw-prev');
      if (prevBtn) {
        prevBtn.addEventListener('click', () => {
          if (historyPos > 0) {
            historyPos--;
            currentCompany = history[historyPos];
          } else {
            currentCompany = pickNextWeighted(pool, currentCompany);
          }
          showingAnnouncement = false;
          render(true);
          startAutoRotate();
          if (typeof options.onLayoutChange === 'function') options.onLayoutChange();
        });
      }

      const nextBtn = shell.querySelector('.sw-next');
      if (nextBtn) {
        nextBtn.addEventListener('click', () => {
          if (tier === 'matriarch' && cfg.announcement && !showingAnnouncement) {
            showingAnnouncement = true;
            render(true);
          } else {
            advanceWeighted(true);
          }
          startAutoRotate();
        });
      }

      const closeBtn = shell.querySelector('.sw-close');
      if (closeBtn) {
        closeBtn.addEventListener('click', () => {
          destroy();
          if (typeof options.onClose === 'function') options.onClose();
        });
      }
    }

    function destroy() {
      destroyed = true;
      stopAutoRotate();
      clearTimeout(hoverCloseTimer);
      host.remove();
    }

    container._sounderCleanup = destroy;
    render(false);
    startAutoRotate();

    return {
      host,
      shadow,
      setDrawer: setDrawerState,
      stopAutoRotate,
      startAutoRotate,
      advanceNow() { advanceWeighted(true); },
      getCurrentCompany() { return currentCompany; },
      getPool() { return pool.slice(); },
      destroy
    };
  }

  async function mountPageBanner(opts = {}) {
    const mySeq = ++_fixedMountSeq;
    removeAllFixedBannerRoots();

    const allCompanies = await fetchActivePool();
    if (mySeq !== _fixedMountSeq) return null;
    if (!allCompanies.length) return null;

    const hostCompanySlug = (opts.company || '').toLowerCase();
    const hostCompany = allCompanies.find(c => (c.slug || '').toLowerCase() === hostCompanySlug) || null;
    const hostCfg = hostCompany?.bannerConfig || {};

    const hidePaths = Array.isArray(opts.hidePaths) ? opts.hidePaths : (hostCfg.hidePaths || []);
    if (hidePaths.some(pat => matchWildcardPath(pat, global.location.pathname))) {
      return null;
    }

    // Selected categories: explicit option/script attribute takes priority, then host company's saved categories
    const explicitCats = opts.categories !== undefined ? parseCategories(opts.categories) : parseCategories(hostCfg.selectedCategories);
    const exclCats = new Set((opts.excludeCategories || hostCfg.excludeCategories || []).map(s => s.toLowerCase()));
    const exclCos = new Set((opts.excludeCompanies || hostCfg.excludeCompanies || []).map(s => s.toLowerCase()));

    let filtered = filterByCategories(allCompanies, explicitCats).filter(co => {
      if (exclCats.has(String(co.category || '').toLowerCase())) return false;
      if (exclCos.has(String(co.slug || '').toLowerCase())) return false;
      if (opts.forceTier && co.tier !== opts.forceTier) return false;
      return true;
    });

    // Exclude host company itself only if other matching partner businesses exist
    if (hostCompany && !opts.includeSelf) {
      const withoutSelf = filtered.filter(co => co.slug !== hostCompany.slug);
      if (withoutSelf.length > 0) filtered = withoutSelf;
    }

    // If user chose categories that currently have 0 matches, gracefully fall back to full pack
    if (!filtered.length) filtered = allCompanies;

    const resolvedAnalyticsUrl = await resolveAnalyticsEndpoint(opts.analyticsUrl);
    if (mySeq !== _fixedMountSeq) return null;

    const pos = opts.position || hostCfg.position || 'top';
    const delayMs = Number(opts.delayMs ?? hostCfg.delayMs ?? 0);
    const scrollPx = Number(opts.scrollPx ?? hostCfg.scrollPx ?? 0);
    const rotateIntervalSec = Number(opts.rotateIntervalSec ?? hostCfg.rotateIntervalSec ?? DEFAULT_ROTATE_INTERVAL_SEC);
    const hostCampaign = hostCompany?.slug || opts.company || global.location.hostname || 'sounder-host';

    const doMount = () => {
      if (mySeq !== _fixedMountSeq) return null;
      removeAllFixedBannerRoots();

      const wrapper = document.createElement('div');
      wrapper.id = 'sounder-fixed-banner-root';
      wrapper.setAttribute('data-sounder-fixed-root', 'true');
      wrapper.setAttribute('data-sounder-position', pos);
      wrapper.setAttribute('data-sounder-categories', explicitCats.join(','));
      wrapper.style.zIndex = '2147483000';

      if (pos === 'top') {
        wrapper.style.position = 'sticky';
        wrapper.style.top = '0';
        wrapper.style.left = '0';
        wrapper.style.right = '0';
        wrapper.style.width = '100%';
        wrapper.style.display = 'block';
        document.body.insertBefore(wrapper, document.body.firstChild);
      } else if (pos === 'bottom') {
        wrapper.style.position = 'fixed';
        wrapper.style.left = '0';
        wrapper.style.right = '0';
        wrapper.style.bottom = '0';
        wrapper.style.width = '100%';
        document.body.appendChild(wrapper);
      } else {
        wrapper.style.position = 'fixed';
        wrapper.style.right = '12px';
        wrapper.style.bottom = '12px';
        wrapper.style.maxWidth = 'calc(100vw - 24px)';
        document.body.appendChild(wrapper);
      }

      const inst = renderInto(wrapper, filtered, {
        edge: pos !== 'corner',
        position: pos,
        theme: opts.theme || hostCfg.theme || 'auto',
        forceTier: opts.forceTier || null,
        hostCampaign,
        hostTier: hostCompany?.tier || 'subordinate_hog',
        analyticsSource: global.location.href,
        sourceType: 'website',
        analyticsEndpoint: resolvedAnalyticsUrl,
        weightedInitial: true,
        autoRotate: opts.autoRotate !== false,
        rotateIntervalSec,
        closable: true,
        onLayoutChange() {
          if (pos === 'top' && mySeq === _fixedMountSeq) syncTopBarHeight(wrapper);
        },
        onClose() {
          wrapper.remove();
          if (_activePageInstance === inst) _activePageInstance = null;
          restoreHostOffsets();
        }
      });

      _activePageInstance = inst;
      if (pos === 'top') {
        syncTopBarHeight(wrapper);
        if (typeof global.ResizeObserver === 'function') {
          _activeResizeObserver = new global.ResizeObserver(() => syncTopBarHeight(wrapper));
          _activeResizeObserver.observe(wrapper);
        }
      }
      return inst;
    };

    return new Promise((resolve) => {
      let delayTimer = null;
      let scrollHandler = null;

      _cancelPendingMount = () => {
        if (delayTimer) { clearTimeout(delayTimer); delayTimer = null; }
        if (scrollHandler) { global.removeEventListener('scroll', scrollHandler); scrollHandler = null; }
      };

      const scheduleMount = () => {
        if (mySeq !== _fixedMountSeq) { resolve(null); return; }
        if (scrollPx > 0 && global.scrollY < scrollPx) {
          scrollHandler = () => {
            if (mySeq !== _fixedMountSeq) {
              global.removeEventListener('scroll', scrollHandler);
              resolve(null);
              return;
            }
            if (global.scrollY >= scrollPx) {
              global.removeEventListener('scroll', scrollHandler);
              scrollHandler = null;
              _cancelPendingMount = null;
              resolve(doMount());
            }
          };
          global.addEventListener('scroll', scrollHandler, { passive: true });
        } else {
          _cancelPendingMount = null;
          resolve(doMount());
        }
      };

      if (delayMs > 0) {
        delayTimer = setTimeout(scheduleMount, delayMs);
      } else {
        scheduleMount();
      }
    });
  }

  global.SounderWidget = {
    BASE_URL,
    TIER_WEIGHTS,
    DEFAULT_ROTATE_INTERVAL_SEC,
    buildUtmUrl,
    parseCategories,
    filterByCategories,
    pickWeighted,
    pickNextWeighted,
    fetchActivePool,
    renderInto,
    mountPageBanner,
    getActiveInstance() { return _activePageInstance; },
    getLocalStats,
    clearLocalStats() {
      localStorage.removeItem(LOCAL_STATS_KEY);
    }
  };

  if (currentScriptEl && currentScriptEl.getAttribute('data-auto-mount') !== 'false') {
    const autoOpts = {
      company: currentScriptEl.getAttribute('data-company') || '',
      position: currentScriptEl.getAttribute('data-position') || '',
      theme: currentScriptEl.getAttribute('data-theme') || '',
      forceTier: currentScriptEl.getAttribute('data-force-tier') || '',
      analyticsUrl: currentScriptEl.hasAttribute('data-analytics-url') ? currentScriptEl.getAttribute('data-analytics-url') : undefined,
      categories: currentScriptEl.hasAttribute('data-categories') ? currentScriptEl.getAttribute('data-categories') : undefined,
      rotateIntervalSec: currentScriptEl.getAttribute('data-rotate-interval') ? Number(currentScriptEl.getAttribute('data-rotate-interval')) : undefined,
      delayMs: currentScriptEl.getAttribute('data-delay-ms') ? Number(currentScriptEl.getAttribute('data-delay-ms')) : undefined,
      scrollPx: currentScriptEl.getAttribute('data-scroll-px') ? Number(currentScriptEl.getAttribute('data-scroll-px')) : undefined
    };
    const start = () => {
      if (currentScriptEl.hasAttribute('data-company') || currentScriptEl.getAttribute('data-auto-mount') === 'true') {
        mountPageBanner(autoOpts).catch(err => console.warn('[SounderWidget] Auto-mount failed:', err));
      }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start);
    } else {
      start();
    }
  }
})(window);
