/**
 * Broad sandbox-safe test pass for the static Sounder branch and live Workers.
 * Does not create the founder account, does not use secret values, and does not complete a charge.
 */
import fs from 'node:fs';
import path from 'node:path';
const PASTE = '/cursor/stores/bc-01a2b40c-88de-7030-9645-8b3af1e779fe/internal/worker-paste';
const { validateEvent } = await import(PASTE + '/sounder-analytics.js');

const ROOT = process.cwd();
const ACCOUNTS = 'https://sounder-accounts.frolickingpiggy.workers.dev';
const ANALYTICS = 'https://sounder-analytics.frolickingpiggy.workers.dev';
const PAYPAL = 'https://sounder-paypal.frolickingpiggy.workers.dev';
const RAZORPAY = 'https://sounder-razorpay.frolickingpiggy.workers.dev';
const PADDLE = 'https://sounder-paddle.frolickingpiggy.workers.dev';
const PAGES = 'https://frolicking-piggy.github.io/Sounder';

const results = [];

function record(name, ok, detail) {
  results.push({ name, ok, detail: detail || '' });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

async function req(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { res, text, json, status: res.status, location: res.headers.get('location') || '' };
}

async function run() {
  const healthTargets = [
    ['accounts health', ACCOUNTS + '/health', 'sounder-accounts'],
    ['analytics health', ANALYTICS + '/health', 'sounder-analytics'],
    ['paypal health', PAYPAL + '/health', 'sounder-paypal'],
    ['razorpay health', RAZORPAY + '/health', 'sounder-razorpay'],
    ['paddle health', PADDLE + '/health', 'sounder-paddle']
  ];
  for (const [name, url, service] of healthTargets) {
    const out = await req(url);
    record(name, out.status === 200 && out.json?.service === service, `HTTP ${out.status}`);
  }

  const listings = await req(ACCOUNTS + '/listings');
  record('accounts listings', listings.status === 200 && Array.isArray(listings.json?.listings), `HTTP ${listings.status}`);

  const pagesLogin = await req(PAGES + '/login.html');
  record('live Pages login reachable', pagesLogin.status === 200, `HTTP ${pagesLogin.status}`);
  record('live Pages currently includes branch login form', pagesLogin.text.includes('btn-oauth-google') && pagesLogin.text.includes('Username or Email'), 'checked live login.html');

  const google = await req(ACCOUNTS + '/oauth/google', { redirect: 'manual' });
  record('Google OAuth start redirects', google.status === 302 && google.location.includes('accounts.google.com'), `HTTP ${google.status}`);
  const github = await req(ACCOUNTS + '/oauth/github', { redirect: 'manual' });
  record('GitHub OAuth start redirects', github.status === 302 && github.location.includes('github.com/login/oauth'), `HTTP ${github.status}`);
  const microsoft = await req(ACCOUNTS + '/oauth/microsoft', { redirect: 'manual' });
  record('Microsoft OAuth is not offered by live Worker yet or already removed', microsoft.status === 400 || microsoft.status === 404 || microsoft.status === 503, `HTTP ${microsoft.status}`);

  const branchAccounts = fs.readFileSync(path.join(PASTE, 'sounder-accounts.js'), 'utf8');
  record('branch Accounts Worker has no Microsoft OAuth', !/microsoft/i.test(branchAccounts));
  record('branch login has Google and GitHub only', (() => {
    const html = fs.readFileSync(path.join(ROOT, 'login.html'), 'utf8');
    return html.includes('btn-oauth-google') && html.includes('btn-oauth-github') && !html.includes('microsoft');
  })());

  const badLogin = await req(ACCOUNTS + '/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'no-such-final-tester', password: 'wrong-password' })
  });
  record('login rejects unknown account', badLogin.status === 401, `HTTP ${badLogin.status}`);

  const badRegister = await req(ACCOUNTS + '/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'x', email: 'bad', password: 'short' })
  });
  record('sign-up rejects invalid details', badRegister.status === 400, `HTTP ${badRegister.status}`);

  const stamp = Date.now().toString(36);
  const username = 'final-tester-' + stamp;
  const password = 'Test-' + stamp + '-Aa1';
  const email = `final-tester-${stamp}@sounder.test`;
  const registered = await req(ACCOUNTS + '/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Final Tester',
      username,
      email,
      password,
      firstCompany: {
        name: 'Final Test Shop',
        url: 'https://example.com/final-test-shop',
        category: 'Business & Productivity',
        tagline: 'A temporary final-testing listing.'
      }
    })
  });
  const token = registered.json?.token || '';
  record('sign-up creates Subordinate Hog account', registered.status === 200 && registered.json?.user?.tier === 'subordinate_hog', `HTTP ${registered.status}`);
  record('new unpaid account starts inactive', registered.json?.user?.listingStatus === 'inactive', String(registered.json?.user?.listingStatus || ''));

  const login = await req(ACCOUNTS + '/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  record('login succeeds for new account', login.status === 200 && !!login.json?.token, `HTTP ${login.status}`);
  const auth = { Authorization: 'Bearer ' + (login.json?.token || token), 'Content-Type': 'application/json' };

  const me = await req(ACCOUNTS + '/me', { headers: auth });
  record('signed-in session reads account', me.status === 200 && me.json?.user?.username === username, `HTTP ${me.status}`);

  const unpaidTier = await req(ACCOUNTS + '/account/tier', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ tier: 'matriarch' })
  });
  record('non-founder cannot switch paid tier without checkout', unpaidTier.status === 403, `HTTP ${unpaidTier.status}`);

  const saved = await req(ACCOUNTS + '/account', {
    method: 'PUT',
    headers: auth,
    body: JSON.stringify({
      companies: [
        ...(me.json?.user?.companies || []),
        {
          id: 'co_second_' + stamp,
          slug: 'final-second-' + stamp,
          name: 'Second Test Shop',
          url: 'https://example.com/second-test-shop',
          category: 'Design & Creative',
          status: 'active',
          tagline: 'Second business on the same account.',
          packageName: 'com.sounder.finaltest'
        }
      ]
    })
  });
  record('multi-business account saves a second website', saved.status === 200 && (saved.json?.user?.companies || []).length >= 2, `HTTP ${saved.status}`);

  const heartbeatDenied = await req(ACCOUNTS + '/banner/mobile-heartbeat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username })
  });
  record('mobile heartbeat rejects unsigned caller', heartbeatDenied.status === 401, `HTTP ${heartbeatDenied.status}`);

  const heartbeat = await req(ACCOUNTS + '/banner/mobile-heartbeat', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ username })
  });
  record('signed-in mobile heartbeat accepted', heartbeat.status === 200 && heartbeat.json?.ok === true, `HTTP ${heartbeat.status}`);

  const afterBeat = await req(ACCOUNTS + '/me', { headers: auth });
  record('mobile heartbeat can mark unpaid account active', afterBeat.json?.user?.listingStatus === 'active', String(afterBeat.json?.user?.listingStatus || ''));

  const contactBad = await req(ACCOUNTS + '/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'bad' })
  });
  record('contact form requires email, subject, and message', contactBad.status === 400, `HTTP ${contactBad.status}`);

  const contactOk = await req(ACCOUNTS + '/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'final-tester@sounder.test',
      subject: 'Final testing ping',
      message: 'Sandbox-safe contact form check. No reply needed.',
      username
    })
  });
  record('contact form accepts a complete submission', contactOk.status === 200 && contactOk.json?.ok === true, `HTTP ${contactOk.status} delivered=${contactOk.json?.delivered} stored=${contactOk.json?.stored}`);

  record('analytics rejects non-URL website source', validateEvent({ event: 'click', company: 'pinecone-mail', source: 'example.com' }) === null);
  record('analytics keeps full website URL with query', (() => {
    const source = 'https://Shop.Example/Path?utm_source=Sounder&ref=Final';
    const parsed = validateEvent({ event: 'click', company: 'pinecone-mail', source });
    return parsed && parsed.source === source;
  })());
  record('analytics accepts reverse-DNS package name', !!validateEvent({ event: 'impression', company: 'pinecone-mail', source: 'com.sounder.finaltest', sourceType: 'app' }));

  const emptyBatch = await req(ANALYTICS + '/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ events: [] })
  });
  record('analytics ignores empty batch', emptyBatch.status === 200 && emptyBatch.json?.accepted === 0, `HTTP ${emptyBatch.status}`);

  const unpaidEvent = await req(ANALYTICS + '/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      events: [{
        event: 'impression',
        company: 'final-second-' + stamp,
        hostCompany: 'final-second-' + stamp,
        source: 'https://example.com/final-test-shop',
        sourceType: 'website'
      }]
    })
  });
  record('analytics does not store unpaid-tier listing events', unpaidEvent.status === 200 && unpaidEvent.json?.accepted === 0, JSON.stringify(unpaidEvent.json));

  const paidEvent = await req(ANALYTICS + '/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      events: [{
        event: 'impression',
        company: 'pinecone-mail',
        source: 'https://sounder-final-test.example/check?case=paid',
        sourceType: 'website'
      }]
    })
  });
  record('analytics stores confirmed paid listing event', paidEvent.status === 200 && Number(paidEvent.json?.accepted) >= 1, JSON.stringify(paidEvent.json));

  const statsAnon = await req(ANALYTICS + '/stats');
  record('analytics charts require sign-in', statsAnon.status === 401, `HTTP ${statsAnon.status}`);
  const statsFree = await req(ANALYTICS + '/stats', { headers: auth });
  record('Subordinate Hog cannot open analytics charts', statsFree.status === 403, `HTTP ${statsFree.status}`);

  for (const [name, base] of [['PayPal', PAYPAL], ['Razorpay', RAZORPAY], ['Paddle', PADDLE]]) {
    const unsigned = await req(base + '/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://frolicking-piggy.github.io' },
      body: JSON.stringify({ tier: 'dominant_hog', action: 'subscribe' })
    });
    record(name + ' checkout requires sign-in', unsigned.status === 401, `HTTP ${unsigned.status}`);

    const started = await req(base + '/checkout', {
      method: 'POST',
      headers: { ...auth, Origin: 'https://frolicking-piggy.github.io' },
      body: JSON.stringify({ tier: 'dominant_hog', action: 'subscribe' })
    });
    const checkoutUrl = String(started.json?.checkoutUrl || '');
    const startedOk = started.status === 200 && (/^https:\/\//.test(checkoutUrl) || started.json?.updated === true);
    record(name + ' signed-in checkout start returns a sandbox checkout or update', startedOk, `HTTP ${started.status} ${started.json?.error || checkoutUrl.slice(0, 80)}`);

    const hook = await req(base + '/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ probe: true })
    });
    record(name + ' webhook root rejects invalid signature', hook.status === 401, `HTTP ${hook.status}`);
  }

  const branchPaypal = fs.readFileSync(path.join(PASTE, 'sounder-paypal.js'), 'utf8');
  const branchPaddle = fs.readFileSync(path.join(PASTE, 'sounder-paddle.js'), 'utf8');
  record('branch PayPal reads PAYPAL_API_BASE', branchPaypal.includes("envText(env, 'PAYPAL_API_BASE')") && !branchPaypal.includes('https://api-m.sandbox.paypal.com'));
  record('branch Paddle reads PADDLE_API_BASE', branchPaddle.includes("envText(env, 'PADDLE_API_BASE')") && !branchPaddle.includes('https://sandbox-api.paddle.com'));
  record('dashboard payment buttons call signed-in checkout', fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes('Store.startCheckout(provider, tier, requestAction)'));
  record('dashboard confirms a returned payment', fs.readFileSync(path.join(ROOT, 'js/dashboard.js'), 'utf8').includes('Store.confirmCheckout'));

  const passed = results.filter(r => r.ok).length;
  const failed = results.filter(r => !r.ok);
  const summary = { passed, failed: failed.length, total: results.length, failures: failed, results };
  fs.writeFileSync('/tmp/sounder-final-testing.json', JSON.stringify(summary, null, 2));
  console.log(`\nSUMMARY passed=${passed} failed=${failed.length} total=${results.length}`);
  if (failed.length) process.exitCode = 1;
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
