/**
 * SounderApp — Friendly shared interactions for Sounder's public pages,
 * 3-Tier Banner Showcase & Spin Demo, Partner Marquee, Directory, Pricing,
 * and Login / Sign-Up forms.
 */
(function (global) {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function tierLabel(tier) {
    if (tier === 'matriarch') return 'Matriarchs (3×)';
    if (tier === 'dominant_hog') return 'Dominant Hogs (2×)';
    return 'Subordinate Hog (1×)';
  }

  function tierPillClass(tier) {
    if (tier === 'matriarch') return 'pill pill-matriarch';
    if (tier === 'dominant_hog') return 'pill pill-dominant';
    return 'pill pill-subordinate';
  }

  function initNavigation() {
    const menuBtn = document.getElementById('mobile-menu-btn');
    const drawer = document.getElementById('mobile-drawer');
    if (menuBtn && drawer) {
      menuBtn.addEventListener('click', () => {
        const open = drawer.classList.toggle('open');
        menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }

    function logOutEverywhere() {
      global.SounderStore?.signOut?.() || global.SounderStore?.clearSession();
      global.location.replace('./login.html');
    }
    document.getElementById('btn-logout')?.addEventListener('click', logOutEverywhere);
    global.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      const page = String(global.location.pathname || '');
      if (!/dashboard\.html|choose-username\.html/.test(page)) return;
      const sess = global.SounderStore?.getSession();
      if (!sess || !sess.token) global.location.replace('./login.html');
    });

    if (global.SounderStore) {
      const sess = global.SounderStore.getSession();
      const authSlot = document.getElementById('nav-auth-slot');
      const mobileAuthSlot = document.getElementById('mobile-auth-slot');
      if (sess) {
        if (authSlot) {
          authSlot.innerHTML = `<a class="btn btn-sm btn-gold" href="./dashboard.html">Dashboard (${esc(sess.handle)})</a><button type="button" class="btn btn-sm btn-ghost nav-logout" data-sounder-logout>Log Out</button>`;
        }
        if (mobileAuthSlot) {
          mobileAuthSlot.innerHTML = `<a class="btn btn-gold" href="./dashboard.html">Open Dashboard (${esc(sess.handle)})</a><button type="button" class="btn btn-ghost nav-logout" data-sounder-logout>Log Out</button>`;
        }
        const header = document.querySelector('.site-header .nav-bar');
        if (header && !document.getElementById('btn-logout') && !document.getElementById('btn-logout-public')) {
          const logout = document.createElement('button');
          logout.type = 'button';
          logout.id = 'btn-logout-public';
          logout.className = 'btn btn-sm btn-ghost nav-logout';
          logout.setAttribute('data-sounder-logout', '');
          logout.textContent = 'Log Out';
          header.appendChild(logout);
        }
        document.querySelectorAll('[data-sounder-logout]').forEach(btn => {
          btn.addEventListener('click', logOutEverywhere);
        });
      }
    }
  }

  function initSpeechBubble() {
    const bubble = document.getElementById('boar-speech');
    const mascot = document.getElementById('boar-mascot-trigger');
    if (!bubble) return;
    const lines = [
      '“Matriarchs lead the sounder with 3× rotation share & keep 100% of their own sponsor plate.”',
      '“Paste one short line on your site — partner businesses rotate automatically every few seconds.”',
      '“Choose the exact business categories you want featured on your banner.”',
      '“Hover any Dominant or Matriarch bar to browse their products & special deals.”',
      '“Manage all your websites and shops from one calm Sounder account.”'
    ];
    let idx = 0;
    const cycle = () => {
      idx = (idx + 1) % lines.length;
      bubble.textContent = lines[idx];
    };
    const cycleBtn = document.getElementById('boar-note-next');
    const timer = setInterval(cycle, 4600);
    if (mascot) mascot.addEventListener('click', cycle);
    if (cycleBtn) cycleBtn.addEventListener('click', cycle);
    return timer;
  }

  async function initMarquee() {
    const track = document.getElementById('sounder-marquee-track');
    if (!track || !global.SounderStore) return;
    try {
      const companies = await global.SounderStore.getAllActiveCompanies();
      if (!companies.length) return;
      const itemsHtml = companies.map(co => {
        const tag = co.tier === 'matriarch' ? 'Matriarch · 3×' : (co.tier === 'dominant_hog' ? 'Dominant · 2×' : 'Subordinate · 1×');
        return `
          <a class="marquee-chip" href="./directory.html#${esc(co.slug)}">
            <img src="./assets/img/${esc(co.logo || 'boar.svg')}" alt="" width="18" height="18" />
            <span>${esc(co.name)}</span>
            <span class="tier-dot">${tag}</span>
          </a>
        `;
      }).join('');
      track.innerHTML = itemsHtml + itemsHtml;
    } catch (err) {
      console.warn('[SounderApp] Marquee error:', err);
    }
  }

  async function initTierShowcaseAndSimulator() {
    const mountSub = document.getElementById('tier-mount-subordinate');
    const mountDom = document.getElementById('tier-mount-dominant');
    const mountMat = document.getElementById('tier-mount-matriarch');
    if (!mountSub && !mountDom && !mountMat) return;
    if (!global.SounderStore || !global.SounderWidget) return;

    const companies = await global.SounderStore.getAllActiveCompanies();
    const subs = companies.filter(c => c.tier === 'subordinate_hog');
    const doms = companies.filter(c => c.tier === 'dominant_hog');
    const mats = companies.filter(c => c.tier === 'matriarch');

    if (mountSub && subs.length) {
      global.SounderWidget.renderInto(mountSub, subs, {
        forceTier: 'subordinate_hog',
        theme: 'light',
        closable: false,
        autoRotate: true,
        rotateIntervalSec: 8,
        silentStats: true
      });
    }
    if (mountDom && doms.length) {
      global.SounderWidget.renderInto(mountDom, doms, {
        forceTier: 'dominant_hog',
        theme: 'light',
        closable: false,
        autoRotate: true,
        rotateIntervalSec: 7,
        silentStats: true
      });
    }
    let matInstance = null;
    if (mountMat && mats.length) {
      matInstance = global.SounderWidget.renderInto(mountMat, mats, {
        forceTier: 'matriarch',
        theme: 'woodland',
        closable: false,
        autoRotate: true,
        rotateIntervalSec: 9,
        silentStats: true,
        defaultDrawerOpen: false
      });
    }

    const openDrawerBtn = document.getElementById('btn-toggle-matriarch-drawer');
    if (openDrawerBtn && matInstance) {
      let opened = false;
      openDrawerBtn.addEventListener('click', () => {
        opened = !opened;
        matInstance.setDrawer(opened);
        openDrawerBtn.textContent = opened ? 'Hide Matriarch Showcase' : 'Preview Matriarch Showcase';
      });
    }

    const run100Btn = document.getElementById('btn-sim-100');
    const run1000Btn = document.getElementById('btn-sim-1000');
    const simSummary = document.getElementById('sim-summary');
    const simLog = document.getElementById('sim-log');

    function runSimulation(spins) {
      const modeSelect = document.getElementById('sim-mode');
      const mode = modeSelect ? modeSelect.value : 'equal-cohort';
      const cohort = mode === 'full-pack'
        ? companies
        : [subs[0], doms[0], mats[0]].filter(Boolean);

      const weights = global.SounderWidget.TIER_WEIGHTS;
      const expectedWeightSum = cohort.reduce((acc, c) => acc + (weights[c.tier] || 1), 0);
      const expectedByTier = { matriarch: 0, dominant_hog: 0, subordinate_hog: 0 };
      cohort.forEach(c => { expectedByTier[c.tier] += (weights[c.tier] || 1); });

      const counts = { matriarch: 0, dominant_hog: 0, subordinate_hog: 0 };
      const recent = [];
      for (let i = 0; i < spins; i++) {
        const picked = global.SounderWidget.pickWeighted(cohort);
        if (!picked) continue;
        counts[picked.tier] = (counts[picked.tier] || 0) + 1;
        if (i < 48) recent.push(picked);
      }

      ['matriarch', 'dominant_hog', 'subordinate_hog'].forEach(t => {
        const pct = spins > 0 ? ((counts[t] / spins) * 100).toFixed(1) : '0.0';
        const expPct = expectedWeightSum > 0 ? ((expectedByTier[t] / expectedWeightSum) * 100).toFixed(1) : '0.0';
        const bar = document.getElementById(`sim-bar-${t}`);
        const lbl = document.getElementById(`sim-val-${t}`);
        if (bar) bar.style.width = `${pct}%`;
        if (lbl) lbl.textContent = `${counts[t]} / ${spins} (${pct}% shown · ${expPct}% target)`;
      });

      if (simSummary) {
        simSummary.textContent = `Simulated ${spins.toLocaleString()} banner turns (1× / 2× / 3×): Matriarchs appeared ${counts.matriarch} times, Dominant Hogs ${counts.dominant_hog} times, and Subordinate Hog ${counts.subordinate_hog} times.`;
      }

      if (simLog) {
        simLog.innerHTML = recent.map((c, idx) => {
          const style = c.tier === 'matriarch'
            ? 'background:#241C16;color:#F4DFA8;border-color:#C5933B;'
            : (c.tier === 'dominant_hog'
                ? 'background:#1B4332;color:#FBF8F2;border-color:#1B4332;'
                : 'background:#E8EFE7;color:#1B4332;border-color:rgba(27,67,50,0.25);');
          return `<span class="sim-spin-chip" style="${style}">#${idx + 1} ${esc(c.name)}</span>`;
        }).join('');
      }
    }

    if (run100Btn) run100Btn.addEventListener('click', () => runSimulation(100));
    if (run1000Btn) run1000Btn.addEventListener('click', () => runSimulation(1000));
    const modeSelect = document.getElementById('sim-mode');
    if (modeSelect) modeSelect.addEventListener('change', () => runSimulation(100));

    if (run100Btn) runSimulation(100);
  }

  async function initDirectoryPage() {
    const grid = document.getElementById('directory-grid');
    if (!grid || !global.SounderStore) return;

    const searchInput = document.getElementById('dir-search');
    const tierSelect = document.getElementById('dir-tier');
    const catSelect = document.getElementById('dir-category');
    const countLabel = document.getElementById('dir-count');

    const [config, companies] = await Promise.all([
      global.SounderStore.loadConfig(),
      global.SounderStore.getAllActiveCompanies()
    ]);

    if (catSelect && Array.isArray(config.categories)) {
      config.categories.forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        catSelect.appendChild(opt);
      });
    }

    function renderGrid() {
      const q = (searchInput?.value || '').trim().toLowerCase();
      const t = tierSelect?.value || 'all';
      const cat = catSelect?.value || 'all';

      const tierRank = { matriarch: 3, dominant_hog: 2, subordinate_hog: 1 };
      const list = companies
        .filter(co => {
          if (t !== 'all' && co.tier !== t) return false;
          if (cat !== 'all' && co.category !== cat) return false;
          if (q) {
            const hay = `${co.name} ${co.tagline} ${co.category} ${co.ownerName} ${co.perk || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => (tierRank[b.tier] || 0) - (tierRank[a.tier] || 0));

      if (countLabel) {
        countLabel.textContent = `Showing ${list.length} active partner business${list.length === 1 ? '' : 'es'} in the Sounder Pack`;
      }

      if (!list.length) {
        grid.innerHTML = `<div class="comic-card" style="grid-column:1/-1;text-align:center;"><h3>No matching businesses found!</h3><p>Try clearing your filters or <a href="./register.html">add your business</a> to the Sounder.</p></div>`;
        return;
      }

      grid.innerHTML = list.map(co => {
        const cardTint = co.tier === 'matriarch' ? 'comic-card-gold' : (co.tier === 'dominant_hog' ? 'comic-card-coral' : 'comic-card-emerald');
        const offeringsHtml = (co.offerings && co.offerings.length)
          ? `<div class="offerings-mini">
              ${co.offerings.slice(0, 4).map(o => `
                <a class="offering-mini-item" href="${esc(o.url || co.url)}" target="_blank" rel="noopener noreferrer">
                  <span>${esc(o.title)}</span>
                  <span style="color:#C4553A;">${esc(o.price || o.tag || '')}</span>
                </a>
              `).join('')}
              ${co.offerings.length > 4 ? `<span style="font-size:0.78rem;color:var(--ink-soft);padding-left:4px;">+${co.offerings.length - 4} more in catalog</span>` : ''}
            </div>`
          : '';

        const adBadge = co.tier === 'matriarch' && co.adSlot
          ? (co.adSlot.mode === 'sponsor'
              ? `<span class="pill pill-teal">Sponsor: ${esc(co.adSlot.sponsorName)}</span>`
              : `<span class="pill pill-teal">Open Ad Spot · ${esc(co.adSlot.rate || 'Available')}</span>`)
          : '';

        return `
          <article class="comic-card hover-pop company-card ${cardTint}" id="${esc(co.slug)}">
            <div>
              <div class="company-card-top">
                <div class="company-logo-box">
                  <img src="./assets/img/${esc(co.logo || 'boar.svg')}" alt="${esc(co.name)}" width="28" height="28" />
                </div>
                <div>
                  <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:4px;">
                    <span class="${tierPillClass(co.tier)}">${esc(tierLabel(co.tier))}</span>
                    <span class="pill">${esc(co.category)}</span>
                  </div>
                  <h3 style="margin:0;">${esc(co.name)}</h3>
                </div>
              </div>
              <p style="margin:12px 0 8px;color:var(--ink-muted);">${esc(co.tagline)}</p>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
                ${co.perk ? `<span class="pill pill-teal">Deal: ${esc(co.perk)}</span>` : ''}
                ${adBadge}
              </div>
              ${offeringsHtml}
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px;padding-top:10px;border-top:1px solid rgba(31,27,22,0.14);">
              <span style="font-size:0.84rem;font-weight:600;color:var(--ink-soft);">Founder: ${esc(co.ownerName)}</span>
              <a class="btn btn-sm btn-primary" href="${esc(co.url)}" target="_blank" rel="noopener noreferrer">${esc(co.ctaLabel || 'Visit')} →</a>
            </div>
          </article>
        `;
      }).join('');
    }

    searchInput?.addEventListener('input', renderGrid);
    tierSelect?.addEventListener('change', renderGrid);
    catSelect?.addEventListener('change', renderGrid);
    renderGrid();
  }

  /* ================= Hosted Checkout & Verification Modal (Shared across Pricing & Dashboard) ================= */
  function ensureModalRoot() {
    let backdrop = document.getElementById('sounder-checkout-modal-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'sounder-checkout-modal-backdrop';
      backdrop.className = 'sounder-modal-backdrop';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      backdrop.hidden = true;
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !backdrop.hidden) closeModal();
      });
      document.body.appendChild(backdrop);
    }
    return backdrop;
  }

  function closeModal() {
    const backdrop = document.getElementById('sounder-checkout-modal-backdrop');
    if (backdrop) {
      backdrop.hidden = true;
      backdrop.innerHTML = '';
    }
  }

  function openUpgradeModal({ tier, user, liveCheckoutUrl, onPreviewConfirmed }) {
    const backdrop = ensureModalRoot();
    const isMatriarch = tier === 'matriarch';
    const title = isMatriarch ? 'Matriarchs · 3× Share' : 'Dominant Hogs · 2× Share';
    const summary = isMatriarch
      ? 'Largest Espresso & Brass spotlight banner (~64px), crown emblem, 4 product cards, rotating headlines, and your own Sponsor Plate.'
      : 'Medium Deep Forest Pine banner (~48px), Terracotta button, deal pill, and hover showcase for up to 3 products.';
    const handle = user?.handle || 'guest';
    const email = user?.email || '';

    backdrop.innerHTML = `
      <div class="sounder-modal" id="sounder-checkout-modal">
        <div class="sounder-modal-head">
          <div>
            <span class="kicker">${liveCheckoutUrl ? 'VERIFIED HOSTED CHECKOUT' : 'CHECKOUT PREVIEW MODE'}</span>
            <h2 style="font-size:1.55rem;margin:8px 0 4px;">Upgrade to ${esc(title)}</h2>
            <p class="form-help" style="margin:0;">${esc(summary)}</p>
          </div>
          <button type="button" class="btn btn-sm btn-ghost" id="btn-modal-close" aria-label="Close modal">✕</button>
        </div>

        <div class="alert alert-info" style="margin-bottom:14px;">
          <strong>Account attached automatically:</strong> @${esc(handle)}${email ? ` (${esc(email)})` : ''}<br />
          <span style="font-size:0.84rem;color:var(--ink-muted);">${liveCheckoutUrl ? 'You will complete payment on our secure hosted checkout page.' : 'Live checkout links aren’t connected yet for this demo. Walk through the verified confirmation flow below, or connect your store checkout links when ready.'}</span>
        </div>

        <strong style="font-size:0.84rem;letter-spacing:0.08em;text-transform:uppercase;color:var(--pine);">How Payment Verification Works</strong>
        <div class="verify-steps" id="modal-verify-steps">
          <div class="verify-step active" data-step="1">
            <span class="verify-step-badge">1</span>
            <div><strong>Complete hosted checkout</strong><br /><span class="form-help">Your account handle is attached automatically so we know exactly who upgraded.</span></div>
          </div>
          <div class="verify-step" data-step="2">
            <span class="verify-step-badge">2</span>
            <div><strong>Payment receipt confirmed automatically</strong><br /><span class="form-help">Upgrades are confirmed behind the scenes — skipping checkout or editing the page address never unlocks a paid rank.</span></div>
          </div>
          <div class="verify-step" data-step="3">
            <span class="verify-step-badge">3</span>
            <div><strong>Verified pack rank goes live</strong><br /><span class="form-help">Your upgraded banner size and rotation share activate across every partner website automatically.</span></div>
          </div>
        </div>

        <div id="modal-sim-result" class="alert alert-success" hidden></div>

        <div class="sounder-modal-actions">
          ${liveCheckoutUrl
            ? `<a class="btn btn-primary" id="btn-modal-open-live" href="${esc(liveCheckoutUrl)}" target="_blank" rel="noopener noreferrer">Continue to Hosted Checkout →</a>`
            : `<button type="button" class="btn ${isMatriarch ? 'btn-gold' : 'btn-coral'}" id="btn-modal-sim-confirm">Simulate Confirmed Checkout (Demo Preview)</button>`
          }
          <button type="button" class="btn btn-ghost" id="btn-modal-cancel">Cancel</button>
        </div>
      </div>
    `;

    backdrop.hidden = false;
    backdrop.querySelector('#btn-modal-close')?.addEventListener('click', closeModal);
    backdrop.querySelector('#btn-modal-cancel')?.addEventListener('click', closeModal);

    const simBtn = backdrop.querySelector('#btn-modal-sim-confirm');
    if (simBtn) {
      simBtn.addEventListener('click', () => {
        simBtn.disabled = true;
        simBtn.textContent = 'Confirming demo preview...';
        const steps = backdrop.querySelectorAll('.verify-step');
        steps.forEach((stepEl, idx) => {
          setTimeout(() => {
            stepEl.classList.remove('active');
            stepEl.classList.add('done');
            const badge = stepEl.querySelector('.verify-step-badge');
            if (badge) badge.textContent = '✓';
            if (idx === steps.length - 1) {
              const resEl = backdrop.querySelector('#modal-sim-result');
              if (resEl) {
                resEl.innerHTML = `<strong>Demo Preview Confirmed!</strong> You can now preview how <strong>${esc(title)}</strong> looks locally. Your real verified rank across partner websites stays protected until live checkout payment is confirmed.`;
                resEl.hidden = false;
              }
              simBtn.textContent = 'Preview Active ✓';
              if (typeof onPreviewConfirmed === 'function') onPreviewConfirmed(tier);
            }
          }, (idx + 1) * 140);
        });
      });
    }
  }

  function openPortalModal({ user, verifiedTierName }) {
    const backdrop = ensureModalRoot();
    backdrop.innerHTML = `
      <div class="sounder-modal" id="sounder-portal-modal">
        <div class="sounder-modal-head">
          <div>
            <span class="kicker">SUBSCRIPTION MANAGEMENT</span>
            <h2 style="font-size:1.5rem;margin:8px 0 4px;">Manage Your Pack Membership</h2>
          </div>
          <button type="button" class="btn btn-sm btn-ghost" id="btn-modal-close" aria-label="Close modal">✕</button>
        </div>
        <p style="color:var(--ink-muted);margin-top:0;">
          Account <strong>@${esc(user?.handle || 'member')}</strong> currently has verified status: <strong>${esc(verifiedTierName || 'Subordinate Hog (1× Share)')}</strong>.
        </p>
        <div class="alert alert-info">
          <strong>Customer Portal Preview:</strong> Once your store’s customer portal link is connected, clicking <strong>Manage Subscription</strong> opens your hosted billing portal directly so subscribers can download receipts, update cards, or cancel anytime — with automatic rank sync on cancellation.
        </div>
        <div class="sounder-modal-actions">
          <button type="button" class="btn btn-primary" id="btn-modal-cancel">Got It</button>
        </div>
      </div>
    `;
    backdrop.hidden = false;
    backdrop.querySelector('#btn-modal-close')?.addEventListener('click', closeModal);
    backdrop.querySelector('#btn-modal-cancel')?.addEventListener('click', closeModal);
  }

  global.SounderCheckoutModal = {
    openUpgradeModal,
    openPortalModal,
    closeModal
  };

  function safeLocalNextPath(raw) {
    const s = String(raw || '').trim();
    if (!s || /^https?:\/\//i.test(s) || s.startsWith('//') || s.includes('javascript:')) return '';
    return /^[a-z0-9._/-]+(\?[a-z0-9=&_%+-]*)?(#[a-z0-9_-]*)?$/i.test(s) ? s : '';
  }

  function initLoginPage() {
    const form = document.getElementById('login-form');
    if (!form || !global.SounderStore) return;

    const msg = document.getElementById('login-msg');
    const intentBanner = document.getElementById('login-intent-banner');
    const params = new URLSearchParams(global.location.search);
    const nextTarget = safeLocalNextPath(params.get('next'));
    if (intentBanner && nextTarget) {
      const targetTier = nextTarget.includes('upgrade=matriarch')
        ? 'Matriarchs (3× Share)'
        : nextTarget.includes('upgrade=dominant_hog')
          ? 'Dominant Hogs (2× Share)'
          : null;
      if (targetTier) {
        intentBanner.innerHTML = `<strong>Continue to ${esc(targetTier)}:</strong> Sign in below to open membership changes in your account.`;
        intentBanner.hidden = false;
      }
    }
    global.SounderStore.loadConfig().then(() => {
      ['google', 'github'].forEach(provider => {
        const el = document.getElementById('btn-oauth-' + provider);
        if (el) el.href = global.SounderStore.oauthStartUrl(provider);
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (msg) {
        msg.className = 'alert alert-info';
        msg.textContent = 'Checking your account details...';
        msg.hidden = false;
      }
      const email = document.getElementById('login-email')?.value || '';
      const password = document.getElementById('login-password')?.value || '';
      const res = await global.SounderStore.login(email, password);
      if (!res.ok) {
        if (msg) {
          msg.className = 'alert alert-error';
          msg.textContent = res.error;
          msg.hidden = false;
        }
        return;
      }
      if (msg) {
        msg.className = 'alert alert-success';
        msg.textContent = `Welcome back, ${res.user.name}! Opening your Sounder dashboard...`;
      }
      global.location.href = res.user.needsUsername ? './choose-username.html' : (nextTarget ? `./${nextTarget}` : './dashboard.html');
    });
  }

  function optionalSignupCompany(input) {
    const name = String(input?.name || '').trim();
    const url = String(input?.url || '').trim();
    const category = String(input?.category || '').trim();
    const tagline = String(input?.tagline || '').trim();
    if (!name && !url && !tagline) return { company: null };
    if (!name || !/^https?:\/\//i.test(url) || !category || !tagline) {
      return { error: 'Add the business name, website link, category, and short headline, or leave the business blank.' };
    }
    return { company: { name, url, category, tagline, logo: input.logo || 'rocket.svg' } };
  }

  function initRegisterPage() {
    const form = document.getElementById('register-form');
    if (!form || !global.SounderStore) return;
    const msg = document.getElementById('register-msg');

    global.SounderStore.loadConfig().then((config) => {
      ['google', 'github'].forEach(provider => {
        const el = document.getElementById('btn-oauth-' + provider);
        if (el) el.href = global.SounderStore.oauthStartUrl(provider);
      });
      const catEl = document.getElementById('reg-co-cat');
      if (catEl && Array.isArray(config?.categories) && config.categories.length) {
        const current = catEl.value;
        catEl.innerHTML = config.categories.map(cat => `<option value="${String(cat).replace(/"/g, '&quot;')}">${String(cat).replace(/&/g, '&amp;')}</option>`).join('');
        if (config.categories.includes(current)) catEl.value = current;
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (msg) {
        msg.className = 'alert alert-info';
        msg.textContent = 'Setting up your Sounder pack account...';
        msg.hidden = false;
      }
      const firstCompany = optionalSignupCompany({
        name: document.getElementById('reg-co-name')?.value || '',
        url: document.getElementById('reg-co-url')?.value || '',
        category: document.getElementById('reg-co-cat')?.value || '',
        tagline: document.getElementById('reg-co-tagline')?.value || '',
        logo: 'rocket.svg'
      });
      if (firstCompany.error) {
        if (msg) {
          msg.className = 'alert alert-error';
          msg.textContent = firstCompany.error;
          msg.hidden = false;
        }
        return;
      }
      const payload = {
        name: document.getElementById('reg-name')?.value || '',
        email: document.getElementById('reg-email')?.value || '',
        handle: document.getElementById('reg-handle')?.value || '',
        password: document.getElementById('reg-password')?.value || '',
        tier: 'subordinate_hog',
        firstCompany: firstCompany.company
      };

      const res = await global.SounderStore.register(payload);
      if (!res.ok) {
        if (msg) {
          msg.className = 'alert alert-error';
          msg.textContent = res.error;
          msg.hidden = false;
        }
        return;
      }
      if (msg) {
        msg.className = 'alert alert-success';
        msg.textContent = `Welcome to the pack, ${res.user.name}! Opening your dashboard...`;
      }
      global.location.href = './dashboard.html';
    });
  }

  async function initPricingBillingCtas() {
    if (!global.SounderStore) return;
    const config = await global.SounderStore.loadConfig();
    const fx = await global.SounderStore.loadFx();
    const prices = config.prices;
    const domPrice = document.getElementById('price-dominant');
    const matPrice = document.getElementById('price-matriarch');
    const note = document.getElementById('tier-price-note');
    if (domPrice) domPrice.textContent = '$' + Number(prices.dominantUsd).toFixed(2);
    if (matPrice) matPrice.textContent = '$' + Number(prices.matriarchUsd).toFixed(2);
    if (note) {
      note.textContent = global.SounderStore.formatPrice(prices.dominantUsd, fx).includes('unavailable')
        ? 'Dollar prices are shown. The rupee amount is unavailable right now.'
        : `Dominant Hogs ${global.SounderStore.formatPrice(prices.dominantUsd, fx)}. Matriarchs ${global.SounderStore.formatPrice(prices.matriarchUsd, fx)}.`;
    }
    const paddleNote = document.getElementById('paddle-checkout-note');
    const paddleToken = String(config?.paddle?.clientToken || '').trim();
    if (!paddleToken) {
      if (paddleNote) {
        paddleNote.hidden = false;
        paddleNote.textContent = 'Paddle checkout is not configured yet.';
      }
    } else if (global.SounderPaddle) {
      const preview = await global.SounderPaddle.previewPrices();
      if (preview.ok && preview.dominant && domPrice) domPrice.textContent = preview.dominant;
      if (preview.ok && preview.matriarch && matPrice) matPrice.textContent = preview.matriarch;
      if (preview.ok && note && preview.dominant && preview.matriarch) {
        note.textContent = `Dominant Hogs ${preview.dominant} per month. Matriarchs ${preview.matriarch} per month.`;
      }
      await global.SounderPaddle.openPaymentLinkCheckout();
    }
    const sess = global.SounderStore.getSession();
    document.querySelectorAll('[data-tier-cta]').forEach(btn => {
      const tierKey = btn.getAttribute('data-tier-cta');
      if (sess && sess.token) {
        btn.href = `./dashboard.html?tab=billing&upgrade=${tierKey}`;
      } else {
        btn.href = `./login.html?next=${encodeURIComponent('dashboard.html?tab=billing&upgrade=' + tierKey)}`;
      }
    });
  }

  function initContactPage() {
    const form = document.getElementById('contact-form');
    if (!form || !global.SounderStore) return;
    const msg = document.getElementById('contact-msg');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (msg) {
        msg.hidden = false;
        msg.className = 'alert alert-info';
        msg.textContent = 'Sending your message...';
      }
      try {
        await global.SounderStore.workerFetch('accounts', '/contact', {
          method: 'POST',
          body: JSON.stringify({
            email: document.getElementById('contact-email')?.value || '',
            username: document.getElementById('contact-username')?.value || '',
            subject: document.getElementById('contact-subject')?.value || '',
            message: document.getElementById('contact-message')?.value || ''
          })
        });
        if (msg) {
          msg.className = 'alert alert-success';
          msg.textContent = 'Thank you. Your message was sent.';
        }
        form.reset();
      } catch (err) {
        if (msg) {
          msg.className = 'alert alert-error';
          msg.textContent = err.message || 'Could not send the message yet.';
        }
      }
    });
  }

  function initUsernamePage() {
    const form = document.getElementById('username-form');
    if (!form || !global.SounderStore) return;
    global.SounderStore.captureTokenFromHash();
    const sess = global.SounderStore.getSession();
    if (!sess || !sess.token) {
      global.location.replace('./login.html');
      return;
    }
    const msg = document.getElementById('username-msg');
    global.SounderStore.loadConfig().then((config) => {
      const catEl = document.getElementById('choose-co-cat');
      if (catEl && Array.isArray(config?.categories) && config.categories.length) {
        catEl.innerHTML = config.categories.map(cat => `<option value="${String(cat).replace(/"/g, '&quot;')}">${String(cat).replace(/&/g, '&amp;')}</option>`).join('');
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const firstCompany = optionalSignupCompany({
          name: document.getElementById('choose-co-name')?.value || '',
          url: document.getElementById('choose-co-url')?.value || '',
          category: document.getElementById('choose-co-cat')?.value || '',
          tagline: document.getElementById('choose-co-tagline')?.value || '',
          logo: 'rocket.svg'
        });
        if (firstCompany.error) throw new Error(firstCompany.error);
        await global.SounderStore.chooseUsername(document.getElementById('choose-username')?.value || '', firstCompany.company);
        global.location.href = './dashboard.html';
      } catch (err) {
        if (msg) {
          msg.hidden = false;
          msg.className = 'alert alert-error';
          msg.textContent = err.message;
        }
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initNavigation();
    initSpeechBubble();
    initMarquee();
    initTierShowcaseAndSimulator();
    initDirectoryPage();
    initPricingBillingCtas();
    initLoginPage();
    initRegisterPage();
    initContactPage();
    initUsernamePage();
    if (global.SounderPaddle && !document.getElementById('price-dominant')) {
      global.SounderPaddle.openPaymentLinkCheckout();
    }
  });
})(window);
