/*************************************
 * Camera360-Selfie Editor
 * Tác giả gốc: duyvinh09 (bản tối ưu: chống lỗi JSON hỏng)
 *************************************/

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

  const reqUrl = String(($request && $request.url) || '');
  const vip1 = '/api/order/purchase';
  const vip2 = '/api/iap/check-receipt';
  const ad = '/operational-positions';

  if (reqUrl.indexOf(vip1) !== -1) {
    obj.data = {
      originalTransactionId: '490001464780901',
      errorCode: 0,
      purchaseTime: 1105228800,
      isTrialPeriod: 1,
      expireTime: 4071600000,
      sandbox: 0
    };
  }

  if (reqUrl.indexOf(vip2) !== -1) {
    obj.data = {
      sandbox: 0,
      purchaseTime: 1105228800,
      isTrialPeriod: 1,
      originalTransactionId: '490001464780901',
      appleExpireTime: 4071600000,
      productId: 'vip_yearly_3daysfree',
      appleVip: 1,
      expireTime: 4071600000,
      giftVip: 1,
      operationVip: 1,
      errorCode: 0
    };
  }

  if (reqUrl.indexOf(ad) !== -1) {
    obj.Boot = [];
  }

  $done({ body: JSON.stringify(obj) });
})();
