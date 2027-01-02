/**
 * Sounder Accounts Worker (self-contained; paste this whole file into the Cloudflare dashboard).
 * Encrypted private account storage, sign-up/login, social sign-in, founder setup,
 * public listings, banner activity checks, and the contact form.
 * Secrets are read only from Cloudflare bindings — none are stored in this file.
 */

const VALID_TIERS = new Set(['subordinate_hog', 'dominant_hog', 'matriarch']);
const PAID_TIERS = new Set(['dominant_hog', 'matriarch']);
// Cloudflare Workers rejects PBKDF2 above 100000 iterations.
const PBKDF2_ITERATIONS = 100000;
const SESSION_TTL_SEC = 60 * 60 * 24 * 14;
const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9 ._-]{1,39}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_ORIGIN = 'https://frolicking-piggy.github.io';
const DEFAULT_SITE = 'https://frolicking-piggy.github.io/Sounder/';
const CONTACT_TO = 'frolickingpiggy@gmail.com';
const FOUNDER_USERNAME = 'Frolicking Piggy';
const FOUNDER_EMAIL = 'frolickingpiggy@gmail.com';

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...(headers || {}) }
  });
}

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  const extra = String(env.ALLOWED_ORIGINS || DEFAULT_ORIGIN)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  if (origin && extra.includes(origin)) return origin;
  if (origin === DEFAULT_ORIGIN) return origin;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return extra[0] || DEFAULT_ORIGIN;
}

function corsHeaders(request, env, extra) {
  return {
    'Access-Control-Allow-Origin': allowedOrigin(request, env),
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sounder-Internal',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
    ...(extra || {})
  };
}

function githubOwnerRepo(env) {
  let owner = String(env.GITHUB_OWNER || '').trim();
  let repo = String(env.GITHUB_REPO || '').trim();
  if (owner.includes('/')) {
    const parts = owner.split('/').filter(Boolean);
    owner = parts[0] || owner;
  }
  if (repo.includes('/')) {
    const parts = repo.split('/').filter(Boolean);
    if (!owner) owner = parts[0] || '';
    repo = parts[parts.length - 1] || repo;
  }
  return { owner: owner || 'Frolicking-Piggy', repo: repo || 'Sounder' };
}

function normalizeUsername(raw) {
  return String(raw || '').trim().replace(/\s+/g, ' ');
}

function usernameKey(username) {
  return normalizeUsername(username).toLowerCase();
}

function bytesToB64(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin);
}

function b64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Bytes(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(sig));
}

function timingSafeEqual(a, b) {
  const aa = String(a || '');
  const bb = String(b || '');
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa.charCodeAt(i) ^ bb.charCodeAt(i);
  return diff === 0;
}

async function aesKey(env) {
  const secret = String(env.ENCRYPTION_KEY || '');
  if (!secret) throw new Error('ENCRYPTION_KEY binding is missing');
  const raw = await sha256Bytes(secret);
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encryptJson(env, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKey(env);
  const encoded = new TextEncoder().encode(JSON.stringify(obj));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return JSON.stringify({ v: 1, iv: bytesToB64(iv), data: bytesToB64(cipher) });
}

async function decryptJson(env, packed) {
  if (!packed) return null;
  const parsed = typeof packed === 'string' ? JSON.parse(packed) : packed;
  const key = await aesKey(env);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(parsed.iv) },
    key,
    b64ToBytes(parsed.data)
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

async function hashPassword(password, saltHex, iterations) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const pairs = saltHex.match(/.{1,2}/g) || [];
  const saltBytes = Uint8Array.from(pairs.map(h => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: iterations || PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

function randomHex(n) {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(n)));
}

async function emailLookupKey(env, email) {
  const digest = await hmacHex(String(env.ENCRYPTION_KEY || ''), 'email:' + String(email || '').trim().toLowerCase());
  return 'email:' + digest;
}

async function readUser(env, username) {
  const packed = await env.SOUNDER_KV.get('user:' + usernameKey(username));
  if (!packed) return null;
  return decryptJson(env, packed);
}

async function writeUser(env, user) {
  if (!user.mobileHeartbeatToken) user.mobileHeartbeatToken = randomHex(24);
  const key = usernameKey(user.username);
  await env.SOUNDER_KV.put('user:' + key, await encryptJson(env, user));
  if (user.email) {
    await env.SOUNDER_KV.put(await emailLookupKey(env, user.email), key);
  }
  const indexRaw = await env.SOUNDER_KV.get('index:usernames');
  const index = indexRaw ? JSON.parse(indexRaw) : [];
  if (!index.includes(key)) {
    index.push(key);
    await env.SOUNDER_KV.put('index:usernames', JSON.stringify(index));
  }
  await publishListing(env, user);
}

function publicCompany(co) {
  return {
    id: co.id,
    slug: co.slug,
    name: co.name,
    url: co.url,
    logo: co.logo || 'boar.svg',
    category: co.category,
    status: co.status || 'active',
    tagline: co.tagline,
    taglines: co.taglines || [],
    perk: co.perk || '',
    ctaLabel: co.ctaLabel || 'Visit',
    badgeText: co.badgeText || '',
    offerings: co.offerings || [],
    adSlot: co.adSlot || { mode: 'open' },
    bannerConfig: co.bannerConfig || {},
    appId: co.appId || '',
    packageName: String(co.packageName || '').trim()
  };
}

function isListingVisible(user) {
  if (!user || user.needsUsername) return false;
  if (user.founder) return true;
  if (PAID_TIERS.has(user.tier)) return true;
  return user.listingStatus === 'active';
}

function resolvedListingStatus(user) {
  if (user.founder || PAID_TIERS.has(user.tier)) return user.listingStatus || 'active';
  return user.listingStatus === 'active' ? 'active' : 'inactive';
}

async function publishListing(env, user) {
  const listingsRaw = await env.SOUNDER_KV.get('public:listings');
  const listings = listingsRaw ? JSON.parse(listingsRaw) : [];
  const key = usernameKey(user.username);
  const next = listings.filter(item => usernameKey(item.handle) !== key);
  if (isListingVisible(user)) {
    next.push({
      handle: user.username,
      name: user.name || user.username,
      tier: user.tier || 'subordinate_hog',
      listingStatus: resolvedListingStatus(user),
      companies: (user.companies || []).map(publicCompany)
    });
  }
  await env.SOUNDER_KV.put('public:listings', JSON.stringify(next));
}

async function signSession(env, payload) {
  const secret = String(env.SESSION_SECRET || env.ENCRYPTION_KEY || '');
  if (!secret) throw new Error('SESSION_SECRET binding is missing');
  const body = bytesToB64(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmacHex(secret, body);
  return body + '.' + sig;
}

async function readSession(env, token) {
  if (!token || !token.includes('.')) return null;
  const secret = String(env.SESSION_SECRET || env.ENCRYPTION_KEY || '');
  const [body, sig] = token.split('.');
  const expected = await hmacHex(secret, body);
  if (!timingSafeEqual(expected, sig)) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(b64ToBytes(body)));
    if (!payload || !payload.u || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function bearer(request) {
  const h = request.headers.get('Authorization') || '';
  return h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : '';
}

async function requireUser(request, env) {
  const session = await readSession(env, bearer(request));
  if (!session) return { error: json({ error: 'Please sign in again.' }, 401) };
  const user = await readUser(env, session.u);
  if (!user) return { error: json({ error: 'Account not found.' }, 401) };
  return { user, session };
}

function publicAccount(user) {
  return {
    username: user.username,
    name: user.name,
    email: user.email,
    tier: user.tier,
    founder: !!user.founder,
    testing: !!user.testing,
    needsUsername: !!user.needsUsername,
    listingStatus: resolvedListingStatus(user),
    websiteBannerOk: !!user.websiteBannerOk,
    mobileBannerOk: !!user.mobileBannerOk,
    mobileHeartbeatToken: user.mobileHeartbeatToken || '',
    companies: user.companies || [],
    payment: user.payment
      ? {
          provider: user.payment.provider || '',
          status: user.payment.status || '',
          currentPeriodEnd: user.payment.currentPeriodEnd || ''
        }
      : null
  };
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'maker';
}

function defaultCompany(input) {
  const name = String(input.name || 'My Business').trim();
  const tagline = String(input.tagline || `${name} is glad to be in the Sounder pack.`).trim();
  return {
    id: 'co_' + slugify(name).replace(/-/g, '_') + '_' + Date.now().toString(36).slice(-4),
    slug: slugify(input.slug || name),
    name,
    url: String(input.url || 'https://example.com').trim(),
    logo: input.logo || 'boar.svg',
    category: input.category || 'Business & Productivity',
    status: 'active',
    tagline,
    taglines: [tagline],
    perk: '',
    ctaLabel: 'Visit',
    badgeText: '',
    offerings: [],
    adSlot: { mode: 'open', sponsorName: '', headline: '', ctaLabel: '', url: '', rate: '', bookingUrl: '' },
    bannerConfig: {
      position: 'top',
      theme: 'auto',
      accentColor: '#C4553A',
      bgColor: '#FBF8F2',
      fontStyle: 'fredoka',
      selectedCategories: [],
      rotateIntervalSec: 7,
      excludeCategories: [],
      excludeCompanies: [],
      hidePaths: [],
      delayMs: 0,
      scrollPx: 0,
      announcement: '',
      sponsorBarUrl: ''
    },
    appId: slugify(name) + '-app'
  };
}

async function ensureFounder(env) {
  const existing = await readUser(env, FOUNDER_USERNAME);
  if (existing) return { created: false, exists: true };
  const password = String(env.FOUNDER_PASSWORD || '');
  if (!password) return { created: false, exists: false, waitingForSecret: true };
  const salt = randomHex(16);
  const passwordHash = await hashPassword(password, salt, PBKDF2_ITERATIONS);
  const user = {
    username: FOUNDER_USERNAME,
    name: FOUNDER_USERNAME,
    email: FOUNDER_EMAIL,
    passwordHash,
    salt,
    iterations: PBKDF2_ITERATIONS,
    oauth: {},
    tier: 'matriarch',
    founder: true,
    testing: false,
    needsUsername: false,
    listingStatus: 'active',
    websiteBannerOk: true,
    mobileBannerOk: true,
    companies: [],
    payment: null,
    createdAt: new Date().toISOString()
  };
  await writeUser(env, user);
  return { created: true, exists: true };
}

async function seedTestingAccounts(env) {
  const demoPassword = String(env.DEMO_PASSWORD || '');
  if (!demoPassword) return;
  const demos = [
    { username: 'demo-founder', name: 'Demo Pack Tester', email: 'demo-founder@sounder.test' }
  ];
  for (const demo of demos) {
    if (await readUser(env, demo.username)) continue;
    const salt = randomHex(16);
    const user = {
      username: demo.username,
      name: demo.name,
      email: demo.email,
      passwordHash: await hashPassword(demoPassword, salt, PBKDF2_ITERATIONS),
      salt,
      iterations: PBKDF2_ITERATIONS,
      oauth: {},
      tier: 'subordinate_hog',
      founder: false,
      testing: true,
      needsUsername: false,
      listingStatus: 'inactive',
      websiteBannerOk: false,
      mobileBannerOk: false,
      companies: [],
      payment: null,
      createdAt: new Date().toISOString()
    };
    await writeUser(env, user);
  }
}

function listedWebsiteHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function listedWebsitesForAccount(user) {
  const listed = [];
  for (const co of user?.companies || []) {
    const url = String(co?.url || '').trim();
    if (!/^https?:\/\//i.test(url)) continue;
    listed.push({ url, slug: String(co?.slug || '').trim() });
  }
  return listed;
}

function htmlPageLooksLikeBanner(html, slug) {
  const text = String(html || '').toLowerCase();
  if (!text) return false;
  const hasBannerScript = text.includes('widget.js') || text.includes('mobile-banner.js');
  if (!hasBannerScript) return false;
  if (!slug) return true;
  const needle = String(slug).toLowerCase();
  return text.includes('data-company="' + needle + '"')
    || text.includes("data-company='" + needle + "'")
    || text.includes('data-company=' + needle)
    || text.includes(needle);
}

async function checkWebsiteBanner(url, slug) {
  if (!/^https?:\/\//i.test(url || '')) return { ok: false, fetched: false };
  const listedHost = listedWebsiteHost(url);
  if (!listedHost) return { ok: false, fetched: false };
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': 'SounderBannerCheck/1.0' }
    });
    const finalHost = listedWebsiteHost(res.url || url);
    if (finalHost && finalHost !== listedHost) {
      return { ok: false, fetched: false, otherSite: true };
    }
    if (!res.ok) return { ok: false, fetched: true };
    const html = await res.text();
    return { ok: htmlPageLooksLikeBanner(html, slug), fetched: true };
  } catch {
    return { ok: false, fetched: false };
  }
}

async function runBannerChecks(env) {
  const indexRaw = await env.SOUNDER_KV.get('index:usernames');
  const index = indexRaw ? JSON.parse(indexRaw) : [];
  const now = Date.now();
  for (const key of index) {
    const user = await readUser(env, key);
    if (!user || user.founder || user.needsUsername) continue;
    if (PAID_TIERS.has(user.tier)) {
      user.listingStatus = 'active';
      await writeUser(env, user);
      continue;
    }
    let websiteOk = false;
    let fetchUncertain = false;
    let checkedListedSite = false;
    for (const site of listedWebsitesForAccount(user)) {
      const result = await checkWebsiteBanner(site.url, site.slug);
      if (result.otherSite) continue;
      checkedListedSite = true;
      if (result.ok) websiteOk = true;
      if (!result.fetched) fetchUncertain = true;
    }
    const mobileSeen = Number(user.mobileBannerSeenAt || 0);
    const mobileOk = mobileSeen > 0 && now - mobileSeen < 1000 * 60 * 60 * 36;
    user.mobileBannerOk = mobileOk;
    if (!checkedListedSite && !mobileOk) {
      await writeUser(env, user);
      continue;
    }
    user.websiteBannerOk = websiteOk;
    if (websiteOk || mobileOk) {
      user.listingStatus = 'active';
      user.bannerMisses = 0;
    } else if (fetchUncertain && !mobileOk) {
      user.bannerMisses = Number(user.bannerMisses || 0) + 1;
      if (user.bannerMisses >= 2) user.listingStatus = 'inactive';
    } else {
      user.listingStatus = 'inactive';
      user.bannerMisses = Number(user.bannerMisses || 0) + 1;
    }
    await writeUser(env, user);
  }
}

function tierAllowsProducts(user) {
  return !!(user && (user.founder || user.tier === 'dominant_hog' || user.tier === 'matriarch'));
}

function tierAllowsSponsors(user) {
  return !!(user && (user.founder || user.tier === 'matriarch'));
}

function companyHasProducts(co) {
  return Array.isArray(co?.offerings) && co.offerings.some(item => item && String(item.title || item.subtitle || '').trim());
}

function companyHasSponsor(co) {
  const ad = co?.adSlot || {};
  const sponsorBar = String(co?.bannerConfig?.sponsorBarUrl || '').trim();
  return ad.mode === 'sponsor'
    || !!String(ad.sponsorName || '').trim()
    || !!String(ad.headline || '').trim()
    || !!String(ad.url || '').trim()
    || !!String(ad.bookingUrl || '').trim()
    || !!String(ad.rate || '').trim()
    || !!sponsorBar;
}

function tierFeatureError(user, companies) {
  for (const co of companies || []) {
    if (!tierAllowsProducts(user) && companyHasProducts(co)) {
      return 'Subordinate Hog accounts cannot add products or sponsors.';
    }
    if (!tierAllowsSponsors(user) && companyHasSponsor(co)) {
      return user?.tier === 'dominant_hog'
        ? 'Dominant Hog accounts cannot add a sponsor.'
        : 'Subordinate Hog accounts cannot add products or sponsors.';
    }
  }
  return '';
}

async function sendContactEmail(env, payload) {
  const apiKey = String(env.CONTACT_MAIL_API_KEY || '');
  if (!apiKey) {
    const packed = await encryptJson(env, { ...payload, storedAt: new Date().toISOString() });
    await env.SOUNDER_KV.put('contact:' + Date.now() + ':' + randomHex(4), packed);
    return { stored: true, delivered: false };
  }
  const from = String(env.CONTACT_FROM_EMAIL || 'Sounder Contact <beth.t@example.org>');
  const to = String(env.CONTACT_TO_EMAIL || CONTACT_TO);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from,
      to: [to],
      reply_to: payload.email,
      subject: '[Sounder] ' + payload.subject,
      text:
        'From: ' + payload.email + '\n' +
        (payload.username ? 'Username: ' + payload.username + '\n' : '') +
        '\n' + payload.message
    })
  });
  if (!res.ok) {
    const packed = await encryptJson(env, { ...payload, storedAt: new Date().toISOString(), mailError: true });
    await env.SOUNDER_KV.put('contact:' + Date.now() + ':' + randomHex(4), packed);
    return { stored: true, delivered: false };
  }
  return { stored: false, delivered: true };
}

function oauthRedirectUri(request, provider) {
  const url = new URL(request.url);
  return url.origin + '/oauth/' + provider + '/callback';
}

function siteUrl(env, path) {
  const base = String(env.PUBLIC_SITE_URL || DEFAULT_SITE).replace(/\/?$/, '/');
  return base + String(path || '').replace(/^\//, '');
}

async function startOAuth(request, env, provider) {
  const state = randomHex(16);
  await env.SOUNDER_KV.put('oauthstate:' + state, provider, { expirationTtl: 600 });
  const redirectUri = oauthRedirectUri(request, provider);
  let target = '';
  if (provider === 'google') {
    const clientId = String(env.GOOGLE_CLIENT_ID || '');
    if (!clientId) return json({ error: 'Google sign-in is not configured yet.' }, 503, corsHeaders(request, env));
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.searchParams.set('client_id', clientId);
    u.searchParams.set('redirect_uri', redirectUri);
    u.searchParams.set('response_type', 'code');
    u.searchParams.set('scope', 'openid email profile');
    u.searchParams.set('state', state);
    target = u.href;
  } else if (provider === 'github') {
    const clientId = String(env.GITHUB_CLIENT_ID || '');
    if (!clientId) return json({ error: 'GitHub sign-in is not configured yet.' }, 503, corsHeaders(request, env));
    const u = new URL('https://github.com/login/oauth/authorize');
    u.searchParams.set('client_id', clientId);
    u.searchParams.set('redirect_uri', redirectUri);
    u.searchParams.set('scope', 'read:user user:email');
    u.searchParams.set('state', state);
    target = u.href;
  } else {
    return json({ error: 'Unknown sign-in provider.' }, 400, corsHeaders(request, env));
  }
  return Response.redirect(target, 302);
}

async function finishOAuth(request, env, provider) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  const stored = await env.SOUNDER_KV.get('oauthstate:' + state);
  if (!code || stored !== provider) {
    return Response.redirect(siteUrl(env, 'login.html?oauth=failed'), 302);
  }
  await env.SOUNDER_KV.delete('oauthstate:' + state);
  const redirectUri = oauthRedirectUri(request, provider);
  let email = '';
  let name = '';
  let providerId = '';

  if (provider === 'google') {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: String(env.GOOGLE_CLIENT_ID || ''),
        client_secret: String(env.GOOGLE_CLIENT_SECRET || ''),
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      })
    });
    const token = await tokenRes.json();
    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: 'Bearer ' + token.access_token }
    });
    const info = await infoRes.json();
    email = String(info.email || '').toLowerCase();
    name = String(info.name || info.email || 'Google user');
    providerId = String(info.sub || '');
  } else if (provider === 'github') {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        client_id: String(env.GITHUB_CLIENT_ID || ''),
        client_secret: String(env.GITHUB_CLIENT_SECRET || ''),
        redirect_uri: redirectUri
      })
    });
    const token = await tokenRes.json();
    const infoRes = await fetch('https://api.github.com/user', {
      headers: { Authorization: 'Bearer ' + token.access_token, 'User-Agent': 'sounder-accounts' }
    });
    const info = await infoRes.json();
    name = String(info.name || info.login || 'GitHub user');
    providerId = String(info.id || '');
    email = String(info.email || '').toLowerCase();
    if (!email) {
      const emailsRes = await fetch('https://api.github.com/user/emails', {
        headers: { Authorization: 'Bearer ' + token.access_token, 'User-Agent': 'sounder-accounts' }
      });
      const emails = await emailsRes.json();
      const primary = Array.isArray(emails) ? emails.find(e => e.primary && e.verified) || emails[0] : null;
      email = String(primary?.email || '').toLowerCase();
    }
  }

  if (!email || !EMAIL_RE.test(email)) {
    return Response.redirect(siteUrl(env, 'login.html?oauth=failed'), 302);
  }

  const existingKey = await env.SOUNDER_KV.get(await emailLookupKey(env, email));
  let user = existingKey ? await readUser(env, existingKey) : null;
  if (!user) {
    user = {
      username: '',
      name,
      email,
      passwordHash: '',
      salt: '',
      iterations: PBKDF2_ITERATIONS,
      oauth: { [provider]: providerId },
      tier: 'subordinate_hog',
      founder: false,
      testing: false,
      needsUsername: true,
      listingStatus: 'inactive',
      websiteBannerOk: false,
      mobileBannerOk: false,
      companies: [],
      payment: null,
      createdAt: new Date().toISOString()
    };
    const tempName = 'pending-' + randomHex(6);
    user.username = tempName;
    await writeUser(env, user);
  } else {
    user.oauth = user.oauth || {};
    user.oauth[provider] = providerId;
    await writeUser(env, user);
  }

  const token = await signSession(env, {
    u: user.username,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC
  });
  const next = user.needsUsername ? 'choose-username.html' : 'dashboard.html';
  return Response.redirect(siteUrl(env, next + '#token=' + encodeURIComponent(token)), 302);
}

async function handleInternalSetTier(request, env) {
  const given = request.headers.get('X-Sounder-Internal') || '';
  if (!env.INTERNAL_SECRET || !timingSafeEqual(given, String(env.INTERNAL_SECRET))) {
    return json({ error: 'Unauthorized' }, 401, corsHeaders(request, env));
  }
  const body = await request.json();
  const username = normalizeUsername(body.username);
  const user = await readUser(env, username);
  if (!user) return json({ error: 'Unknown username' }, 404, corsHeaders(request, env));
  if (user.founder) {
    return json({ ok: true, skipped: 'founder' }, 200, corsHeaders(request, env));
  }
  const nextTier = VALID_TIERS.has(body.tier) ? body.tier : user.tier;
  const paid = PAID_TIERS.has(nextTier);
  if (paid && body.confirmed !== true) {
    return json({ error: 'Paid upgrades require confirmed payment.' }, 409, corsHeaders(request, env));
  }
  user.tier = nextTier;
  user.payment = {
    provider: body.provider || user.payment?.provider || '',
    subscriptionId: body.subscriptionId || user.payment?.subscriptionId || '',
    customerId: body.customerId || user.payment?.customerId || '',
    status: body.status || (paid ? 'active' : 'canceled'),
    currentPeriodEnd: body.currentPeriodEnd || user.payment?.currentPeriodEnd || ''
  };
  if (paid) user.listingStatus = 'active';
  await writeUser(env, user);
  return json({ ok: true, username: user.username, tier: user.tier }, 200, corsHeaders(request, env));
}

async function handleFetch(request, env) {
  try {
    return await handleFetchInner(request, env);
  } catch (err) {
    return json({ error: 'Accounts Worker could not complete that request.' }, 500, corsHeaders(request, env));
  }
}

async function handleFetchInner(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const cors = corsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  if (request.method === 'GET' && (path === '/' || path === '/health')) {
    return json({ ok: true, service: 'sounder-accounts' }, 200, cors);
  }

  if (request.method === 'GET' && path === '/listings') {
    const raw = await env.SOUNDER_KV.get('public:listings');
    return json({ listings: raw ? JSON.parse(raw) : [] }, 200, cors);
  }

  if (request.method === 'GET' && path === '/fx') {
    try {
      const res = await fetch('https://open.er-api.com/v6/latest/USD');
      const data = await res.json();
      const inr = Number(data?.rates?.INR);
      if (!inr) throw new Error('no rate');
      return json({ ok: true, usdToInr: inr, asOf: data.time_last_update_utc || '' }, 200, cors);
    } catch {
      return json({ ok: false, usdToInr: null }, 200, cors);
    }
  }

  if (request.method === 'POST' && path === '/setup/founder') {
    const result = await ensureFounder(env);
    if (result.waitingForSecret) {
      return json({ error: 'Set the FOUNDER_PASSWORD secret, then call this path once.' }, 503, cors);
    }
    return json({ ok: true, created: result.created, username: FOUNDER_USERNAME }, 200, cors);
  }

  if (request.method === 'POST' && path === '/register') {
    const body = await request.json();
    const username = normalizeUsername(body.username);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const name = String(body.name || username).trim();
    if (!USERNAME_RE.test(username)) return json({ error: 'Please choose a username with letters, numbers, spaces, dots, or dashes.' }, 400, cors);
    if (!EMAIL_RE.test(email)) return json({ error: 'Please enter a valid email address.' }, 400, cors);
    if (password.length < 8) return json({ error: 'Please pick a password with at least 8 characters.' }, 400, cors);
    if (await readUser(env, username)) return json({ error: 'That username is already taken.' }, 409, cors);
    if (await env.SOUNDER_KV.get(await emailLookupKey(env, email))) return json({ error: 'An account with this email already exists.' }, 409, cors);
    const salt = randomHex(16);
    const companies = [];
    if (body.firstCompany && body.firstCompany.name && body.firstCompany.url) {
      companies.push(defaultCompany(body.firstCompany));
    }
    const user = {
      username,
      name,
      email,
      passwordHash: await hashPassword(password, salt, PBKDF2_ITERATIONS),
      salt,
      iterations: PBKDF2_ITERATIONS,
      oauth: {},
      tier: 'subordinate_hog',
      founder: false,
      testing: false,
      needsUsername: false,
      listingStatus: 'inactive',
      websiteBannerOk: false,
      mobileBannerOk: false,
      companies,
      payment: null,
      createdAt: new Date().toISOString()
    };
    await writeUser(env, user);
    const token = await signSession(env, { u: user.username, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC });
    return json({ ok: true, token, user: publicAccount(user) }, 200, cors);
  }

  if (request.method === 'POST' && path === '/login') {
    const body = await request.json();
    const ident = String(body.username || body.email || '').trim();
    const password = String(body.password || '');
    let user = null;
    if (ident.includes('@')) {
      const key = await env.SOUNDER_KV.get(await emailLookupKey(env, ident.toLowerCase()));
      user = key ? await readUser(env, key) : null;
    } else {
      user = await readUser(env, ident);
    }
    if (!user || !user.passwordHash) return json({ error: 'We could not find that account, or this account uses social sign-in.' }, 401, cors);
    const computed = await hashPassword(password, user.salt, user.iterations || PBKDF2_ITERATIONS);
    if (!timingSafeEqual(computed, user.passwordHash)) return json({ error: 'That password did not match.' }, 401, cors);
    const token = await signSession(env, { u: user.username, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC });
    return json({ ok: true, token, user: publicAccount(user) }, 200, cors);
  }

  if (request.method === 'GET' && path.startsWith('/oauth/') && path.endsWith('/callback')) {
    const provider = path.split('/')[2];
    return finishOAuth(request, env, provider);
  }

  if (request.method === 'GET' && path.startsWith('/oauth/')) {
    const provider = path.split('/')[2];
    return startOAuth(request, env, provider);
  }

  if (request.method === 'GET' && path === '/me') {
    const auth = await requireUser(request, env);
    if (auth.error) {
      return new Response(auth.error.body, { status: auth.error.status, headers: { ...cors, 'Content-Type': 'application/json' } });
    }
    return json({ ok: true, user: publicAccount(auth.user) }, 200, cors);
  }

  if (request.method === 'POST' && path === '/username') {
    const auth = await requireUser(request, env);
    if (auth.error) {
      return new Response(auth.error.body, { status: auth.error.status, headers: { ...cors, 'Content-Type': 'application/json' } });
    }
    const body = await request.json();
    const username = normalizeUsername(body.username);
    if (!USERNAME_RE.test(username)) return json({ error: 'Please choose a valid username.' }, 400, cors);
    if (await readUser(env, username)) return json({ error: 'That username is already taken.' }, 409, cors);
    const oldKey = usernameKey(auth.user.username);
    auth.user.username = username;
    auth.user.needsUsername = false;
    auth.user.name = auth.user.name || username;
    await writeUser(env, auth.user);
    await env.SOUNDER_KV.delete('user:' + oldKey);
    const token = await signSession(env, { u: username, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC });
    return json({ ok: true, token, user: publicAccount(auth.user) }, 200, cors);
  }

  if (request.method === 'PUT' && path === '/account') {
    const auth = await requireUser(request, env);
    if (auth.error) {
      return new Response(auth.error.body, { status: auth.error.status, headers: { ...cors, 'Content-Type': 'application/json' } });
    }
    const body = await request.json();
    if (Array.isArray(body.companies)) {
      const featureError = tierFeatureError(auth.user, body.companies);
      if (featureError) return json({ error: featureError }, 403, cors);
      auth.user.companies = body.companies;
    }
    if (body.name) auth.user.name = String(body.name).trim();
    await writeUser(env, auth.user);
    return json({ ok: true, user: publicAccount(auth.user) }, 200, cors);
  }

  if (request.method === 'POST' && path === '/account/tier') {
    const auth = await requireUser(request, env);
    if (auth.error) {
      return new Response(auth.error.body, { status: auth.error.status, headers: { ...cors, 'Content-Type': 'application/json' } });
    }
    if (!auth.user.founder) return json({ error: 'Paid tier changes go through checkout in your account.' }, 403, cors);
    const body = await request.json();
    if (!VALID_TIERS.has(body.tier)) return json({ error: 'Unknown tier.' }, 400, cors);
    auth.user.tier = body.tier;
    auth.user.listingStatus = 'active';
    await writeUser(env, auth.user);
    return json({ ok: true, user: publicAccount(auth.user) }, 200, cors);
  }

  if (request.method === 'POST' && path === '/banner/mobile-heartbeat') {
    const body = await request.json();
    const username = normalizeUsername(body.username);
    const user = username ? await readUser(env, username) : null;
    if (!user) return json({ error: 'Please sign in to confirm this mobile banner.' }, 401, cors);
    const session = await readSession(env, bearer(request));
    const sessionOwns = session && usernameKey(session.u) === usernameKey(user.username);
    const tokenOwns = body.heartbeatToken && user.mobileHeartbeatToken && timingSafeEqual(String(body.heartbeatToken), String(user.mobileHeartbeatToken));
    if (!sessionOwns && !tokenOwns) {
      return json({ error: 'Please sign in to confirm this mobile banner.' }, 401, cors);
    }
    user.mobileBannerOk = true;
    user.mobileBannerSeenAt = Date.now();
    if (user.tier === 'subordinate_hog' || PAID_TIERS.has(user.tier) || user.founder) {
      user.listingStatus = 'active';
    }
    await writeUser(env, user);
    return json({ ok: true }, 200, cors);
  }

  if (request.method === 'POST' && path === '/contact') {
    const body = await request.json();
    const email = String(body.email || '').trim();
    const subject = String(body.subject || '').trim();
    const message = String(body.message || '').trim();
    const username = normalizeUsername(body.username || '');
    if (!EMAIL_RE.test(email) || !subject || !message) {
      return json({ error: 'Email, subject, and message are required.' }, 400, cors);
    }
    const result = await sendContactEmail(env, { email, subject, message, username });
    return json({ ok: true, ...result }, 200, cors);
  }

  if (request.method === 'POST' && path === '/internal/set-tier') {
    return handleInternalSetTier(request, env);
  }

  if (request.method === 'GET' && path === '/internal/user') {
    const given = request.headers.get('X-Sounder-Internal') || '';
    if (!env.INTERNAL_SECRET || !timingSafeEqual(given, String(env.INTERNAL_SECRET))) {
      return json({ error: 'Unauthorized' }, 401, cors);
    }
    const username = url.searchParams.get('username') || '';
    const user = await readUser(env, username);
    if (!user) return json({ error: 'Not found' }, 404, cors);
    return json({
      username: user.username,
      email: user.email,
      tier: user.tier,
      founder: !!user.founder,
      payment: user.payment || null
    }, 200, cors);
  }

  return json({ error: 'Not found' }, 404, cors);
}

async function handleScheduled(event, env) {
  await runBannerChecks(env);
  return { ok: true };
}

export default {
  fetch: handleFetch,
  scheduled: handleScheduled
};

export {
  handleFetch,
  handleScheduled,
  encryptJson,
  decryptJson,
  hashPassword,
  ensureFounder
};
