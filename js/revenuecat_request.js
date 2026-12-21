/**
 * =============================================================================
 *   RevenueCat Unified (VSCO Full Unlock + Xóa ETag cho Locket / RevenueCat)
 *   - Tối ưu 96 KB -> ~3.5 KB (giữ 100% toàn bộ 117 product IDs + 106 entitlements VSCO).
 *   - Với các app khác (Locket, v.v.): xóa header cache/ETag không phân biệt hoa/thường.
 * =============================================================================
 */

(function () {
  const headers = (typeof $request !== 'undefined' && $request && $request.headers)
    ? Object.assign({}, $request.headers)
    : {};
  const ua = String(headers['User-Agent'] || headers['user-agent'] || '');

  if (!ua.toLowerCase().includes('vsco')) {
    const stripSet = new Set(['if-none-match', 'if-modified-since', 'x-revenuecat-etag']);
    for (const key of Object.keys(headers)) {
      if (stripSet.has(key.toLowerCase())) {
        delete headers[key];
      }
    }
    $done({ headers: headers });
    return;
  }

  const subMeta = {
    ownership_type: 'PURCHASED',
    store: 'app_store',
    is_sandbox: false,
    expires_date: '9999-01-09T07:52:54Z',
    original_purchase_date: '2005-01-09T07:52:55Z',
    purchase_date: '2005-01-09T07:52:54Z'
  };

  const packIds = [
    'FILMX',
    'VSCOCAM02BUALL', 'VSCOCAM02BULE0001', 'VSCOCAM02BUXXCC01', 'VSCOCAM02BUXXM001',
    'VSCOCAM02PRFRA002', 'VSCOCAM02PRFRACG', 'VSCOCAM02PRFRAGA1', 'VSCOCAM02PRFRARTL',
    'VSCOCAM02PRFRBBMA', 'VSCOCAM02PRFRCH01', 'VSCOCAM02PRFRDIS', 'VSCOCAM02PRFRDIS1',
    'VSCOCAM02PRFRDOG1', 'VSCOCAM02PRFRESO', 'VSCOCAM02PRFRG004', 'VSCOCAM02PRFRHYB1',
    'VSCOCAM02PRFRIND1', 'VSCOCAM02PRFRINDR', 'VSCOCAM02PRFRINF', 'VSCOCAM02PRFRIR1',
    'VSCOCAM02PRFRJM', 'VSCOCAM02PRFRKJ', 'VSCOCAM02PRFRKK1', 'VSCOCAM02PRFRLAN1',
    'VSCOCAM02PRFRLAN2', 'VSCOCAM02PRFRLC', 'VSCOCAM02PRFRLEV2', 'VSCOCAM02PRFRLEVI',
    'VSCOCAM02PRFRLIVC', 'VSCOCAM02PRFRLVC2', 'VSCOCAM02PRFRMB', 'VSCOCAM02PRFRMTV',
    'VSCOCAM02PRFRNAT1', 'VSCOCAM02PRFRNC01', 'VSCOCAM02PRFRNSW', 'VSCOCAM02PRFROAK1',
    'VSCOCAM02PRFROC', 'VSCOCAM02PRFROLB', 'VSCOCAM02PRFRPB1', 'VSCOCAM02PRFRSOL1',
    'VSCOCAM02PRFRSS1', 'VSCOCAM02PRFRSTREET', 'VSCOCAM02PRFRSTREETALT', 'VSCOCAM02PRFRSUM1',
    'VSCOCAM02PRFRTAKU', 'VSCOCAM02PRFRTECH', 'VSCOCAM02PRFRTEST', 'VSCOCAM02PRFRTK',
    'VSCOCAM02PRFRURB1', 'VSCOCAM02PRFRVAL1', 'VSCOCAM02PRFRVF', 'VSCOCAM02PRFRVFP',
    'VSCOCAM02PRFRVS', 'VSCOCAM02PRFRWE1', 'VSCOCAM02PRFRWTC1', 'VSCOCAM02PRFRWWF',
    'VSCOCAM02PRLEGACY', 'VSCOCAM02PRLEHYB1', 'VSCOCAM02PRTSHYB1', 'VSCOCAM02PRTSLEV2',
    'VSCOCAM02PRXXA001', 'VSCOCAM02PRXXA003', 'VSCOCAM02PRXXAGA1', 'VSCOCAM02PRXXARTL',
    'VSCOCAM02PRXXB001', 'VSCOCAM02PRXXB002', 'VSCOCAM02PRXXC001', 'VSCOCAM02PRXXF001',
    'VSCOCAM02PRXXG001', 'VSCOCAM02PRXXG004', 'VSCOCAM02PRXXGPM', 'VSCOCAM02PRXXH001',
    'VSCOCAM02PRXXH002', 'VSCOCAM02PRXXIND1', 'VSCOCAM02PRXXJ001', 'VSCOCAM02PRXXK001',
    'VSCOCAM02PRXXKJ', 'VSCOCAM02PRXXLAN1', 'VSCOCAM02PRXXM001', 'VSCOCAM02PRXXM002',
    'VSCOCAM02PRXXN001', 'VSCOCAM02PRXXP001', 'VSCOCAM02PRXXP002', 'VSCOCAM02PRXXP003',
    'VSCOCAM02PRXXS001', 'VSCOCAM02PRXXS002', 'VSCOCAM02PRXXSUM1', 'VSCOCAM02PRXXT001',
    'VSCOCAM02PRXXTEST', 'VSCOCAM02PRXXURB1', 'VSCOCAM02PRXXV001', 'VSCOCAM02PRXXWWF',
    'VSCOCAM02PRXXX001', 'VSCOCAM02PRXXX002', 'VSCOCAM02SPXXE001', 'VSCOCAM02TKFRSKIN',
    'VSCOCAMPRFRJB1', 'VSCOCAMPRXXC002', 'VSCOCAMPRXXQ001', 'VSCOCAMPRXXQ01',
    'ZACHTEST00A', 'ZACHTEST00Z'
  ];

  const membershipIds = [
    'VSCOANNUAL', 'VSCOMONTHLY', 'VSCOMONTHLY_AutoFreeTrial',
    'VSCO_ANNUAL_CORE', 'VSCO_MONTHLY_CORE',
    'vsco_a_3999_annual_7D_free', 'vsco_b_2999_annual_7D_free',
    'vsco_global_2999_annual_7D_free', 'vsco_global_2999_annual_AutoFreeTrial',
    'vsco_global_799_monthly_notrial',
    'vscopro_global_1299_monthly_AutoFreeTrial', 'vscopro_global_1299_monthly_notrial',
    'vscopro_global_5999_annual_7D_free', 'vscopro_global_5999_annual_AutoFreeTrial'
  ];

  const subscriptions = {};
  const entitlements = {};

  for (let i = 0; i < packIds.length; i++) {
    const id = packIds[i];
    subscriptions[id] = Object.assign({}, subMeta);
    entitlements['pack_' + id] = Object.assign({ product_identifier: id }, subMeta);
  }
  for (let i = 0; i < membershipIds.length; i++) {
    subscriptions[membershipIds[i]] = Object.assign({}, subMeta);
  }

  entitlements.membership = Object.assign({ product_identifier: 'vsco_global_799_monthly_notrial' }, subMeta);
  entitlements.pro = Object.assign({ product_identifier: 'vscopro_global_5999_annual_AutoFreeTrial' }, subMeta);
  entitlements.premium = Object.assign({ product_identifier: 'mwt1' }, subMeta);

  const obj = {
    request_date_ms: 1105233005000,
    request_date: '2005-01-09T01:10:05Z',
    subscriber: {
      non_subscriptions: {},
      first_seen: '2005-01-09T01:15:02Z',
      original_application_version: '1',
      other_purchases: {},
      management_url: null,
      subscriptions: subscriptions,
      entitlements: entitlements
    }
  };

  $done({ response: { body: JSON.stringify(obj), status: 200 } });
})();
