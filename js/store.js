/**
 * SounderStore — Public listings plus signed-in account calls to Cloudflare Workers.
 * Relative paths keep GitHub Pages working at `/` and `/Sounder/`.
 */
(function (global) {
  'use strict';

  const STORAGE_KEYS = {
    SESSION: 'sounder_session_v2',
    LOCAL_STATS: 'sounder_local_stats_v1'
  };

  const DEFAULT_TIERS = {
    subordinate_hog: { id: 'subordinate_hog', name: 'Subordinate Hog', weight: 1, bannerHeightPx: 36, maxOfferings: 0, hasDrawer: false, hasAdSlot: false, hasAbTaglines: false },
    dominant_hog: { id: 'dominant_hog', name: 'Dominant Hogs', weight: 2, bannerHeightPx: 48, maxOfferings: 3, hasDrawer: true, hasAdSlot: false, hasAbTaglines: false },
    matriarch: { id: 'matriarch', name: 'Matriarchs', weight: 3, bannerHeightPx: 64, maxOfferings: 4, hasDrawer: true, hasAdSlot: true, hasAbTaglines: true }
  };

  const VALID_TIERS = ['subordinate_hog', 'dominant_hog', 'matriarch'];
  const ALLOWED_LOGOS = [
    'boar.svg', 'crown.svg', 'acorn.svg', 'pine.svg', 'mushroom.svg', 'paws.svg',
    'sparkles.svg', 'megaphone.svg', 'trophy.svg', 'rocket.svg', 'coins.svg',
    'palette.svg', 'star.svg', 'party.svg', 'leaf.svg', 'shield.svg'
  ];

  const DEFAULT_WORKERS = {
    accounts: 'https://sounder-accounts.frolickingpiggy.workers.dev',
    paypal: 'https://sounder-paypal.frolickingpiggy.workers.dev',
    razorpay: 'https://sounder-razorpay.frolickingpiggy.workers.dev',
    paddle: 'https://sounder-paddle.frolickingpiggy.workers.dev',
    analytics: 'https://sounder-analytics.frolickingpiggy.workers.dev'
  };

  let _configCache = null;
  let _staticUsersCache = null;
  let _liveListingsCache = null;

  function resolveRelative(relPath) {
    return new URL(relPath, global.location.href).href;
  }

  async function fetchJson(relPath) {
    const res = await fetch(resolveRelative(relPath), { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Failed to fetch ${relPath}: HTTP ${res.status}`);
    return res.json();
  }

  async function loadConfig() {
    if (_configCache) return _configCache;
    try {
      _configCache = await fetchJson('./data/config.json');
    } catch (err) {
      _configCache = {
        site: { name: 'Sounder', publicBaseUrl: 'https://frolicking-piggy.github.io/Sounder/' },
        workers: DEFAULT_WORKERS,
        prices: { dominantUsd: 6.5, matriarchUsd: 8 },
        tierWeights: { subordinate_hog: 1, dominant_hog: 2, matriarch: 3 },
        defaultRotateIntervalSec: 7,
        tiers: DEFAULT_TIERS,
        categories: [
          'Developer Tools',
          'Business & Productivity',
          'Design & Creative',
          'Marketing & Growth',
          'Payments & Finance',
          'Shops & Retail',
          'Food & Drink',
          'Health & Wellness',
          'Education & Courses',
          'Home & Local Services',
          'Art, Music & Writing',
          'Photography & Video',
          'Games & Apps'
        ]
      };
    }
    _configCache.workers = { ...DEFAULT_WORKERS, ...(_configCache.workers || {}) };
    return _configCache;
  }

  function workerUrl(config, name) {
    const cfg = config || _configCache || {};
    return String((cfg.workers && cfg.workers[name]) || DEFAULT_WORKERS[name] || '').replace(/\/+$/, '');
  }

  async function dashboardUrl(query) {
    const config = await loadConfig();
    const base = String(config?.site?.publicBaseUrl || '').trim() || new URL('./', global.location.href).href;
    const url = new URL('dashboard.html', base.endsWith('/') ? base : base + '/');
    for (const [key, value] of Object.entries(query || {})) {
      if (value) url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  async function workerFetch(name, path, options) {
    const config = await loadConfig();
    const base = workerUrl(config, name);
    const headers = { 'Content-Type': 'application/json', ...((options && options.headers) || {}) };
    const session = getSession();
    if (session && session.token && !headers.Authorization) headers.Authorization = 'Bearer ' + session.token;
    const res = await fetch(base + path, { ...(options || {}), headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || ('Request failed (' + res.status + ')'));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function loadStaticUsers() {
    if (_staticUsersCache) return _staticUsersCache.map(u => structuredClone(u));
    const idx = await fetchJson('./data/users/index.json');
    const files = Array.isArray(idx.users) ? idx.users : [];
    const results = await Promise.all(files.map(async (filename) => {
      try {
        const doc = await fetchJson(`./data/users/${filename}`);
        doc._sourceFile = filename;
        return doc;
      } catch {
        return null;
      }
    }));
    _staticUsersCache = results.filter(Boolean);
    return _staticUsersCache.map(u => structuredClone(u));
  }

  async function loadLiveListings() {
    if (_liveListingsCache) return _liveListingsCache.map(u => structuredClone(u));
    try {
      const data = await workerFetch('accounts', '/listings', { method: 'GET' });
      _liveListingsCache = Array.isArray(data.listings) ? data.listings : [];
    } catch {
      _liveListingsCache = [];
    }
    return _liveListingsCache.map(u => structuredClone(u));
  }

  async function loadAllUsers() {
    const live = await loadLiveListings();
    return live.filter(u => u && u.handle);
  }

  function listingIsActive(user, company) {
    if ((company.status || 'active') !== 'active') return false;
    if (user.tier === 'dominant_hog' || user.tier === 'matriarch' || user.founder) return true;
    return (user.listingStatus || 'active') === 'active';
  }

  async function getAllActiveCompanies() {
    const users = await loadAllUsers();
    const list = [];
    for (const u of users) {
      for (const co of (Array.isArray(u.companies) ? u.companies : [])) {
        if (!listingIsActive(u, co)) continue;
        list.push({
          ...structuredClone(co),
          ownerHandle: u.handle,
          ownerName: u.name,
          tier: u.tier || 'subordinate_hog'
        });
      }
    }
    return list;
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SESSION);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setSession(userDoc, token) {
    const prev = getSession() || {};
    const session = {
      handle: userDoc.username || userDoc.handle,
      username: userDoc.username || userDoc.handle,
      email: userDoc.email,
      name: userDoc.name,
      tier: userDoc.tier,
      founder: !!userDoc.founder,
      token: token || prev.token || '',
      loggedInAt: new Date().toISOString()
    };
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
    return session;
  }

  function clearSession() {
    try { localStorage.removeItem(STORAGE_KEYS.SESSION); } catch {}
    try { sessionStorage.removeItem(STORAGE_KEYS.SESSION); } catch {}
    try {
      const doomed = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && /^sounder_session/i.test(key)) doomed.push(key);
      }
      doomed.forEach(key => localStorage.removeItem(key));
    } catch {}
    try {
      const doomed = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key && /^sounder_session/i.test(key)) doomed.push(key);
      }
      doomed.forEach(key => sessionStorage.removeItem(key));
    } catch {}
  }

  function signOut() {
    clearSession();
  }

  function captureTokenFromHash() {
    const hash = String(global.location.hash || '');
    const match = hash.match(/token=([^&]+)/);
    if (!match) return '';
    const token = decodeURIComponent(match[1]);
    const session = getSession() || {};
    session.token = token;
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
    history.replaceState(null, '', global.location.pathname + global.location.search);
    return token;
  }

  async function getCurrentUser() {
    captureTokenFromHash();
    const sess = getSession();
    if (!sess || !sess.token) return null;
    try {
      const data = await workerFetch('accounts', '/me', { method: 'GET' });
      if (data.user?.needsUsername) {
        setSession(data.user, sess.token);
        return data.user;
      }
      setSession(data.user, sess.token);
      return {
        ...data.user,
        handle: data.user.username
      };
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) clearSession();
      return null;
    }
  }

  async function login(ident, password) {
    try {
      const data = await workerFetch('accounts', '/login', {
        method: 'POST',
        body: JSON.stringify({ username: ident, email: ident, password })
      });
      setSession(data.user, data.token);
      return { ok: true, user: { ...data.user, handle: data.user.username } };
    } catch (err) {
      return { ok: false, error: err.message || 'Could not sign in. If this is a new setup, paste the Accounts Worker code in Cloudflare first.' };
    }
  }

  function slugify(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'maker';
  }

  async function register(payload) {
    try {
      const data = await workerFetch('accounts', '/register', {
        method: 'POST',
        body: JSON.stringify({
          name: payload.name,
          email: payload.email,
          username: payload.handle || payload.username,
          password: payload.password,
          firstCompany: payload.firstCompany
        })
      });
      setSession(data.user, data.token);
      return { ok: true, user: { ...data.user, handle: data.user.username } };
    } catch (err) {
      return { ok: false, error: err.message || 'Could not create the account.' };
    }
  }

  async function saveAccount(userDoc) {
    const data = await workerFetch('accounts', '/account', {
      method: 'PUT',
      body: JSON.stringify({ name: userDoc.name, companies: userDoc.companies || [] })
    });
    _liveListingsCache = null;
    setSession(data.user, getSession()?.token);
    return { ...data.user, handle: data.user.username };
  }

  async function setFounderTier(tier) {
    const data = await workerFetch('accounts', '/account/tier', {
      method: 'POST',
      body: JSON.stringify({ tier })
    });
    setSession(data.user, getSession()?.token);
    return { ...data.user, handle: data.user.username };
  }

  async function chooseUsername(username, firstCompany) {
    const data = await workerFetch('accounts', '/username', {
      method: 'POST',
      body: JSON.stringify({ username, firstCompany: firstCompany || null })
    });
    setSession(data.user, data.token);
    return data.user;
  }

  async function startCheckout(provider, tier, action) {
    return workerFetch(provider, '/checkout', {
      method: 'POST',
      body: JSON.stringify({ tier, action: action || 'subscribe' })
    });
  }

  async function confirmCheckout(provider, details) {
    return workerFetch(provider, '/confirm', {
      method: 'POST',
      body: JSON.stringify(details || {})
    });
  }

  async function loadFx() {
    try {
      const data = await workerFetch('accounts', '/fx', { method: 'GET' });
      if (data && data.ok && data.usdToInr) return data;
    } catch {}
    try {
      const res = await fetch('https://open.er-api.com/v6/latest/USD');
      const data = await res.json();
      const inr = Number(data?.rates?.INR);
      if (inr) return { ok: true, usdToInr: inr };
    } catch {}
    return { ok: false, usdToInr: null };
  }

  function formatPrice(usd, fx) {
    const dollar = '$' + Number(usd).toFixed(2);
    if (fx && fx.ok && fx.usdToInr) {
      const rupees = Math.round(Number(usd) * Number(fx.usdToInr));
      return dollar + ' / month (about ₹' + rupees.toLocaleString('en-IN') + ')';
    }
    return dollar + ' / month. The rupee amount is unavailable right now.';
  }

  function normalizeCompany(co) {
    const tagline = String(co.tagline || (Array.isArray(co.taglines) && co.taglines[0]) || '').trim();
    const taglines = Array.isArray(co.taglines) && co.taglines.length
      ? co.taglines.map(t => String(t || '').trim()).filter(Boolean).slice(0, 3)
      : (tagline ? [tagline] : ['Proud member of the Sounder cross-promotion pack.']);
    const rot = Number(co.bannerConfig?.rotateIntervalSec);
    const rotateIntervalSec = Number.isFinite(rot) && rot >= 1 && rot <= 60 ? rot : 7;
    return {
      id: co.id || `co_${Date.now().toString(36)}`,
      slug: slugify(co.slug || co.name || 'company'),
      name: String(co.name || 'Untitled Business').trim(),
      url: String(co.url || 'https://example.com').trim(),
      logo: ALLOWED_LOGOS.includes(co.logo) ? co.logo : 'boar.svg',
      category: String(co.category || 'Business & Productivity'),
      status: co.status === 'paused' ? 'paused' : 'active',
      tagline: taglines[0],
      taglines,
      perk: String(co.perk || '').trim(),
      ctaLabel: String(co.ctaLabel || 'Visit').trim(),
      badgeText: String(co.badgeText || '').trim(),
      offerings: Array.isArray(co.offerings)
        ? co.offerings.slice(0, 12).map(o => ({
            title: String(o.title || '').trim(),
            subtitle: String(o.subtitle || '').trim(),
            price: String(o.price || '').trim(),
            url: String(o.url || co.url || '').trim(),
            tag: String(o.tag || 'Product').trim()
          })).filter(o => o.title)
        : [],
      adSlot: {
        mode: co.adSlot && co.adSlot.mode === 'sponsor' ? 'sponsor' : 'open',
        sponsorName: String(co.adSlot?.sponsorName || '').trim(),
        headline: String(co.adSlot?.headline || '').trim(),
        ctaLabel: String(co.adSlot?.ctaLabel || '').trim(),
        url: String(co.adSlot?.url || '').trim(),
        rate: String(co.adSlot?.rate || '').trim(),
        bookingUrl: String(co.adSlot?.bookingUrl || '').trim()
      },
      bannerConfig: {
        position: ['top', 'bottom', 'corner'].includes(co.bannerConfig?.position) ? co.bannerConfig.position : 'top',
        theme: ['auto', 'light', 'dark', 'woodland'].includes(co.bannerConfig?.theme) ? co.bannerConfig.theme : 'auto',
        accentColor: /^#[0-9a-fA-F]{6}$/.test(co.bannerConfig?.accentColor || '') ? co.bannerConfig.accentColor : '#C4553A',
        bgColor: /^#[0-9a-fA-F]{6}$/.test(co.bannerConfig?.bgColor || '') ? co.bannerConfig.bgColor : '#FBF8F2',
        fontStyle: ['fredoka', 'bangers', 'nunito'].includes(co.bannerConfig?.fontStyle) ? co.bannerConfig.fontStyle : 'fredoka',
        selectedCategories: Array.isArray(co.bannerConfig?.selectedCategories) ? co.bannerConfig.selectedCategories.filter(Boolean) : [],
        rotateIntervalSec,
        excludeCategories: Array.isArray(co.bannerConfig?.excludeCategories) ? co.bannerConfig.excludeCategories.filter(Boolean) : [],
        excludeCompanies: Array.isArray(co.bannerConfig?.excludeCompanies) ? co.bannerConfig.excludeCompanies.filter(Boolean) : [],
        hidePaths: Array.isArray(co.bannerConfig?.hidePaths) ? co.bannerConfig.hidePaths.filter(Boolean) : [],
        delayMs: Math.max(0, Number(co.bannerConfig?.delayMs) || 0),
        scrollPx: Math.max(0, Number(co.bannerConfig?.scrollPx) || 0),
        announcement: String(co.bannerConfig?.announcement || '').trim(),
        sponsorBarUrl: String(co.bannerConfig?.sponsorBarUrl || '').trim()
      },
      appId: co.appId || slugify(co.slug || co.name) + '-app',
      packageName: String(co.packageName || '').trim()
    };
  }

  function saveUserOverride(userDoc) {
    return userDoc;
  }

  function getLocalStats() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LOCAL_STATS);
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

  function recordLocalEvent(detail) {
    const stats = getLocalStats();
    const type = detail.type || 'impression';
    const slug = detail.companySlug || 'unknown';
    if (!stats.byCompany[slug]) {
      stats.byCompany[slug] = { name: detail.companyName || slug, tier: detail.tier || 'subordinate_hog', impressions: 0, clicks: 0, offeringClicks: 0, sponsorClicks: 0, drawerOpens: 0 };
    }
    const row = stats.byCompany[slug];
    if (type === 'impression') { stats.totals.impressions++; row.impressions++; }
    if (type === 'click') { stats.totals.clicks++; row.clicks++; }
    if (type === 'offering_click') { stats.totals.offeringClicks++; row.offeringClicks++; }
    if (type === 'sponsor_click') { stats.totals.sponsorClicks++; row.sponsorClicks++; }
    if (type === 'drawer_open') { stats.totals.drawerOpens++; row.drawerOpens++; }
    try { localStorage.setItem(STORAGE_KEYS.LOCAL_STATS, JSON.stringify(stats)); } catch {}
    return stats;
  }

  function clearLocalStats() {
    localStorage.removeItem(STORAGE_KEYS.LOCAL_STATS);
    return getLocalStats();
  }

  async function loadPaidStats(filters) {
    const config = await loadConfig();
    const params = new URLSearchParams();
    if (filters?.company) params.set('company', filters.company);
    if (filters?.source) params.set('source', filters.source);
    if (filters?.sourceType) params.set('sourceType', filters.sourceType);
    if (filters?.sources) params.set('sources', filters.sources);
    const qs = params.toString() ? ('?' + params.toString()) : '';
    return workerFetch('analytics', '/stats' + qs, { method: 'GET' });
  }

  async function loadNetworkStats() {
    const local = getLocalStats();
    return {
      source: 'local',
      totals: local.totals,
      byCompany: local.byCompany,
      daily: [],
      dailyByCompany: {},
      days: [],
      variants: local.variants
    };
  }

  function buildScopedAnalytics(networkStats, userCompanies, scope = 'account') {
    const owned = Array.isArray(userCompanies) ? userCompanies : [];
    const byCompany = {};
    const totals = { impressions: 0, clicks: 0, drawerOpens: 0, offeringClicks: 0, sponsorClicks: 0, ctrPct: 0 };
    const list = scope.startsWith('company:')
      ? owned.filter(c => c.slug === scope.slice(8))
      : owned;
    for (const item of list) {
      const src = networkStats.byCompany?.[item.slug] || {};
      byCompany[item.slug] = {
        slug: item.slug,
        name: item.name,
        tier: item.tier,
        impressions: Number(src.impressions) || 0,
        clicks: Number(src.clicks) || 0,
        drawerOpens: Number(src.drawerOpens) || 0,
        offeringClicks: Number(src.offeringClicks) || 0,
        sponsorClicks: Number(src.sponsorClicks) || 0
      };
      totals.impressions += byCompany[item.slug].impressions;
      totals.clicks += byCompany[item.slug].clicks;
      totals.drawerOpens += byCompany[item.slug].drawerOpens;
      totals.offeringClicks += byCompany[item.slug].offeringClicks;
      totals.sponsorClicks += byCompany[item.slug].sponsorClicks;
    }
    totals.ctrPct = totals.impressions ? Number(((totals.clicks / totals.impressions) * 100).toFixed(2)) : 0;
    return { scope, scopeLabel: 'Banner activity', fileSuffix: 'account', totals, byCompany, daily: networkStats.daily || [] };
  }

  function exportLocalStatsCsv(mergedStats, suffix) {
    const stats = mergedStats || getLocalStats();
    const rows = [['business_slug', 'business_name', 'views', 'clicks']];
    for (const [slug, r] of Object.entries(stats.byCompany || {})) {
      rows.push([slug, `"${String(r.name || slug).replace(/"/g, '""')}"`, r.impressions || 0, r.clicks || 0]);
    }
    const blob = new Blob([rows.map(r => r.join(',')).join('\n') + '\n'], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sounder-' + slugify(suffix || 'activity') + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function getVerifiedUserRecord(handle) {
    const user = await getCurrentUser();
    if (user && String(user.username || user.handle).toLowerCase() === String(handle || '').toLowerCase()) return user;
    return user;
  }

  function oauthStartUrl(provider) {
    return workerUrl(_configCache, 'accounts') + '/oauth/' + provider;
  }

  global.SounderStore = {
    STORAGE_KEYS,
    VALID_TIERS,
    ALLOWED_LOGOS,
    DEFAULT_WORKERS,
    loadConfig,
    loadStaticUsers,
    loadAllUsers,
    getVerifiedUserRecord,
    getAllActiveCompanies,
    getSession,
    setSession,
    clearSession,
    signOut,
    captureTokenFromHash,
    getCurrentUser,
    login,
    register,
    saveAccount,
    setFounderTier,
    chooseUsername,
    startCheckout,
    confirmCheckout,
    loadFx,
    formatPrice,
    oauthStartUrl,
    workerUrl,
    dashboardUrl,
    workerFetch,
    normalizeCompany,
    saveUserOverride,
    getLocalStats,
    loadNetworkStats,
    loadPaidStats,
    buildScopedAnalytics,
    recordLocalEvent,
    clearLocalStats,
    exportLocalStatsCsv,
    slugify
  };
})(window);
