/**
 * SODA Premium - bản tối ưu: chống lỗi JSON hỏng
 */

(function () {
  let obj = {};
  try {
    obj = JSON.parse(($response && $response.body) || '{}');
  } catch (e) {
    $done({});
    return;
  }
  if (!obj || typeof obj !== 'object') {
    obj = {};
  }

  obj.result = {
    products: [
      {
        managed: false,
        status: 'CANCELLED',
        startDate: 1673222400000,
        productId: 'com.snowcorp.soda.subscribe.oneyear',
        expireDate: 32662137600000
      }
    ],
    activated: true
  };

  $done({ body: JSON.stringify(obj) });
})();
