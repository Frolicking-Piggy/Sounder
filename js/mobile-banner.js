/**
 * Sounder mobile-app banner. Same listing rotation as the website banner,
 * and it reports a heartbeat so an unpaid account stays active when the app banner is live.
 */
(function (global) {
  'use strict';

  const scriptEl = document.currentScript ||
    Array.from(document.querySelectorAll('script[src]')).find(s => /mobile-banner\.js(\?|#|$)/i.test(s.getAttribute('src') || ''));

  function deriveBaseUrl() {
    try {
      const u = new URL(scriptEl && scriptEl.src ? scriptEl.src : global.location.href, global.location.href);
      u.pathname = u.pathname.replace(/\/js\/mobile-banner\.js$/i, '/');
      u.search = '';
      u.hash = '';
      return u.href;
    } catch {
      return new URL('./', global.location.href).href;
    }
  }

  const BASE = deriveBaseUrl();
  const company = (scriptEl && scriptEl.getAttribute('data-company')) || '';
  const username = (scriptEl && scriptEl.getAttribute('data-username')) || '';
  const appId = (scriptEl && scriptEl.getAttribute('data-app')) || (company ? company + '-app' : 'mobile-app');
  const packageName = String((scriptEl && scriptEl.getAttribute('data-package')) || '').trim();
  const heartbeatToken = (scriptEl && scriptEl.getAttribute('data-heartbeat-token')) || '';
  const PAID_TIERS = { dominant_hog: true, matriarch: true };
  const analyticsQueue = [];
  let collectStartedAt = 0;
  let analyticsEndpoint = '';
  let hostPaid = false;
  const STORED_KEY = 'sounder_analytics_stored_listings_v1';

  function storedSet() {
    try { return new Set(JSON.parse(sessionStorage.getItem(STORED_KEY) || '[]')); } catch { return new Set(); }
  }
  function markStored(slugs) {
    const set = storedSet();
    slugs.forEach(s => set.add(String(s).toLowerCase()));
    try { sessionStorage.setItem(STORED_KEY, JSON.stringify(Array.from(set))); } catch {}
  }
  function pageActive() {
    return document.visibilityState === 'visible' && document.hidden !== true;
  }
  function bannerActive() {
    const el = document.getElementById('sounder-mobile-banner');
    return !!(el && el.isConnected && document.contains(el));
  }
  function canCollect(co) {
    if (!packageName || !pageActive() || !bannerActive()) return false;
    if (!(PAID_TIERS[co.tier] || hostPaid)) return false;
    return !storedSet().has(String(co.slug || '').toLowerCase());
  }
  function queueEvent(co, event) {
    if (!canCollect(co)) return;
    if (!collectStartedAt) collectStartedAt = Date.now();
    analyticsQueue.push({
      event,
      company: co.slug,
      hostCompany: company,
      source: packageName,
      sourceType: 'app'
    });
  }

  function asset(path) {
    return new URL(path, BASE).href;
  }

  async function loadPool() {
    let listings = [];
    try {
      const cfg = await fetch(asset('data/config.json')).then(r => r.json());
      const accounts = String(cfg?.workers?.accounts || '').replace(/\/+$/, '');
      analyticsEndpoint = String(cfg?.workers?.analytics || cfg?.analyticsEndpoint || '').replace(/\/+$/, '');
      if (accounts) {
        const cacheKey = 'sounder_public_listings_v1';
        try {
          const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
          if (cached && Date.now() - Number(cached.at || 0) < 60000 && Array.isArray(cached.listings)) listings = cached.listings;
        } catch {}
        if (!listings.length) {
          const live = await fetch(accounts + '/listings').then(r => r.json());
          listings = live.listings || [];
          try { sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), listings })); } catch {}
        }
        if (username) {
          const headers = { 'Content-Type': 'application/json' };
          try {
            const sess = JSON.parse(localStorage.getItem('sounder_session_v2') || 'null');
            if (sess && sess.token) headers.Authorization = 'Bearer ' + sess.token;
          } catch {}
          fetch(accounts + '/banner/mobile-heartbeat', {
            method: 'POST',
            headers,
            body: JSON.stringify({ username, appId, company, heartbeatToken })
          }).catch(() => {});
        }
      }
    } catch {}
    const byHandle = new Map();
    for (const u of listings) if (u && u.handle) byHandle.set(String(u.handle).toLowerCase(), u);
    const pool = [];
    for (const u of byHandle.values()) {
      const paid = u.tier === 'dominant_hog' || u.tier === 'matriarch' || u.founder;
      if (!paid && (u.listingStatus || 'active') !== 'active') continue;
      for (const co of u.companies || []) {
        if ((co.status || 'active') !== 'active') continue;
        if (company && co.slug === company) {
          hostPaid = paid;
          continue;
        }
        pool.push({ ...co, tier: u.tier || 'subordinate_hog' });
      }
    }
    return pool;
  }

  function mount(pool) {
    const host = document.createElement('div');
    host.id = 'sounder-mobile-banner';
    host.setAttribute('data-sounder-mobile', 'true');
    host.style.cssText = 'font-family:Georgia,serif;background:#F6F1E7;color:#1F1B16;border:2px solid #1B4332;padding:10px 12px;margin:0 0 12px;';
    document.body.insertBefore(host, document.body.firstChild);
    if (!pool.length) {
      host.textContent = 'Sounder pack partners will appear here.';
      return;
    }
    let idx = 0;
    let current = pool[0];
    const draw = () => {
      current = pool[idx % pool.length];
      idx += 1;
      const offerings = Array.isArray(current.offerings) ? current.offerings.slice(0, 4) : [];
      const ad = current.adSlot || {};
      host.innerHTML = '<strong>Sounder pack</strong> · ' + (current.name || '') +
        '<div style="margin-top:4px;">' + (current.tagline || '') + '</div>' +
        '<a class="sounder-mobile-cta" href="' + (current.url || '#') + '" target="_blank" rel="noopener" style="color:#C4553A;font-weight:700;">' + (current.ctaLabel || 'Visit') + '</a>' +
        (offerings.length ? ' · <button type="button" class="sounder-mobile-drawer" style="font:inherit;">Showcase</button>' : '') +
        (ad.url || ad.bookingUrl ? ' · <a class="sounder-mobile-sponsor" href="' + (ad.url || ad.bookingUrl) + '" target="_blank" rel="noopener">Sponsor</a>' : '');
      queueEvent(current, 'impression');
      const cta = host.querySelector('.sounder-mobile-cta');
      if (cta) cta.addEventListener('click', () => queueEvent(current, 'click'));
      const drawerBtn = host.querySelector('.sounder-mobile-drawer');
      if (drawerBtn) {
        drawerBtn.addEventListener('click', () => {
          queueEvent(current, 'drawer_open');
          const list = offerings.map(o => '<div><a class="sounder-mobile-offering" href="' + (o.url || current.url || '#') + '" target="_blank" rel="noopener">' + (o.title || 'Offer') + '</a></div>').join('');
          const panel = document.createElement('div');
          panel.innerHTML = list;
          host.appendChild(panel);
          panel.querySelectorAll('.sounder-mobile-offering').forEach(link => {
            link.addEventListener('click', () => queueEvent(current, 'offering_click'));
          });
        });
      }
      const sponsor = host.querySelector('.sounder-mobile-sponsor');
      if (sponsor) sponsor.addEventListener('click', () => queueEvent(current, 'sponsor_click'));
    };
    draw();
    setInterval(draw, 7000);
    setInterval(() => {
      if (!analyticsQueue.length || !collectStartedAt || Date.now() - collectStartedAt < 60000) return;
      if (!pageActive() || !bannerActive() || !analyticsEndpoint || !packageName) return;
      const events = analyticsQueue.splice(0, analyticsQueue.length);
      if (!events.length) return;
      fetch(analyticsEndpoint + '/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ events }),
        keepalive: true
      }).then(res => {
        if (res && res.ok) markStored(events.map(e => e.company));
      }).catch(() => {});
    }, 5000);
  }

  async function start() {
    try {
      mount(await loadPool());
    } catch (err) {
      console.warn('[Sounder mobile banner]', err);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(window);
