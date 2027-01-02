/**
 * Expanded sandbox-safe suite for the static Sounder branch and live Workers.
 * Does not create the founder account, does not use production secrets, does not complete a charge,
 * and does not send live analytics events that the deployed Worker would store.
 */
import fs from 'node:fs';
import path from 'node:path';
const PASTE = '/cursor/stores/bc-01a2b40c-88de-7030-9645-8b3af1e779fe/internal/worker-paste';
const { validateEvent } = await import(PASTE + '/sounder-analytics.js');
const analyticsWorker = (await import(PASTE + '/sounder-analytics.js')).default;
const accountsWorker = (await import(PASTE + '/sounder-accounts.js')).default;
const paypalWorker = (await import(PASTE + '/sounder-paypal.js')).default;
const razorpayWorker = (await import(PASTE + '/sounder-razorpay.js')).default;
const paddleWorker = (await import(PASTE + '/sounder-paddle.js')).default;

const ROOT = process.cwd();
const ACCOUNTS = 'https://sounder-accounts.frolickingpiggy.workers.dev';
const ANALYTICS = 'https://sounder-analytics.frolickingpiggy.workers.dev';
const PAYPAL = 'https://sounder-paypal.frolickingpiggy.workers.dev';
const RAZORPAY = 'https://sounder-razorpay.frolickingpiggy.workers.dev';
const PADDLE = 'https://sounder-paddle.frolickingpiggy.workers.dev';
const PAGES = 'https://frolicking-piggy.github.io/Sounder';
const ORIGIN = { Origin: 'https://frolicking-piggy.github.io' };
const PAID_SLUGS = new Set([
  'pinecone-mail', 'acorn-ledger', 'bristle-guides', 'acorn-cron', 'acorn-boost',
  'bramble-forms', 'moss-and-pixel', 'truffle-fonts', 'tusker-ci', 'snout-ping'
]);

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || '' });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function paste(name) {
  return fs.readFileSync(path.join(PASTE, name), 'utf8');
}

async function req(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, text, json, location: res.headers.get('location') || '' };
}

function memoryKv() {
  const store = new Map();
  return {
    store,
    async get(key) { return store.has(key) ? store.get(key) : null; },
    async put(key, value) { store.set(key, String(value)); },
    async delete(key) { store.delete(key); },
    async list({ prefix } = {}) {
      const keys = [...store.keys()].filter(key => !prefix || key.startsWith(prefix)).map(name => ({ name }));
      return { keys };
    }
  };
}

function memoryDb() {
  const rows = [];
  return {
    rows,
    prepare(sql) {
      const stmt = {
        args: [],
        bind(...args) { stmt.args = args; return stmt; },
        async run() {
          if (String(sql).includes('INSERT INTO banner_events')) rows.push(stmt.args.slice());
          return { success: true };
        },
        async all() { return { results: [] }; }
      };
      return stmt;
    }
  };
}

function localAccountsEnv() {
  const stamp = 'suite-local-' + Date.now().toString(36);
  return {
    SOUNDER_KV: memoryKv(),
    ENCRYPTION_KEY: stamp + '-enc',
    SESSION_SECRET: stamp + '-sess',
    INTERNAL_SECRET: stamp + '-internal',
    ALLOWED_ORIGINS: 'https://frolicking-piggy.github.io',
    PUBLIC_SITE_URL: 'https://frolicking-piggy.github.io/Sounder/',
    GITHUB_OWNER: 'Frolicking-Piggy',
    GITHUB_REPO: 'Sounder',
    CONTACT_TO_EMAIL: 'contact@example.test',
    CONTACT_FROM_EMAIL: 'Sounder Contact <contact@example.test>'
  };
}

async function call(worker, env, url, options = {}) {
  const res = await worker.fetch(new Request(url, options), env);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, text, json, location: res.headers.get('location') || '' };
}

function jsonReq(body, headers = {}) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  };
}

async function withMockFetch(handler, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const mocked = await handler(url, init || {});
    if (mocked) return mocked;
    throw new Error('Unexpected network call in local suite: ' + url);
  };
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

function mockJson(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

async function run() {
  const pages = [
    'index.html', 'directory.html', 'pricing.html', 'about.html', 'docs.html', 'demo-host.html',
    'privacy.html', 'terms.html', 'login.html', 'register.html', 'dashboard.html', 'contact.html',
    'choose-username.html'
  ];
  for (const page of pages) {
    const html = read(page);
    record(`branch page exists: ${page}`, html.includes('<html'));
    record(`branch page has contact link: ${page}`, html.includes('contact.html'));
    record(`branch page has no Microsoft sign-in: ${page}`, !/btn-oauth-microsoft|Continue with Microsoft|Sign up with Microsoft/i.test(html));
    record(`branch page uses relative assets: ${page}`, !/(href|src)=["']\/(css|js|data|assets)\//.test(html));
    record(`branch page names Sounder: ${page}`, /Sounder/.test(html));
  }

  const login = read('login.html');
  const register = read('register.html');
  const dashboard = read('dashboard.html');
  const contact = read('contact.html');
  const pricing = read('pricing.html');
  record('login offers Google', login.includes('btn-oauth-google'));
  record('login offers GitHub', login.includes('btn-oauth-github'));
  record('login has password field', /type="password"/.test(login));
  record('register offers Google', register.includes('btn-oauth-google'));
  record('register offers GitHub', register.includes('btn-oauth-github'));
  record('register starts on Subordinate Hog', register.includes('Every new account starts on Subordinate Hog'));
  record('register has email and password fields', register.includes('type="email"') && register.includes('type="password"'));
  record('dashboard has PayPal selector', /value="paypal"/.test(dashboard));
  record('dashboard has Paddle selector', /value="paddle"/.test(dashboard));
  record('dashboard has Razorpay selector', /value="razorpay"/.test(dashboard));
  record('dashboard has Dominant checkout button', dashboard.includes('btn-checkout-dominant'));
  record('dashboard has Matriarch checkout button', dashboard.includes('btn-checkout-matriarch'));
  record('dashboard has downgrade control', dashboard.includes('btn-downgrade-free'));
  record('dashboard has package name field', dashboard.includes('co-package'));
  record('contact requires email', contact.includes('id="contact-email"') && contact.includes('required'));
  record('contact requires subject', contact.includes('id="contact-subject"'));
  record('contact requires message', contact.includes('id="contact-message"'));
  record('pricing shows Dominant Hogs price', pricing.includes('$6.50'));
  record('pricing shows Matriarchs price', pricing.includes('$8.00') || pricing.includes('$8'));
  record('pricing copy requires payment confirmation', !/no payment needed/i.test(pricing));
  record('pricing upgrade links require sign-in', pricing.includes('login.html?next=dashboard.html'));
  record('choose username page has username field', read('choose-username.html').includes('username'));
  record('register website fields are optional', !read('register.html').includes('id="reg-co-name" required') && read('register.html').includes('(Optional)'));
  record('choose username website fields are optional', !read('choose-username.html').includes('id="choose-co-name" required') && read('choose-username.html').includes('(Optional)'));

  const widget = read('js/widget.js');
  const mobile = read('js/mobile-banner.js');
  record('widget waits one minute', widget.includes('ANALYTICS_MIN_COLLECT_MS = 60000'));
  record('widget sends page URL', widget.includes('global.location.href'));
  record('widget skips hidden pages', widget.includes("visibilityState === 'visible'"));
  record('widget requires banner in the document', widget.includes('document.contains(el)'));
  record('widget collects only paid featured or host tiers', widget.includes("PAID_TIERS.has(payload.tier)") && widget.includes("PAID_TIERS.has(payload.hostTier)"));
  record('widget skips listings already stored this session', widget.includes('sounder_analytics_stored_listings_v1'));
  record('widget does not flush before one minute', widget.includes('< ANALYTICS_MIN_COLLECT_MS'));
  record('mobile banner requires data-package', mobile.includes("getAttribute('data-package')"));
  record('mobile banner does not fall back to data-app for analytics source', !mobile.includes("data-package') ||") && mobile.includes('source: packageName'));
  record('mobile banner waits one minute', mobile.includes('< 60000'));
  record('mobile banner skips hidden pages', mobile.includes("visibilityState === 'visible'"));
  record('mobile banner requires banner in the document', mobile.includes("getElementById('sounder-mobile-banner')"));
  record('mobile banner collects only paid tiers', mobile.includes('PAID_TIERS[co.tier] || hostPaid'));
  record('mobile banner records impression', mobile.includes("'impression'"));
  record('mobile banner records click', mobile.includes("'click'"));
  record('mobile banner records drawer_open', mobile.includes("'drawer_open'"));
  record('mobile banner records offering_click', mobile.includes("'offering_click'"));
  record('mobile banner records sponsor_click', mobile.includes("'sponsor_click'"));
  record('dashboard omits package attribute without a real package', read('js/dashboard.js').includes('co.packageName ? ` data-package='));
  record('store defines three tiers', read('js/store.js').includes('subordinate_hog') && read('js/store.js').includes('dominant_hog') && read('js/store.js').includes('matriarch'));
  record('dashboard checkout uses signed-in startCheckout', read('js/dashboard.js').includes('Store.startCheckout'));
  record('dashboard asks for a payment method before checkout', read('dashboard.html').includes('Choose PayPal, Paddle, or Razorpay') && read('js/dashboard.js').includes('Choose PayPal, Paddle, or Razorpay before checkout starts.'));
  record('dashboard does not default checkout to PayPal', !read('js/dashboard.js').includes("billing-provider')?.value || 'paypal'"));
  record('repository no longer stores Worker deployment files', ['accounts-worker', 'paypal-worker', 'razorpay-worker', 'paddle-worker', 'analytics-worker'].every(dir => !fs.existsSync(path.join(ROOT, dir))));
  record('banner requirement checks websites listed on the account', read('dashboard.html').includes('website already listed on this account') && paste('sounder-accounts.js').includes('listedWebsitesForAccount'));
  record('payment workers keep a daily scheduled reconcile', paste('sounder-paypal.js').includes('scheduled:') && paste('sounder-razorpay.js').includes('scheduled:') && paste('sounder-paddle.js').includes('scheduled:'));
  record('accounts schedule still runs the listed website check', paste('sounder-accounts.js').includes('scheduled:') && paste('sounder-accounts.js').includes('runBannerChecks'));
  record('accounts requests and schedule do not seed demo accounts', !paste('sounder-accounts.js').includes('await seedTestingAccounts(env)'));
  record('payment return URLs use the Sounder dashboard path', paste('sounder-paypal.js').includes("envText(env, 'PUBLIC_SITE_URL')") && paste('sounder-paddle.js').includes("envText(env, 'PUBLIC_SITE_URL')") && paste('sounder-razorpay.js').includes("envText(env, 'PUBLIC_SITE_URL')"));
  record('dashboard confirms a returned payment', read('js/dashboard.js').includes('Store.confirmCheckout') && read('js/paddle-checkout.js').includes('dashboard.html?paid=paddle'));
  record('dashboard offers a confirmed downgrade', read('js/dashboard.js').includes('Switch to Dominant Hogs') && read('dashboard.html').includes('payment method it already uses'));
  record('website banner loads only registered listings', !read('js/widget.js').includes('data/users/index.json') && read('js/widget.js').includes('/listings'));
  record('mobile banner loads only registered listings', !read('js/mobile-banner.js').includes('data/users/index.json') && read('js/mobile-banner.js').includes('/listings'));
  record('directory pool does not merge sample user files', !read('js/store.js').includes('loadStaticUsers()') || read('js/store.js').includes('return live.filter'));
  record('config keeps original categories and adds small-business types', (() => {
    const cats = JSON.parse(read('data/config.json')).categories || [];
    return ['Developer Tools', 'Business & Productivity', 'Design & Creative', 'Marketing & Growth', 'Payments & Finance', 'Shops & Retail', 'Food & Drink', 'Games & Apps'].every(cat => cats.includes(cat));
  })());
  record('signup category list includes the new website types', read('register.html').includes('Shops &amp; Retail') && read('register.html').includes('Games &amp; Apps'));
  record('paddle webhook handles a completed transaction', paste('sounder-paddle.js').includes('transaction.completed') && paste('sounder-paddle.js').includes('resolveUsername'));
  record('paddle remembers a webhook only after the tier update', paste('sounder-paddle.js').includes('eventAlreadyHandled') && paste('sounder-paddle.js').includes('await rememberEvent(env, eventId);\n  return json({ ok: true, type, username, tier })'));
  record('analytics paid check uses registered listings only', !paste('sounder-analytics.js').includes('data/users/index.json'));
  record('dashboard hides upgrades for the current or a lower tier', read('js/dashboard.js').includes('Already on Subordinate Hog') && read('js/dashboard.js').includes('Already on Dominant Hogs') && read('js/dashboard.js').includes('Already on Matriarchs') && read('js/dashboard.js').includes('Already on a higher tier'));
  record('dashboard hides products and analytics for Subordinate Hog', read('dashboard.html').includes('id="offerings-section"') && read('dashboard.html').includes('id="tab-analytics"') && read('js/dashboard.js').includes('canOpenAnalytics'));
  record('accounts worker rejects products or sponsors the tier cannot use', paste('sounder-accounts.js').includes('Subordinate Hog accounts cannot add products or sponsors.') && paste('sounder-accounts.js').includes('Dominant Hog accounts cannot add a sponsor.'));
  record('config worker URLs match live hosts', (() => {
    const cfg = JSON.parse(read('data/config.json'));
    return cfg.workers.accounts.includes('sounder-accounts')
      && cfg.workers.paypal.includes('sounder-paypal')
      && cfg.workers.razorpay.includes('sounder-razorpay')
      && cfg.workers.paddle.includes('sounder-paddle')
      && cfg.workers.analytics.includes('sounder-analytics');
  })());

  for (const file of JSON.parse(read('data/users/index.json')).users) {
    const user = JSON.parse(read('data/users/' + file));
    record(`public user file has no email: ${file}`, !user.email);
    record(`public user file has no password hash: ${file}`, !user.passwordHash && !user.password);
    record(`public user file has a known tier: ${file}`, ['subordinate_hog', 'dominant_hog', 'matriarch'].includes(user.tier));
  }

  const accountsSrc = paste('sounder-accounts.js');
  record('accounts paste file has no Microsoft', !/microsoft/i.test(accountsSrc));
  record('accounts founder setup is POST only', accountsSrc.includes("request.method === 'POST' && path === '/setup/founder'"));
  record('accounts new listings start inactive', accountsSrc.includes("listingStatus: 'inactive'"));
  record('accounts new listings start subordinate', accountsSrc.includes("tier: 'subordinate_hog'"));
  record('accounts paid upgrade requires confirmation', accountsSrc.includes('Paid upgrades require confirmed payment.'));
  record('accounts password hashing stays within the Workers PBKDF2 limit', accountsSrc.includes('PBKDF2_ITERATIONS = 100000') && !accountsSrc.includes('PBKDF2_ITERATIONS = 120000'));
  record('paypal api base comes from PAYPAL_API_BASE', paste('sounder-paypal.js').includes("envText(env, 'PAYPAL_API_BASE')") && !paste('sounder-paypal.js').includes('https://api-m.sandbox.paypal.com'));
  record('paddle api base comes from PADDLE_API_BASE', paste('sounder-paddle.js').includes("envText(env, 'PADDLE_API_BASE')") && !paste('sounder-paddle.js').includes('https://sandbox-api.paddle.com'));
  record('razorpay talks to Razorpay API only', paste('sounder-razorpay.js').includes('https://api.razorpay.com/v1'));
  for (const file of ['sounder-paypal.js', 'sounder-razorpay.js', 'sounder-paddle.js']) {
    const src = paste(file);
    record(`${file} accepts webhook root`, src.includes("path === '/' || path === '/webhook'"));
    record(`${file} checkout requires signed-in user`, src.includes('Please sign in before changing membership.'));
    record(`${file} reads secrets from bindings`, !/sk_live|client_secret\s*[:=]\s*['\"][^'\"]+['\"]/.test(src));
  }

  const analyticsCases = [
    ['rejects unknown event', { event: 'hover', company: 'pinecone-mail', source: 'https://shop.example/' }, false],
    ['rejects missing company', { event: 'click', company: '', source: 'https://shop.example/' }, false],
    ['rejects bare hostname source', { event: 'click', company: 'pinecone-mail', source: 'example.com' }, false],
    ['accepts https URL', { event: 'click', company: 'pinecone-mail', source: 'https://shop.example/path' }, true],
    ['accepts http URL with query', { event: 'impression', company: 'pinecone-mail', source: 'http://Shop.Example/Path?utm_source=Sounder&x=1' }, true],
    ['keeps URL case and query', { event: 'click', company: 'pinecone-mail', source: 'https://Shop.Example/A?Ref=Zz' }, true],
    ['rejects javascript URL', { event: 'click', company: 'pinecone-mail', source: 'javascript:alert(1)' }, false],
    ['rejects ftp URL', { event: 'click', company: 'pinecone-mail', source: 'ftp://shop.example/file' }, false],
    ['rejects data URL', { event: 'click', company: 'pinecone-mail', source: 'data:text/html,hi' }, false],
    ['accepts app package', { event: 'impression', company: 'pinecone-mail', source: 'com.sounder.shop', sourceType: 'app' }, true],
    ['accepts longer app package', { event: 'click', company: 'pinecone-mail', source: 'com.sounder.shop.notes', sourceType: 'app' }, true],
    ['rejects app source without dot', { event: 'impression', company: 'pinecone-mail', source: 'soundershop', sourceType: 'app' }, false],
    ['rejects app source that is a URL', { event: 'impression', company: 'pinecone-mail', source: 'https://shop.example/', sourceType: 'app' }, false],
    ['rejects empty source', { event: 'click', company: 'pinecone-mail', source: '' }, false],
    ['rejects whitespace source', { event: 'click', company: 'pinecone-mail', source: '   ' }, false],
    ['rejects source longer than 2048', { event: 'click', company: 'pinecone-mail', source: 'https://shop.example/' + 'a'.repeat(2048) }, false],
    ['accepts source at 2048 or under', { event: 'click', company: 'pinecone-mail', source: 'https://shop.example/' + 'a'.repeat(20) }, true],
    ['rejects company with spaces', { event: 'click', company: 'pine cone', source: 'https://shop.example/' }, false],
    ['rejects company starting with dash', { event: 'click', company: '-pinecone', source: 'https://shop.example/' }, false],
    ['accepts drawer_open', { event: 'drawer_open', company: 'pinecone-mail', source: 'https://shop.example/' }, true],
    ['accepts offering_click', { event: 'offering_click', company: 'pinecone-mail', source: 'https://shop.example/' }, true],
    ['accepts sponsor_click', { event: 'sponsor_click', company: 'pinecone-mail', source: 'https://shop.example/' }, true],
    ['accepts impression', { event: 'impression', company: 'pinecone-mail', source: 'https://shop.example/' }, true],
    ['rejects null payload', null, false],
    ['uses type alias', { type: 'click', company: 'pinecone-mail', source: 'https://shop.example/' }, true]
  ];
  for (const [name, payload, shouldPass] of analyticsCases) {
    const parsed = validateEvent(payload);
    const expectedSource = payload && payload.source ? String(payload.source).trim() : '';
    const ok = shouldPass ? !!parsed && parsed.source === expectedSource : parsed === null;
    record('analytics validate: ' + name, ok);
  }

  const analyticsEnv = {
    SOUNDER_DB: memoryDb(),
    ACCOUNTS_WORKER_URL: 'https://accounts.local',
    PUBLIC_SITE_URL: 'https://pages.local/Sounder/',
    ALLOWED_ORIGINS: 'https://frolicking-piggy.github.io',
    GITHUB_OWNER: 'Frolicking-Piggy',
    GITHUB_REPO: 'Sounder'
  };
  await withMockFetch(async (url) => {
    if (url === 'https://accounts.local/listings') {
      return mockJson({
        listings: [
          { handle: 'unpaid-shop', tier: 'subordinate_hog', listingStatus: 'active', companies: [{ slug: 'fern-notes' }] },
          { handle: 'paid-shop', tier: 'dominant_hog', listingStatus: 'active', companies: [{ slug: 'acorn-cron' }] },
          { handle: 'matriarch-shop', tier: 'matriarch', founder: true, companies: [{ slug: 'pinecone-mail' }] }
        ]
      });
    }
    if (url.includes('/data/users/')) return mockJson({ users: [] }, 404);
    if (url === 'https://accounts.local/me') {
      return mockJson({ user: { username: 'paid blank', tier: 'dominant_hog', founder: false, companies: [] } });
    }
    return null;
  }, async () => {
    const health = await call(analyticsWorker, analyticsEnv, 'https://local/health');
    record('local analytics health', health.status === 200 && health.json?.ok === true);
    const empty = await call(analyticsWorker, analyticsEnv, 'https://local/batch', jsonReq({ events: [] }));
    record('local analytics empty batch ignored', empty.status === 200 && empty.json?.accepted === 0);
    const badJson = await call(analyticsWorker, analyticsEnv, 'https://local/batch', jsonReq('not-json'));
    record('local analytics rejects malformed JSON', badJson.status === 400);
    const unpaid = await call(analyticsWorker, analyticsEnv, 'https://local/batch', jsonReq({
      events: [{ event: 'impression', company: 'fern-notes', source: 'https://example.com/unpaid', sourceType: 'website' }]
    }));
    record('local analytics ignores unpaid listing', unpaid.status === 200 && unpaid.json?.accepted === 0 && analyticsEnv.SOUNDER_DB.rows.length === 0);
    const unknown = await call(analyticsWorker, analyticsEnv, 'https://local/batch', jsonReq({
      events: [{ event: 'click', company: 'no-such-listing', source: 'https://example.com/unknown', sourceType: 'website' }]
    }));
    record('local analytics ignores unknown listing', unknown.status === 200 && unknown.json?.accepted === 0);
    const bare = await call(analyticsWorker, analyticsEnv, 'https://local/batch', jsonReq({
      events: [{ event: 'impression', company: 'pinecone-mail', source: 'example.com', sourceType: 'website' }]
    }));
    record('local analytics ignores bare hostname even for paid listing', bare.status === 200 && bare.json?.accepted === 0);
    const paid = await call(analyticsWorker, analyticsEnv, 'https://local/batch', jsonReq({
      events: [{ event: 'impression', company: 'pinecone-mail', source: 'https://Shop.Example/Paid?Ref=Zz', sourceType: 'website' }]
    }));
    record('local analytics stores paid listing URL in memory only', paid.status === 200 && paid.json?.accepted === 1 && analyticsEnv.SOUNDER_DB.rows.length === 1);
    record('local analytics keeps paid URL case and query', analyticsEnv.SOUNDER_DB.rows[0]?.[2] === 'https://Shop.Example/Paid?Ref=Zz');
    const dominant = await call(analyticsWorker, analyticsEnv, 'https://local/batch', jsonReq({
      events: [{ event: 'click', company: 'acorn-cron', source: 'https://example.com/dominant', sourceType: 'website' }]
    }));
    record('local analytics stores Dominant Hog listing', dominant.json?.accepted === 1);
    const hostPaid = await call(analyticsWorker, analyticsEnv, 'https://local/batch', jsonReq({
      events: [{ event: 'impression', company: 'fern-notes', hostCompany: 'pinecone-mail', source: 'https://example.com/host', sourceType: 'website' }]
    }));
    record('local analytics stores unpaid feature when host is paid', hostPaid.json?.accepted === 1);
    const appPaid = await call(analyticsWorker, analyticsEnv, 'https://local/batch', jsonReq({
      events: [{ event: 'drawer_open', company: 'pinecone-mail', source: 'com.sounder.shop', sourceType: 'app' }]
    }));
    record('local analytics stores paid app package', appPaid.json?.accepted === 1);
    const mixed = await call(analyticsWorker, analyticsEnv, 'https://local/batch', jsonReq({
      events: [
        { event: 'impression', company: 'fern-notes', source: 'https://example.com/mix', sourceType: 'website' },
        { event: 'hover', company: 'pinecone-mail', source: 'https://example.com/mix', sourceType: 'website' },
        { event: 'sponsor_click', company: 'pinecone-mail', source: 'https://example.com/mix', sourceType: 'website' }
      ]
    }));
    record('local analytics accepts only the valid paid event in a mixed batch', mixed.json?.accepted === 1);
    const stats = await call(analyticsWorker, analyticsEnv, 'https://local/stats');
    record('local analytics stats require sign-in', stats.status === 401);
    const blankStats = await call(analyticsWorker, analyticsEnv, 'https://local/stats', { headers: { Authorization: 'Bearer paid-blank' } });
    record('local analytics returns an empty report when a paid account has no website', blankStats.status === 200 && Array.isArray(blankStats.json?.daily) && Object.keys(blankStats.json?.byCompany || {}).length === 0, 'HTTP ' + blankStats.status);
    const missing = await call(analyticsWorker, analyticsEnv, 'https://local/nope');
    record('local analytics unknown path is 404', missing.status === 404);
  });

  const accountsEnv = localAccountsEnv();
  const healthAccounts = await call(accountsWorker, accountsEnv, 'https://local/health');
  record('local accounts health', healthAccounts.status === 200 && healthAccounts.json?.service === 'sounder-accounts');
  const listingsEmpty = await call(accountsWorker, accountsEnv, 'https://local/listings');
  record('local listings start empty', listingsEmpty.status === 200 && Array.isArray(listingsEmpty.json?.listings) && listingsEmpty.json.listings.length === 0);

  const blankEnv = localAccountsEnv();
  const blankSignup = await call(accountsWorker, blankEnv, 'https://local/register', jsonReq({
    name: 'Blank Signup',
    username: 'blank signup',
    email: 'blank.signup@sounder.test',
    password: 'BlankPass1'
  }));
  record('local sign-up accepts account details without a website', blankSignup.status === 200 && Array.isArray(blankSignup.json?.user?.companies) && blankSignup.json.user.companies.length === 0, 'HTTP ' + blankSignup.status);
  const blankAuth = { Authorization: 'Bearer ' + (blankSignup.json?.token || '') };
  const blankLogin = await call(accountsWorker, blankEnv, 'https://local/login', jsonReq({ username: 'blank signup', password: 'BlankPass1' }));
  record('local account without a website can sign in', blankLogin.status === 200 && !!blankLogin.json?.token, 'HTTP ' + blankLogin.status);
  const blankMe = await call(accountsWorker, blankEnv, 'https://local/me', { headers: blankAuth });
  record('local account without a website stays readable', blankMe.status === 200 && (blankMe.json?.user?.companies || []).length === 0);
  const partialSignup = await call(accountsWorker, blankEnv, 'https://local/register', jsonReq({
    name: 'Partial Signup',
    username: 'partial signup',
    email: 'partial.signup@sounder.test',
    password: 'PartialPass1',
    firstCompany: { name: 'Only Name' }
  }));
  record('local sign-up rejects a partial first business', partialSignup.status === 400, 'HTTP ' + partialSignup.status);
  const blankListings = await call(accountsWorker, blankEnv, 'https://local/listings');
  record('inactive account without a website stays off public listings', !(blankListings.json?.listings || []).some(item => item.handle === 'blank signup'));
  await accountsWorker.scheduled({}, blankEnv);
  const blankAfterCheck = await call(accountsWorker, blankEnv, 'https://local/me', { headers: blankAuth });
  record('daily banner check leaves an account without a website signed in', blankAfterCheck.status === 200 && blankAfterCheck.json?.user?.listingStatus === 'inactive');
  const laterCompany = await call(accountsWorker, blankEnv, 'https://local/account', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...blankAuth },
    body: JSON.stringify({
      name: 'Blank Signup',
      companies: [{ name: 'Later Shop', url: 'https://example.com/later', slug: 'later-shop', category: 'Business & Productivity', tagline: 'Added after signup.' }]
    })
  });
  record('account without a website can add a business later', laterCompany.status === 200 && laterCompany.json?.user?.companies?.[0]?.name === 'Later Shop', 'HTTP ' + laterCompany.status);

  const oauthEnv = localAccountsEnv();
  const { encryptJson } = await import(PASTE + '/sounder-accounts.js');
  const pendingUser = {
    username: 'pending oauth',
    name: 'Pending OAuth',
    email: 'pending.oauth@sounder.test',
    passwordHash: '',
    salt: '',
    iterations: 100000,
    oauth: { google: 'pending-google' },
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
  await oauthEnv.SOUNDER_KV.put('user:pending oauth', await encryptJson(oauthEnv, pendingUser));
  await oauthEnv.SOUNDER_KV.put('index:usernames', JSON.stringify(['pending oauth']));
  const pendingBody = Buffer.from(JSON.stringify({ u: 'pending oauth', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64');
  const pendingKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(oauthEnv.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const pendingSig = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', pendingKey, new TextEncoder().encode(pendingBody)))).map(b => b.toString(16).padStart(2, '0')).join('');
  const pendingAuth = { Authorization: 'Bearer ' + pendingBody + '.' + pendingSig };
  const oauthPartial = await call(accountsWorker, oauthEnv, 'https://local/username', jsonReq({
    username: 'oauth partial',
    firstCompany: { name: 'Only Name', url: 'https://example.com/partial' }
  }, pendingAuth));
  record('OAuth username rejects a partial first business', oauthPartial.status === 400, 'HTTP ' + oauthPartial.status);
  const oauthBlank = await call(accountsWorker, oauthEnv, 'https://local/username', jsonReq({ username: 'oauth blank' }, pendingAuth));
  record('OAuth username accepts a username without a website', oauthBlank.status === 200 && oauthBlank.json?.user?.needsUsername === false && (oauthBlank.json?.user?.companies || []).length === 0, 'HTTP ' + oauthBlank.status);
  const oauthLogin = await call(accountsWorker, oauthEnv, 'https://local/me', { headers: { Authorization: 'Bearer ' + (oauthBlank.json?.token || '') } });
  record('OAuth account without a website can open the signed-in session', oauthLogin.status === 200 && oauthLogin.json?.user?.username === 'oauth blank');

  const invalidRegisters = [
    ['short username', { username: 'x', email: 'ok@sounder.test', password: 'longenough' }],
    ['username with symbols', { username: 'bad!name', email: 'ok@sounder.test', password: 'longenough' }],
    ['missing email', { username: 'validuser', email: '', password: 'longenough' }],
    ['email without domain', { username: 'validuser', email: 'nope', password: 'longenough' }],
    ['email without dot', { username: 'validuser', email: 'a@b', password: 'longenough' }],
    ['short password', { username: 'validuser', email: 'ok@sounder.test', password: 'short' }],
    ['empty password', { username: 'validuser', email: 'ok@sounder.test', password: '' }],
    ['username starting with space only', { username: ' ', email: 'ok@sounder.test', password: 'longenough' }]
  ];
  for (const [name, body] of invalidRegisters) {
    const out = await call(accountsWorker, accountsEnv, 'https://local/register', jsonReq(body));
    record('local sign-up rejects ' + name, out.status === 400, 'HTTP ' + out.status);
  }

  const created = await call(accountsWorker, accountsEnv, 'https://local/register', jsonReq({
    name: 'Suite Tester',
    username: 'suite tester',
    email: 'Suite.Tester@Sounder.test',
    password: 'SuitePass1',
    firstCompany: { name: 'Suite Shop', url: 'https://example.com/suite', category: 'Business & Productivity', tagline: 'Local suite shop.' }
  }));
  record('local sign-up creates Subordinate Hog', created.status === 200 && created.json?.user?.tier === 'subordinate_hog', 'HTTP ' + created.status);
  record('local new account starts inactive', created.json?.user?.listingStatus === 'inactive');
  record('local sign-up returns a session token', !!created.json?.token);
  record('local sign-up does not mark founder', created.json?.user?.founder === false);
  const token = created.json?.token || '';
  const auth = { Authorization: 'Bearer ' + token };

  const dupUser = await call(accountsWorker, accountsEnv, 'https://local/register', jsonReq({
    username: 'suite tester', email: 'other@sounder.test', password: 'SuitePass1'
  }));
  record('local sign-up rejects duplicate username', dupUser.status === 409);
  const dupEmail = await call(accountsWorker, accountsEnv, 'https://local/register', jsonReq({
    username: 'another user', email: 'suite.tester@sounder.test', password: 'SuitePass1'
  }));
  record('local sign-up rejects duplicate email', dupEmail.status === 409);

  const badLogin = await call(accountsWorker, accountsEnv, 'https://local/login', jsonReq({ username: 'suite tester', password: 'wrong-password' }));
  record('local login rejects wrong password', badLogin.status === 401);
  const missingLogin = await call(accountsWorker, accountsEnv, 'https://local/login', jsonReq({ username: 'no-such-suite', password: 'SuitePass1' }));
  record('local login rejects unknown account', missingLogin.status === 401);
  const goodLogin = await call(accountsWorker, accountsEnv, 'https://local/login', jsonReq({ email: 'suite.tester@sounder.test', password: 'SuitePass1' }));
  record('local login accepts email and password', goodLogin.status === 200 && !!goodLogin.json?.token);
  const meAnon = await call(accountsWorker, accountsEnv, 'https://local/me');
  record('local /me requires session', meAnon.status === 401);
  const meBad = await call(accountsWorker, accountsEnv, 'https://local/me', { headers: { Authorization: 'Bearer tampered.token' } });
  record('local /me rejects tampered session', meBad.status === 401);
  const me = await call(accountsWorker, accountsEnv, 'https://local/me', { headers: auth });
  record('local /me returns signed-in unpaid account', me.status === 200 && me.json?.user?.tier === 'subordinate_hog');
  record('local /me does not expose password hash', !JSON.stringify(me.json || {}).includes('passwordHash'));

  for (const tier of ['dominant_hog', 'matriarch', 'subordinate_hog']) {
    const switched = await call(accountsWorker, accountsEnv, 'https://local/account/tier', jsonReq({ tier }, auth));
    record(`local unpaid account cannot self-switch to ${tier}`, switched.status === 403, 'HTTP ' + switched.status);
  }
  const unknownTier = await call(accountsWorker, accountsEnv, 'https://local/account/tier', jsonReq({ tier: 'gold' }, auth));
  record('local unpaid account cannot self-switch unknown tier', unknownTier.status === 403);

  const saved = await call(accountsWorker, accountsEnv, 'https://local/account', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...auth },
    body: JSON.stringify({
      name: 'Suite Tester',
      companies: [
        { name: 'Suite Shop', url: 'https://example.com/suite', slug: 'suite-shop' },
        { name: 'Second Shop', url: 'https://example.com/second', slug: 'second-shop', packageName: 'com.sounder.second' }
      ]
    })
  });
  record('local account can save a second business', saved.status === 200 && saved.json?.user?.companies?.length === 2);
  const subordinateProduct = await call(accountsWorker, accountsEnv, 'https://local/account', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...auth },
    body: JSON.stringify({
      companies: [{ name: 'Suite Shop', url: 'https://example.com/suite', slug: 'suite-shop', offerings: [{ title: 'Hidden Product' }] }]
    })
  });
  record('local Subordinate Hog cannot save a product', subordinateProduct.status === 403, 'HTTP ' + subordinateProduct.status);
  const subordinateSponsor = await call(accountsWorker, accountsEnv, 'https://local/account', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...auth },
    body: JSON.stringify({
      companies: [{ name: 'Suite Shop', url: 'https://example.com/suite', slug: 'suite-shop', adSlot: { mode: 'sponsor', sponsorName: 'Hidden Sponsor' } }]
    })
  });
  record('local Subordinate Hog cannot save a sponsor', subordinateSponsor.status === 403, 'HTTP ' + subordinateSponsor.status);
  const listingsInactive = await call(accountsWorker, accountsEnv, 'https://local/listings');
  record('local inactive unpaid listing stays unpublished', (listingsInactive.json?.listings || []).length === 0);

  const heartAnon = await call(accountsWorker, accountsEnv, 'https://local/banner/mobile-heartbeat', jsonReq({ username: 'suite tester' }));
  record('local heartbeat rejects unsigned caller', heartAnon.status === 401);
  const heartWrong = await call(accountsWorker, accountsEnv, 'https://local/banner/mobile-heartbeat', jsonReq({ username: 'suite tester', heartbeatToken: 'nope' }));
  record('local heartbeat rejects wrong token', heartWrong.status === 401);
  const heart = await call(accountsWorker, accountsEnv, 'https://local/banner/mobile-heartbeat', jsonReq({ username: 'suite tester' }, auth));
  record('local signed-in heartbeat accepted', heart.status === 200 && heart.json?.ok === true);
  const meActive = await call(accountsWorker, accountsEnv, 'https://local/me', { headers: auth });
  record('local heartbeat marks unpaid account active', meActive.json?.user?.listingStatus === 'active' && meActive.json?.user?.tier === 'subordinate_hog');
  const listingsActive = await call(accountsWorker, accountsEnv, 'https://local/listings');
  record('local active unpaid listing is published', (listingsActive.json?.listings || []).some(item => item.tier === 'subordinate_hog'));

  const contactCases = [
    ['missing email', { subject: 'Hi', message: 'Hello' }],
    ['bad email', { email: 'nope', subject: 'Hi', message: 'Hello' }],
    ['missing subject', { email: 'suite@sounder.test', message: 'Hello' }],
    ['missing message', { email: 'suite@sounder.test', subject: 'Hi' }],
    ['blank subject', { email: 'suite@sounder.test', subject: '  ', message: 'Hello' }]
  ];
  for (const [name, body] of contactCases) {
    const out = await call(accountsWorker, accountsEnv, 'https://local/contact', jsonReq(body));
    record('local contact rejects ' + name, out.status === 400);
  }
  const contactOk = await call(accountsWorker, accountsEnv, 'https://local/contact', jsonReq({
    email: 'suite@sounder.test', subject: 'Local suite', message: 'Stored only in the test memory.', username: 'suite tester'
  }));
  record('local contact stores when mail is not configured', contactOk.status === 200 && contactOk.json?.stored === true && contactOk.json?.delivered === false);

  const founderGet = await call(accountsWorker, accountsEnv, 'https://local/setup/founder');
  record('local founder setup GET does not create an account', founderGet.status === 404);
  const founderPost = await call(accountsWorker, accountsEnv, 'https://local/setup/founder', { method: 'POST' });
  record('local founder setup without secret stays unset', founderPost.status === 503);
  const microsoft = await call(accountsWorker, accountsEnv, 'https://local/oauth/microsoft');
  record('local Microsoft sign-in is rejected', microsoft.status === 400);
  const google = await call(accountsWorker, accountsEnv, 'https://local/oauth/google');
  record('local Google sign-in without client id returns 503', google.status === 503);
  const github = await call(accountsWorker, accountsEnv, 'https://local/oauth/github');
  record('local GitHub sign-in without client id returns 503', github.status === 503);
  const internalAnon = await call(accountsWorker, accountsEnv, 'https://local/internal/set-tier', jsonReq({ username: 'suite tester', tier: 'matriarch', confirmed: true }));
  record('local internal tier update rejects missing secret', internalAnon.status === 401);
  const unpaidUpgrade = await call(accountsWorker, accountsEnv, 'https://local/internal/set-tier', jsonReq(
    { username: 'suite tester', tier: 'dominant_hog', confirmed: false },
    { 'X-Sounder-Internal': accountsEnv.INTERNAL_SECRET }
  ));
  record('local paid tier requires confirmed payment', unpaidUpgrade.status === 409);
  const confirmedUpgrade = await call(accountsWorker, accountsEnv, 'https://local/internal/set-tier', jsonReq(
    { username: 'suite tester', tier: 'dominant_hog', confirmed: true, provider: 'paypal', status: 'active' },
    { 'X-Sounder-Internal': accountsEnv.INTERNAL_SECRET }
  ));
  record('local confirmed payment can set Dominant Hog', confirmedUpgrade.status === 200 && confirmedUpgrade.json?.tier === 'dominant_hog');
  const dominantProducts = await call(accountsWorker, accountsEnv, 'https://local/account', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...auth },
    body: JSON.stringify({
      companies: [{ name: 'Suite Shop', url: 'https://example.com/suite', slug: 'suite-shop', offerings: [{ title: 'Care Plan' }] }]
    })
  });
  record('local Dominant Hog can save a product', dominantProducts.status === 200 && dominantProducts.json?.user?.companies?.[0]?.offerings?.[0]?.title === 'Care Plan', 'HTTP ' + dominantProducts.status);
  const dominantSponsor = await call(accountsWorker, accountsEnv, 'https://local/account', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...auth },
    body: JSON.stringify({
      companies: [{ name: 'Suite Shop', url: 'https://example.com/suite', slug: 'suite-shop', offerings: [{ title: 'Care Plan' }], adSlot: { mode: 'sponsor', sponsorName: 'Local Sponsor' } }]
    })
  });
  record('local Dominant Hog cannot save a sponsor', dominantSponsor.status === 403, 'HTTP ' + dominantSponsor.status);
  const matriarchUpgrade = await call(accountsWorker, accountsEnv, 'https://local/internal/set-tier', jsonReq(
    { username: 'suite tester', tier: 'matriarch', confirmed: true, provider: 'paddle', status: 'active' },
    { 'X-Sounder-Internal': accountsEnv.INTERNAL_SECRET }
  ));
  record('local confirmed payment can set Matriarch', matriarchUpgrade.status === 200 && matriarchUpgrade.json?.tier === 'matriarch');
  const downgrade = await call(accountsWorker, accountsEnv, 'https://local/internal/set-tier', jsonReq(
    { username: 'suite tester', tier: 'subordinate_hog', confirmed: false, provider: 'paypal', status: 'canceled' },
    { 'X-Sounder-Internal': accountsEnv.INTERNAL_SECRET }
  ));
  record('local confirmed cancel returns Subordinate Hog', downgrade.status === 200 && downgrade.json?.tier === 'subordinate_hog');
  const unknownUserTier = await call(accountsWorker, accountsEnv, 'https://local/internal/set-tier', jsonReq(
    { username: 'missing-user', tier: 'matriarch', confirmed: true },
    { 'X-Sounder-Internal': accountsEnv.INTERNAL_SECRET }
  ));
  record('local internal tier update rejects unknown user', unknownUserTier.status === 404);

  const bannerEnv = localAccountsEnv();
  const bannerUser = await call(accountsWorker, bannerEnv, 'https://local/register', jsonReq({
    name: 'Banner Tester',
    username: 'banner tester',
    email: 'banner.tester@sounder.test',
    password: 'BannerPass1',
    firstCompany: { name: 'Listed Shop', url: 'https://listed.example/shop', category: 'Business & Productivity', tagline: 'Listed shop.' }
  }));
  const bannerAuth = { Authorization: 'Bearer ' + (bannerUser.json?.token || '') };
  await call(accountsWorker, bannerEnv, 'https://local/account', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...bannerAuth },
    body: JSON.stringify({
      companies: [
        { name: 'Listed Shop', url: 'https://listed.example/shop', slug: 'listed-shop' },
        { name: 'Second Listed Shop', url: 'https://second-listed.example/', slug: 'second-listed' }
      ]
    })
  });
  const requestFetches = [];
  await withMockFetch(async (url) => {
    requestFetches.push(new URL(url).hostname.replace(/^www\./i, ''));
    return new Response('missing', { status: 404 });
  }, async () => {
    await call(accountsWorker, bannerEnv, 'https://local/health');
    await call(accountsWorker, bannerEnv, 'https://local/me', { headers: bannerAuth });
  });
  record('ordinary accounts requests do not fetch listed websites', requestFetches.length === 0, requestFetches.join(','));
  const fetchedHosts = [];
  await withMockFetch(async (url) => {
    const host = new URL(url).hostname.replace(/^www\./i, '');
    fetchedHosts.push(host);
    if (host === 'listed.example') {
      return new Response('<script src="https://frolicking-piggy.github.io/Sounder/js/widget.js" data-company="listed-shop"></script>', { status: 200 });
    }
    if (host === 'second-listed.example') {
      return new Response('<html><body>No Sounder banner here.</body></html>', { status: 200 });
    }
    if (host === 'other-site.example') {
      return new Response('<html><body>Some other site with no banner.</body></html>', { status: 200 });
    }
    return new Response('missing', { status: 404 });
  }, async () => {
    await accountsWorker.scheduled({}, bannerEnv);
  });
  const bannerMe = await call(accountsWorker, bannerEnv, 'https://local/me', { headers: bannerAuth });
  record('banner check fetches only websites listed on the account', fetchedHosts.every(host => host === 'listed.example' || host === 'second-listed.example') && fetchedHosts.includes('listed.example'), fetchedHosts.join(','));
  record('missing banner on another listed site does not inactivate when one listed site has the banner', bannerMe.json?.user?.listingStatus === 'active' && bannerMe.json?.user?.websiteBannerOk === true);
  record('banner check does not fetch an unlisted site', !fetchedHosts.includes('other-site.example'));

  const missingEnv = localAccountsEnv();
  const missingUser = await call(accountsWorker, missingEnv, 'https://local/register', jsonReq({
    name: 'Missing Banner',
    username: 'missing banner',
    email: 'missing.banner@sounder.test',
    password: 'BannerPass1',
    firstCompany: { name: 'Missing Shop', url: 'https://missing-listed.example/', category: 'Business & Productivity', tagline: 'Missing shop.' }
  }));
  const missingAuth = { Authorization: 'Bearer ' + (missingUser.json?.token || '') };
  await withMockFetch(async () => new Response('<html><body>No Sounder banner here.</body></html>', { status: 200 }), async () => {
    await accountsWorker.scheduled({}, missingEnv);
  });
  const missingMe = await call(accountsWorker, missingEnv, 'https://local/me', { headers: missingAuth });
  record('listed website without the banner marks a Subordinate Hog inactive', missingMe.json?.user?.listingStatus === 'inactive' && missingMe.json?.user?.websiteBannerOk === false);

  const redirectEnv = localAccountsEnv();
  const redirectUser = await call(accountsWorker, redirectEnv, 'https://local/register', jsonReq({
    name: 'Redirect Tester',
    username: 'redirect tester',
    email: 'redirect.tester@sounder.test',
    password: 'BannerPass1',
    firstCompany: { name: 'Redirect Shop', url: 'https://redirect-listed.example/', category: 'Business & Productivity', tagline: 'Redirect shop.' }
  }));
  const redirectAuth = { Authorization: 'Bearer ' + (redirectUser.json?.token || '') };
  await call(accountsWorker, redirectEnv, 'https://local/banner/mobile-heartbeat', jsonReq({ username: 'redirect tester' }, redirectAuth));
  const redirectActive = await call(accountsWorker, redirectEnv, 'https://local/me', { headers: redirectAuth });
  record('redirect test account starts active after heartbeat', redirectActive.json?.user?.listingStatus === 'active');
  await withMockFetch(async (url) => {
    const host = new URL(url).hostname.replace(/^www\./i, '');
    if (host === 'redirect-listed.example') {
      const landed = new Response('<html><body>Other site has no banner.</body></html>', { status: 200 });
      Object.defineProperty(landed, 'url', { value: 'https://other-site.example/landing' });
      return landed;
    }
    return new Response('missing', { status: 404 });
  }, async () => {
    await accountsWorker.scheduled({}, redirectEnv);
    await accountsWorker.scheduled({}, redirectEnv);
  });
  const redirectMe = await call(accountsWorker, redirectEnv, 'https://local/me', { headers: redirectAuth });
  record('redirect onto another site does not mark the account inactive', redirectMe.json?.user?.listingStatus === 'active', 'status=' + (redirectMe.json?.user?.listingStatus || ''));

  const paymentUsers = {
    unpaid: { username: 'suite tester', email: 'suite.tester@sounder.test', tier: 'subordinate_hog', payment: null },
    dominant: { username: 'paid tester', email: 'paid@sounder.test', tier: 'dominant_hog', payment: { provider: 'paypal', subscriptionId: '' } }
  };
  await withMockFetch(async (url, init) => {
    const authHeader = (init.headers && (init.headers.Authorization || init.headers.authorization)) || '';
    if (url.endsWith('/me')) {
      if (String(authHeader).includes('unpaid-session')) return mockJson({ ok: true, user: paymentUsers.unpaid });
      if (String(authHeader).includes('paid-session')) return mockJson({ ok: true, user: paymentUsers.dominant });
      return mockJson({ error: 'Please sign in' }, 401);
    }
    if (url.includes('/internal/user')) {
      const username = new URL(url).searchParams.get('username');
      if (username === 'suite tester') return mockJson(paymentUsers.unpaid);
      if (username === 'paid tester') return mockJson(paymentUsers.dominant);
      return mockJson({ error: 'Not found' }, 404);
    }
    if (url.includes('/internal/set-tier')) return mockJson({ ok: true });
    return null;
  }, async () => {
    const paymentEnv = {
      ALLOWED_ORIGINS: 'https://frolicking-piggy.github.io',
      PUBLIC_SITE_URL: 'https://frolicking-piggy.github.io/Sounder/',
      ACCOUNTS_WORKER_URL: 'https://accounts.local',
      GITHUB_OWNER: 'Frolicking-Piggy',
      GITHUB_REPO: 'Sounder',
      PAYPAL_API_BASE: 'https://paypal.local',
      PAYPAL_WEBHOOK_ID: 'WH-LOCAL',
      PAYPAL_PLAN_DOMINANT: 'P-LOCALDOMINANT0000000001',
      PAYPAL_PLAN_MATRIARCH: 'P-LOCALMATRIARCH000000001',
      PADDLE_API_BASE: 'https://paddle.local',
      PRICE_DOMINANT_HOG: 'pri_local_dominant',
      PRICE_MATRIARCH: 'pri_local_matriarch',
      DOMINANT_HOG_PLAN: 'plan_local_dominant',
      MATRIARCH_PLAN: 'plan_local_matriarch'
    };
    for (const [name, worker] of [['paypal', paypalWorker], ['razorpay', razorpayWorker], ['paddle', paddleWorker]]) {
      const health = await call(worker, paymentEnv, 'https://local/health');
      record(`local ${name} health`, health.status === 200 && health.json?.ok === true);
      const unsigned = await call(worker, paymentEnv, 'https://local/checkout', jsonReq({ tier: 'dominant_hog' }));
      record(`local ${name} checkout requires sign-in`, unsigned.status === 401);
      const badAuth = await call(worker, paymentEnv, 'https://local/checkout', jsonReq({ tier: 'matriarch' }, { Authorization: 'Bearer invalid' }));
      record(`local ${name} checkout rejects invalid session`, badAuth.status === 401);
      const unknown = await call(worker, paymentEnv, 'https://local/checkout', jsonReq({ tier: 'gold' }, { Authorization: 'Bearer unpaid-session' }));
      record(`local ${name} signed-in unknown tier does not start checkout`, unknown.status === 400 || unknown.status === 503, 'HTTP ' + unknown.status);
      record(`local ${name} unknown tier returns no checkout URL`, !unknown.json?.checkoutUrl);
      const emptyTier = await call(worker, paymentEnv, 'https://local/checkout', jsonReq({ tier: '' }, { Authorization: 'Bearer unpaid-session' }));
      record(`local ${name} empty tier does not charge`, emptyTier.status !== 200 || emptyTier.json?.downgraded === true);
      const downgradeUnpaid = await call(worker, paymentEnv, 'https://local/checkout', jsonReq({ tier: 'subordinate_hog', action: 'cancel' }, { Authorization: 'Bearer unpaid-session' }));
      record(`local ${name} unpaid cancel stays off a provider charge`, downgradeUnpaid.status === 200 && (downgradeUnpaid.json?.downgraded === true || downgradeUnpaid.json?.unchanged === true));
      const rootHook = await call(worker, paymentEnv, 'https://local/', jsonReq({ probe: true }));
      record(`local ${name} webhook root does not accept unsigned payload`, rootHook.status === 401 || rootHook.status === 500);
      const namedHook = await call(worker, paymentEnv, 'https://local/webhook', jsonReq({ probe: true }));
      record(`local ${name} /webhook does not accept unsigned payload`, namedHook.status === 401 || namedHook.status === 500);
      const emptyHook = await call(worker, paymentEnv, 'https://local/webhook', { method: 'POST', body: '' });
      record(`local ${name} empty webhook is not accepted`, emptyHook.status === 401 || emptyHook.status === 400 || emptyHook.status === 500);
      const getHook = await call(worker, paymentEnv, 'https://local/webhook');
      record(`local ${name} GET webhook is not a payment event`, getHook.status === 404 || getHook.status === 405);
      const bogusSig = await call(worker, paymentEnv, 'https://local/webhook', jsonReq({ id: 'evt_probe', event_type: 'BILLING.SUBSCRIPTION.ACTIVATED' }, {
        'paypal-transmission-sig': 'bogus',
        'x-razorpay-signature': 'bogus',
        'paddle-signature': 'bogus'
      }));
      record(`local ${name} bogus webhook signature is not accepted`, bogusSig.status === 401 || bogusSig.status === 500);
    }
  });

  for (const [name, url, service] of [
    ['live accounts health', ACCOUNTS + '/health', 'sounder-accounts'],
    ['live analytics health', ANALYTICS + '/health', 'sounder-analytics'],
    ['live paypal health', PAYPAL + '/health', 'sounder-paypal'],
    ['live razorpay health', RAZORPAY + '/health', 'sounder-razorpay'],
    ['live paddle health', PADDLE + '/health', 'sounder-paddle']
  ]) {
    const out = await req(url);
    record(name, out.status === 200 && out.json?.service === service, 'HTTP ' + out.status);
  }

  for (const page of ['index.html', 'login.html', 'register.html', 'pricing.html', 'dashboard.html', 'contact.html', 'directory.html']) {
    const livePage = await req(PAGES + '/' + page);
    record(`live page loads: ${page}`, livePage.status === 200 && livePage.text.includes('Sounder'), 'HTTP ' + livePage.status);
    record(`live page has contact link: ${page}`, livePage.text.includes('contact.html'));
  }
  const liveLogin = await req(PAGES + '/login.html');
  record('live login has Google and GitHub', liveLogin.text.includes('btn-oauth-google') && liveLogin.text.includes('btn-oauth-github'));
  record('live login has no Microsoft button', !liveLogin.text.includes('btn-oauth-microsoft'));
  const liveRegister = await req(PAGES + '/register.html');
  record('live register has no Microsoft button', !liveRegister.text.includes('btn-oauth-microsoft'));
  const livePricing = await req(PAGES + '/pricing.html');
  record('live pricing has no free paid-tier switch copy', !/no payment needed/i.test(livePricing.text));
  record('live pricing shows monthly prices', livePricing.text.includes('$6.50') && livePricing.text.includes('$8'));
  const liveDash = await req(PAGES + '/dashboard.html');
  record('live dashboard has payment selectors', liveDash.text.includes('value="paypal"') && liveDash.text.includes('value="paddle"') && liveDash.text.includes('value="razorpay"'));

  const googleLive = await req(ACCOUNTS + '/oauth/google', { redirect: 'manual' });
  record('live Google OAuth redirects', googleLive.status === 302 && googleLive.location.includes('accounts.google.com'), 'HTTP ' + googleLive.status);
  const githubLive = await req(ACCOUNTS + '/oauth/github', { redirect: 'manual' });
  record('live GitHub OAuth redirects', githubLive.status === 302 && githubLive.location.includes('github.com'), 'HTTP ' + githubLive.status);
  const microsoftLive = await req(ACCOUNTS + '/oauth/microsoft', { redirect: 'manual' });
  record('live Microsoft OAuth is absent or unconfigured', [400, 404, 503].includes(microsoftLive.status), 'HTTP ' + microsoftLive.status);
  const founderGetLive = await req(ACCOUNTS + '/setup/founder');
  record('live founder setup GET does not create an account', founderGetLive.status === 404 || founderGetLive.status === 405, 'HTTP ' + founderGetLive.status);

  const liveInvalidRegisters = [
    ['short username', { username: 'x', email: 'ok@sounder.test', password: 'longenough' }],
    ['bad email', { username: 'validuser', email: 'nope', password: 'longenough' }],
    ['short password', { username: 'validuser', email: 'ok@sounder.test', password: 'short' }],
    ['missing fields', { username: 'x' }]
  ];
  for (const [name, body] of liveInvalidRegisters) {
    const out = await req(ACCOUNTS + '/register', jsonReq(body, ORIGIN));
    record('live sign-up rejects ' + name, out.status === 400, 'HTTP ' + out.status);
  }
  const badLoginLive = await req(ACCOUNTS + '/login', jsonReq({ username: 'no-such-expand', password: 'nope' }, ORIGIN));
  record('live login rejects unknown account', badLoginLive.status === 401, 'HTTP ' + badLoginLive.status);
  const emptyLogin = await req(ACCOUNTS + '/login', jsonReq({ username: '', password: '' }, ORIGIN));
  record('live login rejects empty credentials', emptyLogin.status === 401 || emptyLogin.status === 400, 'HTTP ' + emptyLogin.status);

  const stamp = Date.now().toString(36);
  const signup = await req(ACCOUNTS + '/register', jsonReq({
    name: 'Expand Tester',
    username: 'expand-tester-' + stamp,
    email: `expand-tester-${stamp}@sounder.test`,
    password: 'Expand-' + stamp + '-Aa1',
    firstCompany: { name: 'Expand Shop', url: 'https://example.com/expand', category: 'Business & Productivity', tagline: 'Temporary expand probe.' }
  }, ORIGIN));
  const signedUp = signup.status === 200 && signup.json?.user?.tier === 'subordinate_hog';
  record('fresh live sign-up probe', signedUp, 'HTTP ' + signup.status + ' ' + signup.text.slice(0, 120));
  if (signedUp) {
    record('fresh live account starts inactive', signup.json?.user?.listingStatus === 'inactive');
    const liveAuth = { Authorization: 'Bearer ' + signup.json.token, ...ORIGIN };
    const liveMe = await req(ACCOUNTS + '/me', { headers: liveAuth });
    record('fresh live session reads unpaid account', liveMe.status === 200 && liveMe.json?.user?.tier === 'subordinate_hog', 'HTTP ' + liveMe.status);
    const liveSwitch = await req(ACCOUNTS + '/account/tier', jsonReq({ tier: 'matriarch' }, liveAuth));
    record('fresh live unpaid account cannot self-upgrade', liveSwitch.status === 403, 'HTTP ' + liveSwitch.status);
    const liveStats = await req(ANALYTICS + '/stats', { headers: liveAuth });
    record('fresh live Subordinate Hog cannot open charts', liveStats.status === 403, 'HTTP ' + liveStats.status);
    for (const [name, base] of [['PayPal', PAYPAL], ['Razorpay', RAZORPAY], ['Paddle', PADDLE]]) {
      const unknown = await req(base + '/checkout', jsonReq({ tier: 'gold' }, liveAuth));
      record(`fresh live ${name} unknown tier does not return checkout`, !unknown.json?.checkoutUrl && unknown.status !== 200, 'HTTP ' + unknown.status);
    }
  }

  const liveContactCases = [
    ['missing email', { subject: 'Hi', message: 'Hello' }],
    ['bad email', { email: 'nope', subject: 'Hi', message: 'Hello' }],
    ['missing subject', { email: 'suite@sounder.test', message: 'Hello' }],
    ['missing message', { email: 'suite@sounder.test', subject: 'Hi' }]
  ];
  for (const [name, body] of liveContactCases) {
    const out = await req(ACCOUNTS + '/contact', jsonReq(body, ORIGIN));
    record('live contact rejects ' + name, out.status === 400, 'HTTP ' + out.status);
  }
  const heartLive = await req(ACCOUNTS + '/banner/mobile-heartbeat', jsonReq({ username: 'anyone' }, ORIGIN));
  record('live heartbeat rejects unsigned caller', heartLive.status === 401, 'HTTP ' + heartLive.status);
  const meLive = await req(ACCOUNTS + '/me');
  record('live /me requires session', meLive.status === 401, 'HTTP ' + meLive.status);
  const tierLive = await req(ACCOUNTS + '/account/tier', jsonReq({ tier: 'dominant_hog' }, ORIGIN));
  record('live tier switch requires session', tierLive.status === 401, 'HTTP ' + tierLive.status);
  const internalLive = await req(ACCOUNTS + '/internal/set-tier', jsonReq({ username: 'anyone', tier: 'matriarch', confirmed: true }, ORIGIN));
  record('live internal tier update rejects missing secret', internalLive.status === 401, 'HTTP ' + internalLive.status);

  const emptyLive = await req(ANALYTICS + '/batch', jsonReq({ events: [] }));
  record('live analytics ignores empty batch', emptyLive.status === 200 && emptyLive.json?.accepted === 0, 'HTTP ' + emptyLive.status);
  const badLive = await req(ANALYTICS + '/batch', jsonReq('not-json'));
  record('live analytics rejects malformed JSON', badLive.status === 400, 'HTTP ' + badLive.status);
  const unpaidLiveCases = [
    ['unknown listing', { event: 'impression', company: 'definitely-not-a-paid-listing', source: 'https://example.com/unpaid-probe', sourceType: 'website' }],
    ['unpaid public listing', { event: 'click', company: 'fern-notes', source: 'https://example.com/fern-probe', sourceType: 'website' }],
    ['second unpaid public listing', { event: 'impression', company: 'snout-tidy', source: 'https://example.com/snout-probe', sourceType: 'website' }],
    ['invalid event on unpaid listing', { event: 'hover', company: 'fern-notes', source: 'https://example.com/fern-probe', sourceType: 'website' }]
  ];
  for (const [name, event] of unpaidLiveCases) {
    if (PAID_SLUGS.has(event.company)) throw new Error('Refusing to send a paid listing analytics event');
    const out = await req(ANALYTICS + '/batch', jsonReq({ events: [event] }));
    record('live analytics ignores ' + name + ' without storing', out.status === 200 && out.json?.accepted === 0, JSON.stringify(out.json));
  }
  const statsLive = await req(ANALYTICS + '/stats');
  record('live analytics charts require sign-in', statsLive.status === 401, 'HTTP ' + statsLive.status);

  for (const [name, base] of [['PayPal', PAYPAL], ['Razorpay', RAZORPAY], ['Paddle', PADDLE]]) {
    const unsigned = await req(base + '/checkout', jsonReq({ tier: 'dominant_hog' }, ORIGIN));
    record(`live ${name} checkout requires sign-in`, unsigned.status === 401, 'HTTP ' + unsigned.status);
    const matriarch = await req(base + '/checkout', jsonReq({ tier: 'matriarch' }, ORIGIN));
    record(`live ${name} Matriarch checkout requires sign-in`, matriarch.status === 401, 'HTTP ' + matriarch.status);
    const badAuth = await req(base + '/checkout', jsonReq({ tier: 'dominant_hog' }, { Authorization: 'Bearer invalid', ...ORIGIN }));
    record(`live ${name} checkout rejects invalid session`, badAuth.status === 401, 'HTTP ' + badAuth.status);
    const cancel = await req(base + '/checkout', jsonReq({ tier: 'subordinate_hog', action: 'cancel' }, ORIGIN));
    record(`live ${name} cancel requires sign-in`, cancel.status === 401, 'HTTP ' + cancel.status);
    const root = await req(base + '/', jsonReq({ probe: true }));
    record(`live ${name} webhook root rejects invalid signature`, root.status === 401, 'HTTP ' + root.status);
    const named = await req(base + '/webhook', jsonReq({ probe: true }));
    record(`live ${name} /webhook rejects invalid signature`, named.status === 401, 'HTTP ' + named.status);
    const bogus = await req(base + '/webhook', jsonReq({ probe: true }, {
      'paypal-transmission-sig': 'bogus',
      'x-razorpay-signature': 'bogus',
      'paddle-signature': 'bogus'
    }));
    record(`live ${name} bogus webhook signature is rejected`, bogus.status === 401, 'HTTP ' + bogus.status);
    const getHook = await req(base + '/webhook');
    record(`live ${name} GET webhook is not accepted as payment`, getHook.status !== 200 || getHook.json?.ok !== true, 'HTTP ' + getHook.status);
  }

  const passed = results.filter(r => r.ok).length;
  const failed = results.filter(r => !r.ok);
  const summary = { passed, failed: failed.length, total: results.length, failures: failed };
  fs.writeFileSync('/tmp/sounder-expanded-suite.json', JSON.stringify(summary, null, 2));
  console.log(`\nSUMMARY passed=${passed} failed=${failed.length} total=${results.length}`);
  if (failed.length) process.exitCode = 1;
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
