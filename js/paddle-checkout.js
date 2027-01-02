/**
 * Sounder Paddle.js helper.
 * Loads Paddle.js from Paddle's CDN, initializes with the public client-side token,
 * and opens checkout. No API key or secret belongs in this file.
 */
(function (global) {
  'use strict';

  const PADDLE_SRC = 'https://cdn.paddle.com/paddle/v2/paddle.js';
  const NOT_CONFIGURED = 'Paddle checkout is not configured yet.';
  let readyPromise = null;

  function clientToken(config) {
    return String(config?.paddle?.clientToken || '').trim();
  }

  function loadScript() {
    if (global.Paddle) return Promise.resolve(global.Paddle);
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-sounder-paddle="true"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(global.Paddle));
        existing.addEventListener('error', () => reject(new Error('Paddle.js could not load.')));
        return;
      }
      const script = document.createElement('script');
      script.src = PADDLE_SRC;
      script.async = true;
      script.dataset.sounderPaddle = 'true';
      script.onload = () => resolve(global.Paddle);
      script.onerror = () => reject(new Error('Paddle.js could not load.'));
      document.head.appendChild(script);
    });
  }

  async function ensureReady() {
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      const config = global.SounderStore ? await global.SounderStore.loadConfig() : {};
      const token = clientToken(config);
      if (!token) return { ok: false, configured: false, message: NOT_CONFIGURED };
      await loadScript();
      if (!global.Paddle) return { ok: false, configured: true, message: 'Paddle.js could not load.' };
      const environment = String(config?.paddle?.environment || 'sandbox').trim() || 'sandbox';
      if (environment === 'sandbox') global.Paddle.Environment.set('sandbox');
      global.Paddle.Initialize({
        token,
        eventCallback: function (event) {
          if (event && (event.name === 'checkout.completed' || event.name === 'checkout.closed')) {
            global.dispatchEvent(new CustomEvent('sounder:paddle-checkout', { detail: event }));
          }
        }
      });
      return { ok: true, configured: true, config };
    })().catch((err) => {
      readyPromise = null;
      return { ok: false, configured: true, message: err.message || 'Paddle.js could not load.' };
    });
    return readyPromise;
  }

  function transactionIdFrom(result) {
    const direct = String(result?.transactionId || '').trim();
    if (direct) return direct;
    const raw = String(result?.checkoutUrl || '').trim();
    if (!raw) return '';
    try {
      return new URL(raw, global.location.href).searchParams.get('_ptxn') || '';
    } catch {
      return '';
    }
  }

  async function openCheckout(options) {
    const ready = await ensureReady();
    if (!ready.ok) return ready;
    const transactionId = String(options?.transactionId || '').trim();
    if (!transactionId) return { ok: false, configured: true, message: 'Paddle did not return a checkout transaction.' };
    const email = String(options?.email || '').trim();
    const username = String(options?.username || '').trim();
    const successUrl = global.SounderStore?.dashboardUrl
      ? await global.SounderStore.dashboardUrl({ paid: 'paddle' })
      : new URL('dashboard.html?paid=paddle', global.location.href).href;
    const payload = {
      transactionId,
      settings: {
        successUrl
      }
    };
    if (email) payload.customer = { email };
    if (username) payload.customData = { username, sounder_username: username };
    global.Paddle.Checkout.open(payload);
    return { ok: true, configured: true };
  }

  async function openPaymentLinkCheckout() {
    const transactionId = new URLSearchParams(global.location.search).get('_ptxn') || '';
    if (!transactionId) return { ok: true, skipped: true };
    const session = global.SounderStore?.getSession?.();
    return openCheckout({ transactionId, email: session?.email || '', username: session?.username || session?.handle || '' });
  }

  async function previewPrices() {
    const ready = await ensureReady();
    if (!ready.ok) return ready;
    const paddle = ready.config?.paddle || {};
    const dominant = String(paddle.priceDominant || '').trim();
    const matriarch = String(paddle.priceMatriarch || '').trim();
    if (!dominant || !matriarch) return { ok: false, configured: true, message: NOT_CONFIGURED };
    const result = await global.Paddle.PricePreview({
      items: [
        { priceId: dominant, quantity: 1 },
        { priceId: matriarch, quantity: 1 }
      ]
    });
    const lines = result?.data?.details?.lineItems || [];
    const byPrice = {};
    for (const line of lines) {
      const id = line?.price?.id || line?.priceId || '';
      const formatted = line?.formattedTotals?.total || line?.formattedTotals?.subtotal || '';
      if (id && formatted) byPrice[id] = formatted;
    }
    return {
      ok: true,
      configured: true,
      dominant: byPrice[dominant] || '',
      matriarch: byPrice[matriarch] || ''
    };
  }

  global.SounderPaddle = {
    NOT_CONFIGURED,
    ensureReady,
    openCheckout,
    openPaymentLinkCheckout,
    previewPrices,
    transactionIdFrom,
    clientToken
  };
})(window);
