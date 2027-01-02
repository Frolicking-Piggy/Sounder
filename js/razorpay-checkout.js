/**
 * Sounder Razorpay Checkout helper.
 * Opens Razorpay Checkout in the signed-in dashboard and returns to the dashboard URL.
 * The public key id comes from the Razorpay Worker response. No secret belongs here.
 */
(function (global) {
  'use strict';

  const RAZORPAY_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
  const DASHBOARD_URL = 'https://frolicking-piggy.github.io/Sounder/dashboard.html';

  function loadScript() {
    if (global.Razorpay) return Promise.resolve(global.Razorpay);
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-sounder-razorpay="true"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(global.Razorpay));
        existing.addEventListener('error', () => reject(new Error('Razorpay checkout could not load.')));
        return;
      }
      const script = document.createElement('script');
      script.src = RAZORPAY_SRC;
      script.async = true;
      script.dataset.sounderRazorpay = 'true';
      script.onload = () => resolve(global.Razorpay);
      script.onerror = () => reject(new Error('Razorpay checkout could not load.'));
      document.head.appendChild(script);
    });
  }

  function dashboardReturn(paid) {
    const url = new URL(DASHBOARD_URL);
    if (paid) url.searchParams.set('paid', paid);
    return url.toString();
  }

  async function openCheckout(options) {
    const keyId = String(options?.keyId || '').trim();
    const subscriptionId = String(options?.subscriptionId || '').trim();
    if (!keyId || !subscriptionId) {
      return { ok: false, message: 'Razorpay did not return a checkout subscription.' };
    }
    await loadScript();
    if (!global.Razorpay) return { ok: false, message: 'Razorpay checkout could not load.' };
    return new Promise((resolve) => {
      const checkout = new global.Razorpay({
        key: keyId,
        subscription_id: subscriptionId,
        name: 'Sounder',
        description: 'Sounder membership',
        handler: function () {
          global.location.href = dashboardReturn('razorpay');
        },
        modal: {
          ondismiss: function () {
            global.location.href = dashboardReturn('');
            resolve({ ok: true, cancelled: true });
          }
        }
      });
      checkout.open();
      resolve({ ok: true });
    });
  }

  global.SounderRazorpay = { openCheckout, dashboardReturn };
})(window);
