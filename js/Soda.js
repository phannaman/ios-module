/**
 * SODA Premium - Fixed ACTIVE status & JSON guard
 */

(function () {
  if (typeof $response === 'undefined' || !$response || typeof $response.body !== 'string' || !$response.body.trim()) {
    $done({});
    return;
  }

  let obj;
  try {
    obj = JSON.parse($response.body);
  } catch (e) {
    $done({});
    return;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    $done({});
    return;
  }

  obj.result = {
    products: [
      {
        managed: true,
        status: 'ACTIVE',
        startDate: 1673222400000,
        productId: 'com.snowcorp.soda.subscribe.oneyear',
        expireDate: 32662137600000
      }
    ],
    activated: true
  };

  $done({ body: JSON.stringify(obj) });
})();
