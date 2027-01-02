/**
 * Sounder static-site verification for the Worker-backed Wild Boar edition.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const PASTE = '/cursor/stores/bc-01a2b40c-88de-7030-9645-8b3af1e779fe/internal/worker-paste';
const { validateEvent } = await import(PASTE + '/sounder-analytics.js');

const require = createRequire(import.meta.url);
const playwrightPath = fs.existsSync('/tmp/sounder-tools/node_modules/playwright-core')
  ? '/tmp/sounder-tools/node_modules/playwright-core'
  : 'playwright-core';

const ROOT = process.cwd();
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0].split('#')[0];
      let rel = cleanUrl.startsWith('/Sounder/')
        ? cleanUrl.slice('/Sounder/'.length)
        : (cleanUrl === '/Sounder' ? '' : cleanUrl.replace(/^\/+/, ''));
      if (!rel || rel.endsWith('/')) rel += 'index.html';
      const filePath = path.resolve(ROOT, rel);
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function runStaticChecks() {
  const required = [
    '.nojekyll', 'robots.txt', 'sitemap.xml', 'llms.txt', 'README.md', 'contact.html',
    'choose-username.html', 'js/mobile-banner.js', 'js/razorpay-checkout.js'
  ];
  for (const rel of required) assert.ok(fs.existsSync(path.join(ROOT, rel)), 'Missing ' + rel);
  for (const rel of ['accounts-worker', 'paypal-worker', 'razorpay-worker', 'paddle-worker', 'analytics-worker']) {
    assert.ok(!fs.existsSync(path.join(ROOT, rel)), rel + ' should not stay in the repository');
  }

  const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/config.json'), 'utf8'));
  assert.equal(config.site.publicBaseUrl, 'https://frolicking-piggy.github.io/Sounder/');
  assert.equal(config.prices.dominantUsd, 6.5);
  assert.equal(config.prices.matriarchUsd, 8);
  assert.ok(config.workers.accounts && config.workers.paypal && config.workers.analytics);

  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.ok(!/token|password|GITHUB_|secret/i.test(readme));
  assert.ok(readme.includes('https://frolicking-piggy.github.io/Sounder/'));

  const publicFiles = fs.readdirSync(path.join(ROOT, 'data/users')).filter(f => f.endsWith('.json') && f !== 'index.json');
  for (const fname of publicFiles) {
    const raw = fs.readFileSync(path.join(ROOT, 'data/users', fname), 'utf8');
    assert.ok(!/"email"\s*:/.test(raw), fname + ' still has email');
    assert.ok(!/passwordHash/.test(raw), fname + ' still has password hash');
  }

  const pages = ['index.html', 'directory.html', 'pricing.html', 'about.html', 'docs.html', 'demo-host.html', 'privacy.html', 'terms.html', 'login.html', 'register.html', 'dashboard.html', 'contact.html'];
  for (const page of pages) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.ok(html.includes('contact.html'), page + ' missing Contact link');
    assert.ok(!html.includes('angadsinghkataria.github.io'), page + ' still has old host');
    assert.ok(html.includes('A project of the Frolicking Piggy Team'));
    assert.ok(!/microsoft/i.test(html), page + ' still mentions Microsoft sign-in');
  }

  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const llms = fs.readFileSync(path.join(ROOT, 'llms.txt'), 'utf8');
  assert.ok(sitemap.includes('https://frolicking-piggy.github.io/Sounder/'));
  assert.ok(!sitemap.includes('angadsinghkataria'));
  assert.ok(llms.includes('https://frolicking-piggy.github.io/Sounder/contact.html'));

  for (const worker of ['sounder-accounts.js', 'sounder-paypal.js', 'sounder-razorpay.js', 'sounder-paddle.js', 'sounder-analytics.js']) {
    const src = fs.readFileSync(path.join(PASTE, worker), 'utf8');
    assert.ok(!/sk_live|whsec_[A-Za-z0-9]|password\s*[:=]\s*['\"][^'\"]+['\"]/.test(src), worker + ' looks like it contains a secret value');
    assert.ok(src.includes('env.'), worker + ' should read bindings from env');
  }

  assert.equal(validateEvent({ event: 'nope', company: 'pinecone-mail', source: 'https://example.com/' }), null);
  assert.equal(validateEvent({ event: 'click', company: 'pinecone-mail', source: 'example.com' }), null);
  assert.ok(validateEvent({ event: 'click', company: 'pinecone-mail', source: 'https://shop.example/path' }));
  const longUrl = 'https://Shop.Example/Path?utm_source=Sounder&ref=' + 'A'.repeat(220);
  const kept = validateEvent({ event: 'click', company: 'pinecone-mail', source: longUrl });
  assert.ok(kept && kept.source === longUrl);
  assert.ok(validateEvent({ event: 'impression', company: 'pinecone-mail', source: 'com.sounder.demo', sourceType: 'app' }));
  const analyticsSrc = fs.readFileSync(path.join(PASTE, 'sounder-analytics.js'), 'utf8');
  assert.ok(!analyticsSrc.includes("searchParams.get('source') || '').toLowerCase()"));
  const mobileSrc = fs.readFileSync(path.join(ROOT, 'js/mobile-banner.js'), 'utf8');
  assert.ok(!mobileSrc.includes("data-app') || scriptEl.getAttribute('data-package')"));
  assert.ok(mobileSrc.includes("getAttribute('data-package')"));
  assert.ok(!mobileSrc.includes("slug + '.app'"));
  const dashSrc = fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8');
  assert.ok(!dashSrc.includes("co.slug + '.app'"));
  assert.ok(fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8').includes('co-package'));
  const widgetSrc = fs.readFileSync(path.join(ROOT, 'js/widget.js'), 'utf8');
  assert.ok(widgetSrc.includes('ANALYTICS_MIN_COLLECT_MS = 60000'));
  assert.ok(widgetSrc.includes('visibilityState === \'visible\''));
  const paypalSrc = fs.readFileSync(path.join(PASTE, 'sounder-paypal.js'), 'utf8');
  const paddleSrc = fs.readFileSync(path.join(PASTE, 'sounder-paddle.js'), 'utf8');
  const razorSrc = fs.readFileSync(path.join(PASTE, 'sounder-razorpay.js'), 'utf8');
  const accountsSrc = fs.readFileSync(path.join(PASTE, 'sounder-accounts.js'), 'utf8');
  assert.ok(paypalSrc.includes("path === '/' || path === '/webhook'"));
  assert.ok(razorSrc.includes("path === '/' || path === '/webhook'"));
  assert.ok(paddleSrc.includes("path === '/' || path === '/webhook'"));
  assert.ok(paypalSrc.includes("envText(env, 'PAYPAL_API_BASE')"));
  assert.ok(paddleSrc.includes("envText(env, 'PADDLE_API_BASE')"));
  assert.ok(!paypalSrc.includes('https://api-m.sandbox.paypal.com'));
  assert.ok(!paddleSrc.includes('https://sandbox-api.paddle.com'));
  assert.ok(accountsSrc.includes("listingStatus: 'inactive'"));
  assert.ok(accountsSrc.includes('listedWebsitesForAccount'));
  assert.ok(accountsSrc.includes('runBannerChecks'));
  assert.ok(!accountsSrc.includes('await seedTestingAccounts(env)'));
  assert.ok(paypalSrc.includes('scheduled:'));
  assert.ok(razorSrc.includes('scheduled:'));
  assert.ok(paddleSrc.includes('scheduled:'));
  assert.ok(accountsSrc.includes('scheduled:'));
  assert.ok(paypalSrc.includes("envText(env, 'PUBLIC_SITE_URL')"));
  assert.ok(paddleSrc.includes("envText(env, 'PUBLIC_SITE_URL')"));
  assert.ok(razorSrc.includes("envText(env, 'PUBLIC_SITE_URL')"));
  assert.ok(paypalSrc.includes("envText(env, 'PAYPAL_PLAN_DOMINANT')"));
  assert.ok(paypalSrc.includes('Set these Worker variables:'));
  assert.ok(!paypalSrc.includes('P-75V15089Y33437834NM4QNKY'));
  assert.ok(!paypalSrc.includes('P-9PP1313951834424KNM4QNZA'));
  assert.ok(!paypalSrc.includes('P-93U55999T55554645NM3WMQQ'));
  assert.ok(!paypalSrc.includes('P-3HT93280YR9552538NM3WRDA'));
  assert.ok(!paypalSrc.includes('8F0379735M305664V'));
  assert.ok(!paddleSrc.includes('pri_01mb8dzcbk4ag42088hxy7kxpa'));
  assert.ok(!paddleSrc.includes('pri_01mb8e938g7c1es2xc4t2nm68n'));
  assert.ok(!fs.readFileSync(path.join(ROOT, 'js/store.js'), 'utf8').includes('DEFAULT_WORKERS'));
  assert.ok(paypalSrc.includes("path === '/confirm'"));
  assert.ok(paddleSrc.includes("path === '/confirm'"));
  assert.ok(razorSrc.includes("path === '/confirm'"));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes('Store.confirmCheckout'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/paddle-checkout.js'), 'utf8').includes('dashboardUrl({ paid: \'paddle\' })'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/razorpay-checkout.js'), 'utf8').includes('SounderStore.dashboardUrl'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/store.js'), 'utf8').includes('config.site.publicBaseUrl'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes('Switch to Dominant Hogs'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8').includes('id="btn-logout"'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8').includes('id="subscription-manage"'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes('Upgrade to Dominant Hogs'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes('Upgrade to Matriarchs'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8').includes('Choose an upgrade, a downgrade, or a cancellation.'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes('openSubscriptionManage'));
  assert.ok(!fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes("btn-manage-subscription')?.addEventListener('click', (e) => {\n      e.preventDefault();\n      beginCheckout('subordinate_hog', 'cancel');"));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/store.js'), 'utf8').includes('function signOut'));
  assert.ok(paypalSrc.includes('application_context'));
  assert.ok(paypalSrc.includes('BILLING.SUBSCRIPTION.UPDATED'));
  assert.ok(paypalSrc.includes('waitingTier && waitingTier !== \'subordinate_hog\' && tier !== waitingTier'));
  assert.ok(paypalSrc.includes('Dominant Hogs and Matriarchs must be two plans under one PayPal product.'));
  assert.ok(paypalSrc.includes('/v1/billing/plans/'));
  assert.ok(paypalSrc.includes("shipping_preference: 'NO_SHIPPING'"));
  assert.ok(paypalSrc.includes('has no readable monthly price'));
  assert.ok(paypalSrc.includes("shipping_amount: { currency_code: 'USD', value: '0.00' }"));
  assert.ok(paypalSrc.includes("payload.quantity = '1'"));
  assert.ok(paypalSrc.includes("expectedPlanAmount"));
  assert.ok(razorSrc.includes('waitingTier && waitingTier !== \'subordinate_hog\' && tier !== waitingTier'));
  assert.ok(paddleSrc.includes('waitingTier && waitingTier !== \'subordinate_hog\' && tier !== waitingTier'));
  assert.ok(paddleSrc.includes('plan_change_pending'));
  assert.ok(!paddleSrc.includes("tierForPrice(env, priceId) || 'dominant_hog'"));
  assert.ok(!paddleSrc.includes("pending?.tier || 'dominant_hog'"));
  assert.ok(fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8').includes('id="btn-confirm-subscription-change" hidden disabled'));
  assert.ok(dashSrc.includes("confirmBtn.hidden = true"));
  assert.ok(dashSrc.includes("other.classList.toggle('is-selected', selected)"));
  assert.ok(accountsSrc.includes('heartbeatToken'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8').includes('Choose PayPal, Paddle, or Razorpay'));
  assert.ok(dashSrc.includes('Choose PayPal, Paddle, or Razorpay before checkout starts.'));
  assert.ok(!dashSrc.includes("billing-provider')?.value || 'paypal'"));
  assert.ok(!fs.readFileSync(path.join(ROOT, 'js/widget.js'), 'utf8').includes('data/users/index.json'));
  assert.ok(!fs.readFileSync(path.join(ROOT, 'js/mobile-banner.js'), 'utf8').includes('data/users/index.json'));
  assert.ok(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/config.json'), 'utf8')).categories.includes('Shops & Retail'));
  assert.ok(paddleSrc.includes('transaction.completed'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes('Already on a higher tier'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes('Already on Subordinate Hog'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes('canUseProducts'));
  assert.ok(accountsSrc.includes('tierFeatureError'));
  assert.ok(accountsSrc.includes('subscriptionId: user.payment.subscriptionId || \'\''));
  assert.ok(accountsSrc.includes('or leave the business blank.'));
  assert.ok(accountsSrc.includes('This account already has a username.'));
  const chooseUsernameHtml = fs.readFileSync(path.join(ROOT, 'choose-username.html'), 'utf8');
  const registerHtml = fs.readFileSync(path.join(ROOT, 'register.html'), 'utf8');
  assert.ok(!registerHtml.includes('id="reg-co-name" required'));
  assert.ok(!chooseUsernameHtml.includes('id="choose-co-name" required'));
  assert.ok(registerHtml.includes('Your First Website or Business (Optional)'));
  assert.ok(chooseUsernameHtml.includes('Your First Website or Business (Optional)'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes('No websites added yet'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'docs.html'), 'utf8').includes('A website is optional during signup'));
  assert.ok(chooseUsernameHtml.includes('choose-co-name'));
  assert.ok(chooseUsernameHtml.includes('choose-co-tagline'));
  const registerCats = [...registerHtml.matchAll(/<option value="([^"]+)">/g)].map(match => match[1]);
  const chooseCats = [...chooseUsernameHtml.matchAll(/<option value="([^"]+)">/g)].map(match => match[1]);
  assert.deepEqual(chooseCats, registerCats);
  assert.ok(!/microsoft/i.test(accountsSrc), 'Accounts Worker still contains Microsoft OAuth');
  assert.ok(!/no payment needed/i.test(fs.readFileSync(path.join(ROOT, 'pricing.html'), 'utf8')));
  assert.ok(razorSrc.includes('x-razorpay-event-id'));
  console.log('Static checks passed');
}

async function runBrowserChecks() {
  let chromium;
  try {
    ({ chromium } = require(playwrightPath));
  } catch {
    console.log('Playwright not available; skipped browser checks');
    return;
  }
  const { server, port } = await startServer();
  const browser = await chromium.launch({
    headless: true,
    executablePath: fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  const pages = ['index.html', 'pricing.html', 'directory.html', 'docs.html', 'demo-host.html', 'login.html', 'register.html', 'contact.html', 'dashboard.html', 'about.html'];
  for (const prefix of ['', 'Sounder/']) {
    for (const p of pages) {
      const url = `http://127.0.0.1:${port}/${prefix}${p === 'index.html' && prefix === '' ? '' : p}`;
      const res = await page.goto(url, { waitUntil: 'domcontentloaded' });
      assert.ok(res && res.ok(), 'Failed ' + url);
      const contact = await page.locator('a[href="./contact.html"]').count();
      assert.ok(contact > 0, 'Contact link missing on ' + url);
    }
  }
  await page.goto(`http://127.0.0.1:${port}/pricing.html`, { waitUntil: 'networkidle' });
  const body = await page.textContent('body');
  assert.ok(body.includes('6.50') || body.includes('$6.50'));
  await page.goto(`http://127.0.0.1:${port}/contact.html`);
  assert.equal(await page.locator('#contact-email').count(), 1);
  assert.equal(await page.locator('#contact-subject').count(), 1);
  assert.equal(await page.locator('#contact-message').count(), 1);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`http://127.0.0.1:${port}/Sounder/`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
  assert.equal(overflow, false, 'Mobile overflow on home');
  await browser.close();
  server.close();
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log('Browser checks passed');
}

runStaticChecks();
await runBrowserChecks();
