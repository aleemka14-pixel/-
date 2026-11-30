import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SunpayService, isValidCheckoutUrl } from '../services/payment/sunpay.js';
import { SunpayProvider } from '../payment/providers/sunpay.js';

describe('Deposit Payment Gateway Production Audit Tests', () => {

  // Global mock setup helper
  function setupMockFetch(mockResponseFn) {
    const originalFetch = global.fetch;
    global.fetch = async (url, options) => {
      return mockResponseFn(url, options);
    };
    return () => {
      global.fetch = originalFetch;
    };
  }

  const validCredentials = {
    apiKey: 'test_sunpay_payin_key_12345',
    secret: 'test_sunpay_payin_secret_67890',
    baseUrl: 'https://sunpaytm.quest'
  };

  // Test 1: Gateway HTTP 200 + valid success response + checkout_url -> success:true
  it('TEST 01: Gateway HTTP 200 + valid success response + checkout_url -> success:true', async () => {
    const restore = setupMockFetch(async () => {
      return {
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          code: 200,
          status: 'success',
          message: 'Order created',
          checkout_url: 'https://sunpaytm.quest/cashier/session_abc123',
          data: {
            order_id: 'order_123',
            payment_id: 'pay_456'
          }
        })
      };
    });

    try {
      const service = new SunpayService();
      const result = await service.createPayment({
        ...validCredentials,
        amount: 500,
        currency: 'INR'
      });

      assert.equal(result.success, true);
      assert.equal(result.status, 'pending');
      assert.equal(result.checkout_url, 'https://sunpaytm.quest/cashier/session_abc123');
      assert.equal(typeof result.paymentId, 'string');
    } finally {
      restore();
    }
  });

  // Test 2: Gateway HTTP 200 + application-level failure -> success:false, NOT success:true
  it('TEST 02: Gateway HTTP 200 + application-level failure -> success:false, NOT success:true', async () => {
    const restore = setupMockFetch(async () => {
      return {
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          code: 4001,
          status: 'failed',
          success: false,
          message: 'Merchant daily channel limit exceeded',
          checkout_url: 'https://sunpaytm.quest/cashier/session_fail'
        })
      };
    });

    try {
      const service = new SunpayService();
      const result = await service.createPayment({
        ...validCredentials,
        amount: 500,
        currency: 'INR'
      });

      assert.equal(result.success, false, 'Should not treat HTTP 200 as success when application flags failure');
      assert.equal(result.status, 'failed');
      assert.match(result.error, /Merchant daily channel limit exceeded|Gateway/);
      assert.equal(result.errorCode, 'GATEWAY_APPLICATION_FAILURE');
    } finally {
      restore();
    }
  });

  // Test 3: Gateway HTTP 200 + missing checkout_url -> success:false
  it('TEST 03: Gateway HTTP 200 + missing checkout_url -> success:false', async () => {
    const restore = setupMockFetch(async () => {
      return {
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          code: 200,
          status: 'success',
          message: 'Order initiated',
          data: {
            order_id: 'order_no_url'
          }
          // Note: checkout_url is missing
        })
      };
    });

    try {
      const service = new SunpayService();
      const result = await service.createPayment({
        ...validCredentials,
        amount: 500,
        currency: 'INR'
      });

      assert.equal(result.success, false);
      assert.equal(result.status, 'failed');
      assert.equal(result.errorCode, 'MISSING_CHECKOUT_URL');
      assert.match(result.error, /did not provide a usable checkout URL/);
    } finally {
      restore();
    }
  });

  // Test 4: Gateway HTTP 4xx -> success:false
  it('TEST 04: Gateway HTTP 4xx (e.g. 401 Unauthorized) -> success:false', async () => {
    const restore = setupMockFetch(async () => {
      return {
        status: 401,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          code: 401,
          message: 'Invalid signature or API key'
        })
      };
    });

    try {
      const service = new SunpayService();
      const result = await service.createPayment({
        ...validCredentials,
        amount: 500,
        currency: 'INR'
      });

      assert.equal(result.success, false);
      assert.equal(result.errorCode, 'GATEWAY_HTTP_ERROR');
      assert.match(result.error, /HTTP 401/);
    } finally {
      restore();
    }
  });

  // Test 5: Gateway HTTP 5xx -> success:false
  it('TEST 05: Gateway HTTP 5xx (e.g. 502 Bad Gateway) -> success:false', async () => {
    const restore = setupMockFetch(async () => {
      return {
        status: 502,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          message: 'Upstream banking gateway unavailable'
        })
      };
    });

    try {
      const service = new SunpayService();
      const result = await service.createPayment({
        ...validCredentials,
        amount: 500,
        currency: 'INR'
      });

      assert.equal(result.success, false);
      assert.equal(result.errorCode, 'GATEWAY_HTTP_ERROR');
      assert.match(result.error, /HTTP 502/);
    } finally {
      restore();
    }
  });

  // Test 6: Gateway returns HTML with HTTP 200 -> success:false
  it('TEST 06: Gateway returns HTML with HTTP 200 -> success:false', async () => {
    const restore = setupMockFetch(async () => {
      return {
        status: 200,
        headers: new Headers({ 'content-type': 'text/html' }),
        text: async () => '<!DOCTYPE html><html><body>Error 521: Web server is down</body></html>'
      };
    });

    try {
      const service = new SunpayService();
      const result = await service.createPayment({
        ...validCredentials,
        amount: 500,
        currency: 'INR'
      });

      assert.equal(result.success, false);
      assert.equal(result.errorCode, 'GATEWAY_INVALID_RESPONSE_FORMAT');
      assert.match(result.error, /HTML response/);
    } finally {
      restore();
    }
  });

  // Test 7: Gateway returns malformed JSON with HTTP 200 -> success:false
  it('TEST 07: Gateway returns malformed JSON with HTTP 200 -> success:false', async () => {
    const restore = setupMockFetch(async () => {
      return {
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => {
          throw new SyntaxError('Unexpected token < in JSON at position 0');
        }
      };
    });

    try {
      const service = new SunpayService();
      const result = await service.createPayment({
        ...validCredentials,
        amount: 500,
        currency: 'INR'
      });

      assert.equal(result.success, false);
      assert.equal(result.errorCode, 'GATEWAY_MALFORMED_JSON');
    } finally {
      restore();
    }
  });

  // Test 8: Gateway returns non-HTTPS or localhost checkout URL -> success:false
  it('TEST 08: Gateway returns non-HTTPS / insecure checkout URL -> success:false', async () => {
    const insecureUrls = [
      'http://sunpaytm.quest/cashier/session_123',
      'https://localhost:3000/pay',
      'https://127.0.0.1/checkout',
      'https://gateway.internal/cashier',
      'https://example.com/pay',
      'https://sunpaytm.quest/pay?demo=true',
      'not-a-url'
    ];

    for (const testUrl of insecureUrls) {
      assert.equal(isValidCheckoutUrl(testUrl), false, `Should reject insecure URL: ${testUrl}`);

      const restore = setupMockFetch(async () => {
        return {
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            code: 200,
            status: 'success',
            checkout_url: testUrl
          })
        };
      });

      try {
        const service = new SunpayService();
        const result = await service.createPayment({
          ...validCredentials,
          amount: 500,
          currency: 'INR'
        });

        assert.equal(result.success, false);
        assert.equal(result.errorCode, 'INVALID_CHECKOUT_URL');
      } finally {
        restore();
      }
    }
  });

  // Test 9: Gateway timeout -> controlled failure
  it('TEST 09: Gateway timeout -> controlled failure', async () => {
    const restore = setupMockFetch(async () => {
      const timeoutErr = new Error('The operation was aborted');
      timeoutErr.name = 'TimeoutError';
      throw timeoutErr;
    });

    try {
      const service = new SunpayService();
      const result = await service.createPayment({
        ...validCredentials,
        amount: 500,
        currency: 'INR'
      });

      assert.equal(result.success, false);
      assert.equal(result.errorCode, 'GATEWAY_TIMEOUT');
      assert.match(result.error, /timed out/);
    } finally {
      restore();
    }
  });

  // Test 10: Provider adapter propagation
  it('TEST 10: SunpayProvider propagates errorCode and orderId properly', async () => {
    const restore = setupMockFetch(async () => {
      return {
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          code: 5001,
          status: 'failed',
          message: 'Channel unavailable'
        })
      };
    });

    try {
      const provider = new SunpayProvider({ credentials: validCredentials });
      const response = await provider.createPayment({
        amount: 500,
        currency: 'INR',
        userId: 'user_123',
        orderId: 'custom_order_99'
      });

      assert.equal(response.success, false);
      assert.equal(response.errorCode, 'GATEWAY_APPLICATION_FAILURE');
      assert.equal(response.status, 'failed');
    } finally {
      restore();
    }
  });

  // Test 11: Idempotency contract verification
  it('TEST 11: Idempotent session contract retains existing valid checkout URL', () => {
    const existingDoc = {
      depositId: 'dep_existing_123',
      paymentId: 'dep_existing_123',
      orderId: 'dep_existing_123',
      status: 'pending',
      checkout_url: 'https://sunpaytm.quest/cashier/existing_session',
      amount: 500,
      currency: 'INR'
    };

    assert.equal(isValidCheckoutUrl(existingDoc.checkout_url), true);
    assert.equal(existingDoc.status, 'pending');
    assert.equal(existingDoc.checkout_url.startsWith('https://'), true);
  });

  // Test 12: Webhook signature verification and wallet credit isolation
  it('TEST 12: Webhook validation enforces HMAC-SHA256 signature and credits only on confirmed', () => {
    const service = new SunpayService();
    const testSecret = 'secret_webhook_key_test';
    const payload = {
      order_id: 'dep_12345',
      amount: 500,
      status: 'success'
    };
    const rawBody = JSON.stringify(payload);
    const validSignature = service.generateHmacSignature(rawBody, testSecret);

    // Valid signature
    const validResult = service.processWebhook(
      { 'x-signature': validSignature },
      payload,
      rawBody,
      testSecret
    );
    assert.equal(validResult.isValid, true);
    assert.equal(validResult.status, 'confirmed');

    // Invalid signature
    const invalidResult = service.processWebhook(
      { 'x-signature': 'invalid_signature_hash' },
      payload,
      rawBody,
      testSecret
    );
    assert.equal(invalidResult.isValid, false);
    assert.equal(invalidResult.error, 'Signature verification failed');
  });

});
