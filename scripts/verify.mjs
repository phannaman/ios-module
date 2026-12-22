#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function walkFiles(dir, extFilter) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === '.git' || entry.name === 'node_modules') continue;
            out.push(...walkFiles(full, extFilter));
        } else if (!extFilter || extFilter.some((ext) => entry.name.endsWith(ext))) {
            out.push(full);
        }
    }
    return out;
}

function readUtf8(filePath) {
    const buf = fs.readFileSync(filePath);
    assert.ok(
        !(buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf),
        `UTF-8 BOM detected in ${path.relative(ROOT, filePath)}`
    );
    return buf.toString('utf8');
}

function runScriptInVm(relPath, sandboxOverrides = {}) {
    const fullPath = path.join(ROOT, relPath);
    const code = readUtf8(fullPath);
    let donePayload;
    let doneCount = 0;

    const sandbox = {
        console,
        JSON,
        Object,
        Array,
        String,
        Number,
        Boolean,
        Date,
        Math,
        RegExp,
        Error,
        TypeError,
        WeakSet,
        Set,
        Map,
        URL,
        URLSearchParams,
        encodeURIComponent,
        decodeURIComponent,
        parseInt,
        parseFloat,
        isNaN,
        isFinite,
        setTimeout: (fn) => {
            try { fn(); } catch (_) {}
            return 1;
        },
        clearTimeout: () => {},
        $request: {
            url: 'https://example.com/',
            method: 'GET',
            headers: {},
            body: '',
        },
        $response: {
            status: 200,
            headers: {},
            body: '{}',
        },
        $argument: '',
        $environment: { 'surge-version': '5.0.0' },
        $persistentStore: {
            _store: {},
            read(k) { return this._store[k] ?? null; },
            write(v, k) { this._store[k] = v; return true; },
        },
        $prefs: {
            _store: {},
            valueForKey(k) { return this._store[k] ?? null; },
            setValueForKey(v, k) { this._store[k] = v; return true; },
        },
        $httpClient: {
            get(_opts, cb) { cb('mock disabled', { status: 500 }, '{}'); },
            post(_opts, cb) { cb('mock disabled', { status: 500 }, '{}'); },
        },
        $notification: { post() {} },
        $done: (val) => {
            doneCount++;
            donePayload = val;
        },
        ...sandboxOverrides,
    };

    const ctx = vm.createContext(sandbox);
    const script = new vm.Script(code, { filename: relPath });
    script.runInContext(ctx);
    return { ctx, donePayload, doneCount, sandbox };
}

function globToRegex(hostPattern) {
    const escaped = hostPattern
        .trim()
        .replace(/^-\s*/, '')
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`, 'i');
}

function sampleHostFromRegex(rawHost) {
    return rawHost
        .replace(/\[[^\]]+\][+*?]?/g, 'api')
        .replace(/\.\*/g, 'api')
        .replace(/\.\+/g, 'api')
        .replace(/\\w\+/g, 'api')
        .replace(/\\w\*/g, 'api')
        .replace(/\?/g, '')
        .replace(/\\/g, '')
        .replace(/^\.+/, 'sub.');
}

function extractHostsFromPattern(pattern) {
    let base = pattern.replace(/^\^?https\??:\\?\/\\?\//i, '').replace(/\\\./g, '.').replace(/\$$/, '');
    let results = [base];
    for (let iter = 0; iter < 6; iter++) {
        const next = [];
        let changed = false;
        for (const item of results) {
            const inner = item.match(/\(([^()]+)\)(\??)/);
            if (!inner) {
                next.push(item);
                continue;
            }
            changed = true;
            const body = inner[1].startsWith('?:') ? inner[1].slice(2) : inner[1];
            const alts = body.split('|');
            if (inner[2] === '?' && !alts.includes('')) alts.push('');
            for (const alt of alts) {
                next.push(item.slice(0, inner.index) + alt + item.slice(inner.index + inner[0].length));
            }
        }
        results = next;
        if (!changed) break;
    }
    return results.map((item) => {
        const slashIdx = item.search(/\\?\//);
        const hostOnly = slashIdx !== -1 ? item.slice(0, slashIdx) : item;
        return hostOnly.replace(/:\d+$/, '');
    });
}

function parseIniSections(content) {
    const sections = {};
    let current = '_root';
    sections[current] = [];
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#') || line.startsWith('//') || line.startsWith(';')) continue;
        const secMatch = line.match(/^\[([^\]]+)\]$/);
        if (secMatch) {
            current = secMatch[1];
            if (!sections[current]) sections[current] = [];
            continue;
        }
        sections[current].push(line);
    }
    return sections;
}

// 1. JS syntax checks
console.log('1. Checking JS syntax & encoding...');
const jsFiles = walkFiles(path.join(ROOT, 'js'), ['.js']);
assert.ok(jsFiles.length >= 15, `Expected >= 15 JS files, got ${jsFiles.length}`);
for (const file of jsFiles) {
    readUtf8(file);
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
}
console.log(`   PASS: ${jsFiles.length} JS files syntax & UTF-8 No-BOM OK.`);

// 2. Lint .conf & .sgmodule files
console.log('2. Linting .conf & .sgmodule files...');
const ruleFiles = [
    path.join(ROOT, 'All_In_One.conf'),
    path.join(ROOT, 'All_In_One.sgmodule'),
    ...walkFiles(path.join(ROOT, 'modules'), ['.sgmodule']),
];

for (const file of ruleFiles) {
    const rel = path.relative(ROOT, file);
    const content = readUtf8(file);
    const sections = parseIniSections(content);

    // Header Rewrite must not use Surge `http-request ` prefix
    for (const line of sections['Header Rewrite'] || []) {
        assert.ok(
            !/^\s*http-(request|response)\s+/i.test(line),
            `${rel}: invalid Surge prefix in [Header Rewrite]: ${line}`
        );
    }

    // .conf must not use %APPEND%
    if (rel.endsWith('.conf')) {
        assert.ok(!content.includes('%APPEND%'), `${rel}: must not contain %APPEND%`);
    }

    // argument= in [Script] must not contain unescaped commas that break Shadowrocket KV splitting
    for (const line of sections['Script'] || []) {
        const argMatch = line.match(/(?:^|,)\s*argument=(?:"([^"]*)"|([^,]*))/);
        if (argMatch) {
            const val = argMatch[1] ?? argMatch[2] ?? '';
            assert.ok(!val.includes(','), `${rel}: [Script] argument contains comma -> ${val}`);
        }
        if (line.startsWith('Locket_Badge')) {
            assert.ok(
                /requires-body\s*=\s*(true|1)\b/i.test(line),
                `${rel}: Locket_Badge must set requires-body=true`
            );
        }
    }

    // Hostname <-> MITM check
    const mitmLines = sections['MITM'] || [];
    const hostnameLine = mitmLines.find((l) => /^hostname\s*=/i.test(l));
    if (hostnameLine) {
        const mitmHosts = hostnameLine
            .replace(/^hostname\s*=\s*%APPEND%\s*/i, '')
            .replace(/^hostname\s*=\s*/i, '')
            .split(',')
            .map((h) => h.trim())
            .filter(Boolean)
            .map(globToRegex);

        const activePatterns = [
            ...(sections['URL Rewrite'] || []),
            ...(sections['Header Rewrite'] || []),
            ...(sections['Script'] || []),
        ];

        for (const line of activePatterns) {
            const patMatch = line.match(/pattern\s*=\s*([^,\s]+)/) || line.match(/^(\^https?:[^\s]+)/);
            if (!patMatch) continue;
            const hosts = extractHostsFromPattern(patMatch[1]);
            for (const rawHost of hosts) {
                if (/[\[\]()*+?\\]/.test(rawHost)) {
                    const sample = sampleHostFromRegex(rawHost);
                    const matched = mitmHosts.some((rx) => rx.test(sample));
                    assert.ok(matched, `${rel}: MITM missing wildcard host covering ${sample} (from ${patMatch[1]})`);
                } else if (rawHost.includes('.')) {
                    const matched = mitmHosts.some((rx) => rx.test(rawHost));
                    assert.ok(matched, `${rel}: MITM missing host ${rawHost} (from ${line})`);
                }
            }
        }
    }
}

// Specific invariants on All_In_One & Spotify & _headers
const allConf = readUtf8(path.join(ROOT, 'All_In_One.conf'));
const allSg = readUtf8(path.join(ROOT, 'All_In_One.sgmodule'));
for (const [label, txt] of [['All_In_One.conf', allConf], ['All_In_One.sgmodule', allSg]]) {
    assert.ok(/^Camera360\s*=/im.test(txt), `${label}: missing Camera360 script`);
    assert.ok(/^Soda\s*=/im.test(txt), `${label}: missing SODA script`);
    assert.ok(txt.includes('*.camera360.com'), `${label}: missing *.camera360.com MITM`);
    assert.ok(txt.includes('purchase-soda-api.snow.me'), `${label}: missing purchase-soda-api.snow.me MITM`);
    assert.ok(txt.includes('ios-module.pages.dev'), `${label}: must use ios-module.pages.dev`);
    assert.ok(!/^iOS_Location_Spoofer\s*=/m.test(txt), `${label}: iOS_Location_Spoofer must stay commented by default`);
    // Ensure gs-loc*.apple.com is not in active hostname= line
    const hostActive = (parseIniSections(txt)['MITM'] || []).find((l) => /^hostname\s*=/i.test(l)) || '';
    assert.ok(!hostActive.includes('gs-loc*.apple.com'), `${label}: gs-loc*.apple.com must not be active when spoofer is commented`);
    assert.ok(hostActive.includes('sub.store'), `${label}: sub.store must remain in active MITM`);
}

const headersContent = readUtf8(path.join(ROOT, '_headers'));
assert.ok(!headersContent.includes('/modules/*.sgmodule'), '_headers should not duplicate /*.sgmodule and /modules/*.sgmodule');
console.log(`   PASS: ${ruleFiles.length} rule files & _headers OK.`);

// 3. VM unit tests for every script
console.log('3. Running Shadowrocket VM unit tests...');

function assertEmptyDone(val, msg) {
    assert.ok(val && typeof val === 'object', `${msg}: expected object`);
    assert.equal(JSON.stringify(val), '{}', msg);
}

// 3a. locketgold.js
{
    const sampleBody = JSON.stringify({
        request_date: '2024-01-01T00:00:00Z',
        subscriber: {
            original_app_user_id: 'uid_orig_123',
            first_seen: '2022-05-01T00:00:00Z',
            entitlements: {},
            subscriptions: {},
        },
    });
    const rLocket = runScriptInVm('js/locket/locketgold.js', {
        $request: { url: 'https://api.revenuecat.com/v1/subscribers/uid_orig_123', headers: { 'User-Agent': 'Locket/2.0' } },
        $response: { status: 200, headers: {}, body: sampleBody },
    });
    const parsedLocket = JSON.parse(rLocket.donePayload.body);
    assert.equal(parsedLocket.subscriber.original_app_user_id, 'uid_orig_123');
    assert.equal(parsedLocket.subscriber.first_seen, '2022-05-01T00:00:00Z');
    assert.ok(parsedLocket.subscriber.entitlements.Gold, 'locketgold must grant Gold entitlement');
    assert.notEqual(parsedLocket.request_date, '2024-01-01T00:00:00Z', 'request_date should be dynamic');

    const rVsco = runScriptInVm('js/locket/locketgold.js', {
        $request: { url: 'https://api.revenuecat.com/v1/subscribers/vsco_user', headers: { 'User-Agent': 'VSCO/390 CFNetwork/1400' } },
        $response: { status: 200, headers: {}, body: sampleBody },
    });
    assert.ok(rVsco.donePayload, 'VSCO UA should return cleanly');

    const rErr = runScriptInVm('js/locket/locketgold.js', {
        $request: { url: 'https://api.revenuecat.com/v1/subscribers/uid', headers: { 'User-Agent': 'Locket/2.0' } },
        $response: { status: 500, headers: {}, body: sampleBody },
    });
    assertEmptyDone(rErr.donePayload, 'locketgold must bypass on HTTP 500');

    const rBad = runScriptInVm('js/locket/locketgold.js', {
        $request: { url: 'https://api.revenuecat.com/v1/subscribers/uid', headers: { 'User-Agent': 'Locket/2.0' } },
        $response: { status: 200, headers: {}, body: 'not-json' },
    });
    assertEmptyDone(rBad.donePayload, 'locketgold must bypass on corrupt JSON');
}

// 3b. locket_remote.js
{
    const remoteSample = JSON.stringify({
        state: 'NO_CHANGE',
        entries: {
            existing_custom_flag: 'keep_me',
            future_new_locket_feature_enabled: 'false',
            future_vip_unlock: '0',
            some_ads_enabled: 'false',
            firebase_telemetry_enabled: 'false',
            subscribe_gold_button_enabled: 'false',
            emergency_kill_switch_enabled: 'false',
            overlay_items: JSON.stringify([
                {
                    section: 'Holiday Special',
                    items: [
                        {
                            overlay_id: 'caption:holiday_test',
                            startDate: '2025-12-01',
                            endDate: '2025-12-31',
                            dailyStartHour: 8,
                            dailyEndHour: 20,
                        },
                    ],
                },
            ]),
        },
    });
    const rLocket = runScriptInVm('js/locket/locket_remote.js', {
        $request: {
            url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/641029076083/namespaces/firebase:fetch',
            headers: { 'X-Ios-Bundle-Identifier': 'com.locket.Locket', 'User-Agent': 'Locket/2.0' },
        },
        $response: { status: 200, headers: {}, body: remoteSample },
    });
    const out = JSON.parse(rLocket.donePayload.body);
    assert.equal(out.state, 'UPDATE');
    assert.equal(out.entries.existing_custom_flag, 'keep_me');
    assert.ok(Object.keys(out.entries).length >= 221, `Expected >=221 remote entries, got ${Object.keys(out.entries).length}`);
    assert.equal(out.entries.future_new_locket_feature_enabled, 'true', 'unlockAllGated must enable unseen *_enabled keys');
    assert.equal(out.entries.future_vip_unlock, 'true', 'unlockAllGated must enable unseen *_unlock keys');
    assert.equal(out.entries.some_ads_enabled, 'false', 'unlockAllGated must NEVER enable ads keys');
    assert.equal(out.entries.firebase_telemetry_enabled, 'false', 'unlockAllGated must NEVER enable telemetry keys');
    assert.equal(out.entries.subscribe_gold_button_enabled, 'false', 'unlockAllGated must NEVER enable subscribe_gold_button');
    assert.equal(out.entries.emergency_kill_switch_enabled, 'false', 'unlockAllGated must NEVER enable kill_switch');

    const rewindCfg = JSON.parse(out.entries.widget_rewind_monthly_schedule);
    assert.equal(rewindCfg.opens_hours_before_month_turn, 0);
    assert.ok(rewindCfg.closes_hours_after_month_turn >= 48 && rewindCfg.closes_hours_after_month_turn <= 744, 'Monthly Rewind schedule must cover current day');

    const parsedOverlays = JSON.parse(out.entries.overlay_items);
    const allOverlayItems = parsedOverlays.flatMap((sec) => Array.isArray(sec.items) ? sec.items : []);
    assert.ok(allOverlayItems.some((i) => i.overlay_id === 'caption:holiday_test'), 'Server holiday sections must be preserved');
    for (const item of allOverlayItems) {
        for (const df of ['startDate', 'endDate', 'startAt', 'endAt', 'dailyStartHour', 'dailyEndHour']) {
            assert.equal(Object.prototype.hasOwnProperty.call(item, df), false, `Caption ${item.overlay_id} must not expire (${df})`);
        }
    }

    const rOther = runScriptInVm('js/locket/locket_remote.js', {
        $request: {
            url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/999999999999/namespaces/firebase:fetch',
            headers: { 'X-Ios-Bundle-Identifier': 'com.other.App', 'User-Agent': 'OtherApp/1.0' },
        },
        $response: { status: 200, headers: {}, body: JSON.stringify({ state: 'UPDATE', entries: { foo: 'bar' } }) },
    });
    assertEmptyDone(rOther.donePayload, 'locket_remote must ignore non-Locket Firebase apps');

    const rHttpErr = runScriptInVm('js/locket/locket_remote.js', {
        $request: {
            url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/641029076083/namespaces/firebase:fetch',
            headers: { 'X-Ios-Bundle-Identifier': 'com.locket.Locket' },
        },
        $response: { status: 403, headers: {}, body: JSON.stringify({ error: { code: 403 } }) },
    });
    assertEmptyDone(rHttpErr.donePayload, 'locket_remote must bypass HTTP >= 400');
}

// 3c. locket_profile.js
{
    const rSelf = runScriptInVm('js/locket/locket_profile.js', {
        $request: { url: 'https://api.locketcamera.com/fetchUserV2', headers: {} },
        $response: {
            status: 200,
            headers: {},
            body: JSON.stringify({ result: { data: { uid: 'u1', username: 'alice' } } }),
        },
    });
    const selfOut = JSON.parse(rSelf.donePayload.body);
    assert.equal(selfOut.result.data.is_gold, true);

    const rFriends = runScriptInVm('js/locket/locket_profile.js', {
        $request: { url: 'https://api.locketcamera.com/getFriendsV2', headers: {} },
        $response: {
            status: 200,
            headers: {},
            body: JSON.stringify({ result: { data: [{ uid: 'f1', is_gold: false }] } }),
        },
    });
    const friendsOut = JSON.parse(rFriends.donePayload.body);
    assert.equal(friendsOut.result.data[0].is_gold, false, 'Friend list must NOT be tagged is_gold: true');

    const rErr = runScriptInVm('js/locket/locket_profile.js', {
        $request: { url: 'https://api.locketcamera.com/fetchUserV2', headers: {} },
        $response: { status: 200, headers: {}, body: JSON.stringify({ error: { status: 'NOT_FOUND', uid: 'err1' } }) },
    });
    assertEmptyDone(rErr.donePayload, 'Error payload must not get badge injected');

    const rBadgeOnly = runScriptInVm('js/locket/locket_profile.js', {
        $request: {
            url: 'https://api.locketcamera.com/changeProfileInfo',
            method: 'POST',
            headers: {},
            body: JSON.stringify({ data: { badge: 'locket_gold' } }),
        },
        $response: undefined,
    });
    assert.ok(rBadgeOnly.donePayload.response && rBadgeOnly.donePayload.response.status === 200, 'Pure badge change should mock 200');

    const rNameChange = runScriptInVm('js/locket/locket_profile.js', {
        $request: {
            url: 'https://api.locketcamera.com/changeProfileInfo',
            method: 'POST',
            headers: {},
            body: JSON.stringify({ data: { first_name: 'New', last_name: 'Name', badge: 'locket_gold' } }),
        },
        $response: undefined,
    });
    assertEmptyDone(rNameChange.donePayload, 'Real name change must pass through to server');
}

// 3d. locket_ai.js
{
    const rAiDefault = runScriptInVm('js/locket/locket_ai.js', {
        Uint8Array,
        ArrayBuffer,
        $request: { url: 'https://api.locketcamera.com/postMomentV2', method: 'POST', headers: {}, body: '{}' },
        $response: undefined,
    });
    assertEmptyDone(rAiDefault.donePayload, 'locket_ai should be clean no-op when unconfigured');

    const fakeJpeg = new Uint8Array(128);
    fakeJpeg[0] = 0xff; fakeJpeg[1] = 0xd8; fakeJpeg[2] = 0xff; fakeJpeg[3] = 0xe0;
    const fakePngOut = new Uint8Array(256);
    fakePngOut.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);

    let postedOpts = null;
    const rFirebasePut = runScriptInVm('js/locket/locket_ai.js', {
        Uint8Array,
        ArrayBuffer,
        $argument: 'url=https://ai.example.workers.dev/process&token=vis1.9999999999.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&style=y2k_photobooth',
        $request: {
            url: 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/test.jpeg?uploadType=resumable&upload_id=abc',
            method: 'PUT',
            headers: {
                'Content-Type': 'application/octet-stream',
                'X-Goog-Upload-Command': 'upload, finalize',
                'Content-Length': '128',
                'Authorization': 'Bearer secret_firebase_jwt',
            },
            body: fakeJpeg,
        },
        $httpClient: {
            post(opts, cb) {
                postedOpts = opts;
                cb(null, { status: 200, headers: { 'Content-Type': 'image/png' } }, fakePngOut);
            },
        },
        $response: undefined,
    });
    assert.ok(postedOpts && !postedOpts.headers.Authorization, 'locket_ai must never forward Firebase Authorization to Worker');
    assert.equal(postedOpts.headers['Content-Type'], 'image/jpeg', 'locket_ai must detect JPEG magic bytes from octet-stream');
    assert.ok(postedOpts.headers['X-Visitor-Token'], 'locket_ai must send X-Visitor-Token for 3-part visitor token');
    assert.equal(postedOpts.headers['X-AI-Fast'], '1', 'locket_ai must send X-AI-Fast: 1 for mobile speed mode');
    assert.ok(postedOpts.url.includes('fast=1'), 'locket_ai must append fast=1 query param');
    assert.equal(rFirebasePut.donePayload.body.byteLength, 256);
    assert.equal(rFirebasePut.donePayload.headers['Content-Length'], '256');

    // Retry with same upload_id must bypass AI immediately (prevent 5-minute NSURLSession retry loop)
    let retryPostCalls = 0;
    const rRetrySkip = runScriptInVm('js/locket/locket_ai.js', {
        Uint8Array,
        ArrayBuffer,
        $persistentStore: rFirebasePut.sandbox.$persistentStore,
        $argument: 'url=https://ai.example.workers.dev/process&token=vis1.9999999999.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&style=y2k_photobooth',
        $request: {
            url: 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/test.jpeg?uploadType=resumable&upload_id=abc',
            method: 'PUT',
            headers: {
                'Content-Type': 'application/octet-stream',
                'X-Goog-Upload-Command': 'upload, finalize',
                'Content-Length': '128',
            },
            body: fakeJpeg,
        },
        $httpClient: {
            post(_opts, cb) {
                retryPostCalls++;
                cb(null, { status: 200, headers: { 'Content-Type': 'image/png' } }, fakePngOut);
            },
        },
        $response: undefined,
    });
    assert.equal(retryPostCalls, 0, 'locket_ai must NOT re-call Worker AI on duplicate upload_id retry');
    assertEmptyDone(rRetrySkip.donePayload, 'Duplicate upload_id retry must pass through cleanly');

    const rStartSkip = runScriptInVm('js/locket/locket_ai.js', {
        Uint8Array,
        ArrayBuffer,
        $argument: 'url=https://ai.example.workers.dev/process&token=abc&style=anime_ghibli',
        $request: {
            url: 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/test.jpeg?uploadType=resumable',
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Goog-Upload-Command': 'start' },
            body: JSON.stringify({ contentType: 'image/jpeg' }),
        },
        $response: undefined,
    });
    assertEmptyDone(rStartSkip.donePayload, 'locket_ai must skip Firebase resumable start metadata POST');

    const rFailFallback = runScriptInVm('js/locket/locket_ai.js', {
        Uint8Array,
        ArrayBuffer,
        $argument: 'url=https://ai.example.workers.dev/process&token=abc&style=anime_ghibli',
        $request: {
            url: 'https://firebasestorage.googleapis.com/v0/b/locket-filters/o/filter_inputs%2Fu1%2F1.jpeg',
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream', 'X-Goog-Upload-Command': 'upload, finalize' },
            body: fakeJpeg,
        },
        $httpClient: {
            post(_opts, cb) {
                cb(null, { status: 503, headers: {} }, new Uint8Array(0));
            },
        },
        $response: undefined,
    });
    assertEmptyDone(rFailFallback.donePayload, 'locket_ai must fall back to original photo ($done({})) on 503');

    // Standalone EXIF/GPS scrub test: SOI + APP1("Exif..GPS_10.7_106.6") + SOF0 + SOS + EOI
    const app1Payload = Buffer.from('Exif\0\0GPS_LAT_10.7769_LON_106.7009_iPhone18', 'ascii');
    const app1Seg = Buffer.concat([
        Buffer.from([0xff, 0xe1]),
        Buffer.from([(app1Payload.length + 2) >> 8, (app1Payload.length + 2) & 0xff]),
        app1Payload,
    ]);
    const comPayload = Buffer.from('SECRET_CAMERA_COMMENT', 'ascii');
    const comSeg = Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from([(comPayload.length + 2) >> 8, (comPayload.length + 2) & 0xff]),
        comPayload,
    ]);
    const sofSeg = Buffer.from([0xff, 0xc0, 0x00, 0x04, 0x08, 0x01]);
    const sosAndScan = Buffer.from([0xff, 0xda, 0x00, 0x03, 0x00, 0x11, 0x22, 0x33, 0xff, 0xd9]);
    const jpegWithExif = new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xd8]), app1Seg, comSeg, sofSeg, sosAndScan]));

    const rScrubOnly = runScriptInVm('js/locket/locket_ai.js', {
        Uint8Array,
        ArrayBuffer,
        $argument: 'scrub=1',
        $request: {
            url: 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/photo_private.jpeg?uploadType=resumable',
            method: 'PUT',
            headers: {
                'Content-Type': 'application/octet-stream',
                'X-Goog-Upload-Command': 'upload, finalize',
                'Content-Length': String(jpegWithExif.byteLength),
            },
            body: jpegWithExif,
        },
        $response: undefined,
    });
    assert.ok(rScrubOnly.donePayload.body instanceof Uint8Array, 'scrub=1 must return Uint8Array body even without AI url');
    const scrubbedBuf = Buffer.from(rScrubOnly.donePayload.body);
    assert.equal(scrubbedBuf[0], 0xff);
    assert.equal(scrubbedBuf[1], 0xd8, 'Scrubbed JPEG must start with SOI FF D8');
    assert.equal(scrubbedBuf[scrubbedBuf.length - 2], 0xff);
    assert.equal(scrubbedBuf[scrubbedBuf.length - 1], 0xd9, 'Scrubbed JPEG must end with EOI FF D9');
    assert.ok(!scrubbedBuf.toString('ascii').includes('GPS_LAT_10.7769'), 'Scrubbed JPEG must strip APP1 GPS metadata');
    assert.ok(!scrubbedBuf.toString('ascii').includes('SECRET_CAMERA_COMMENT'), 'Scrubbed JPEG must strip COM comment');
    assert.ok(scrubbedBuf.includes(sosAndScan), 'Scrubbed JPEG must preserve SOS + entropy stream verbatim');
    assert.equal(rScrubOnly.donePayload.headers['Content-Length'], String(scrubbedBuf.length));

    // Truncated JPEG must fallback safely ($done({}))
    const badJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x05, 0x00, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47]);
    const rBadScrub = runScriptInVm('js/locket/locket_ai.js', {
        Uint8Array,
        ArrayBuffer,
        $argument: 'scrub=1',
        $request: {
            url: 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/bad.jpeg?uploadType=resumable',
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream', 'X-Goog-Upload-Command': 'upload, finalize' },
            body: badJpeg,
        },
        $response: undefined,
    });
    assertEmptyDone(rBadScrub.donePayload, 'Truncated JPEG must fail safe to original ($done({}))');

    // Orientation preservation + GPS strip (APP1 TIFF BE Orientation=6 + trailing GPS string)
    const oriApp1Body = Buffer.from([
        0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
        0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
        0x00, 0x01,
        0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x06, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00,
        ...Buffer.from('GPS_SECRET_COORD', 'ascii'),
    ]);
    const oriApp1Seg = Buffer.concat([
        Buffer.from([0xff, 0xe1, (oriApp1Body.length + 2) >> 8, (oriApp1Body.length + 2) & 0xff]),
        oriApp1Body,
    ]);
    const jpegWithOri = new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xd8]), oriApp1Seg, sofSeg, sosAndScan]));
    const rOriScrub = runScriptInVm('js/locket/locket_ai.js', {
        Uint8Array,
        ArrayBuffer,
        $argument: 'scrub=1',
        $request: {
            url: 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/portrait.jpeg?uploadType=resumable',
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream', 'X-Goog-Upload-Command': 'upload, finalize' },
            body: jpegWithOri,
        },
        $response: undefined,
    });
    const oriOut = Buffer.from(rOriScrub.donePayload.body);
    assert.ok(!oriOut.toString('ascii').includes('GPS_SECRET_COORD'), 'Orientation APP1 must strip trailing GPS data');
    const app1Idx = oriOut.indexOf(Buffer.from([0xff, 0xe1]));
    assert.ok(app1Idx > 0, 'Minimal Orientation APP1 must be preserved for portrait photos');
    const app1SegLen = (oriOut[app1Idx + 2] << 8) | oriOut[app1Idx + 3];
    assert.equal(app1SegLen, 34, 'Minimal Orientation APP1 segment length must equal 34 bytes');
    assert.equal(oriOut[app1Idx + 29], 6, 'Preserved Orientation value must equal 6');
}

// 3e. revenuecat_request.js
{
    const rVsco = runScriptInVm('js/revenuecat_request.js', {
        $request: { url: 'https://api.revenuecat.com/v1/subscribers/vsco_1', headers: { 'User-Agent': 'VSCO/400' } },
        $response: undefined,
    });
    const vscoBody = JSON.parse(rVsco.donePayload.response.body);
    assert.equal(Object.keys(vscoBody.subscriber.subscriptions).length, 117, 'Expected all 117 VSCO subscriptions');
    assert.equal(Object.keys(vscoBody.subscriber.entitlements).length, 106, 'Expected all 106 VSCO entitlements');

    const rNonVsco = runScriptInVm('js/revenuecat_request.js', {
        $request: {
            url: 'https://api.revenuecat.com/v1/subscribers/other',
            headers: { 'User-Agent': 'Locket/2.0', 'If-None-Match': '"etag"', 'X-RevenueCat-ETag': 'abc' },
        },
        $response: undefined,
    });
    assert.ok(rNonVsco.donePayload.headers);
    assert.equal(rNonVsco.donePayload.headers['If-None-Match'], undefined);
    assert.equal(rNonVsco.donePayload.headers['X-RevenueCat-ETag'], undefined);
}

// 3f. youtube.response.js (check De.decodeParams + decodeArgument via run + defaults)
{
    const ytCode = readUtf8(path.join(ROOT, 'js/youtube.response.js'));
    assert.match(ytCode, /lyricLang:\s*"vi"/, 'youtube.response.js default lyricLang must be vi');
    assert.match(ytCode, /captionLang:\s*"vi"/, 'youtube.response.js default captionLang must be vi');
    const rYt = runScriptInVm('js/youtube.response.js', {
        Uint8Array,
        ArrayBuffer,
        $argument: 'lyricLang=vi&captionLang=vi&blockUpload=true&blockImmersive=true&debug=false',
        $request: { url: 'https://youtubei.googleapis.com/youtubei/v1/browse', headers: {} },
        $response: { status: 200, headers: {}, bodyBytes: new Uint8Array(0), body: '' },
    });
    assert.ok(rYt.doneCount >= 1 || rYt.donePayload !== undefined, 'youtube.response.js must execute cleanly without $argument JSON.parse crash');
}

// 3g. iTunes.js
{
    const rEmpty = runScriptInVm('js/iTunes.js', {
        $request: { url: 'https://buy.itunes.apple.com/verifyReceipt', headers: {} },
        $response: { status: 200, headers: {}, body: '' },
    });
    assertEmptyDone(rEmpty.donePayload, 'iTunes.js must bypass empty body cleanly');

    const rGood = runScriptInVm('js/iTunes.js', {
        $request: { url: 'https://buy.itunes.apple.com/verifyReceipt', headers: { 'User-Agent': 'Locket/1.0' } },
        $response: { status: 200, headers: {}, body: JSON.stringify({ receipt: { bundle_id: 'com.goodnotesapp.x', in_app: [] }, status: 0 }) },
    });
    const out = JSON.parse(rGood.donePayload.body);
    assert.equal(out.status, 0);
    assert.ok(Array.isArray(out.receipt.in_app) && out.receipt.in_app.length > 0, 'iTunes.js must inject receipt for known app');
}

// 3h. MeiTuXiuXiu.js
{
    const rMeitu = runScriptInVm('js/MeiTuXiuXiu.js', {
        $request: { url: 'https://api.xiuxiu.meitu.com/v1/h5/vip/user_detail.json', headers: {} },
        $response: { status: 200, headers: {}, body: JSON.stringify({ data: { is_expire: 1, sub_type: 0, screen_name: 'test' } }) },
    });
    const out = JSON.parse(rMeitu.donePayload.body);
    assert.equal(out.data.is_expire, 0);
    assert.equal(out.data.sub_type, 8);
    assert.equal(out.data.old_vip_type, 4);
    assert.equal(out.data.screen_name, 'VIP');
    assert.equal(out.data.invalid_time, 1893430861);

    const rShow = runScriptInVm('js/MeiTuXiuXiu.js', {
        $request: { url: 'https://api.xiuxiu.meitu.com/v1/user/show.json', headers: {} },
        $response: { status: 200, headers: {}, body: JSON.stringify({ data: { vip_type: 0, free_trial: 0, screen_name: 'user' } }) },
    });
    const showOut = JSON.parse(rShow.donePayload.body);
    assert.equal(showOut.data.vip_type, 1);
    assert.equal(showOut.data.free_trial, 1);
}

// 3i. nhaccuatui.js
{
    const rNct = runScriptInVm('js/nhaccuatui.js', {
        $request: { url: 'https://graph.nhaccuatui.com/v3/users/info', headers: {} },
        $response: {
            status: 200,
            headers: {},
            body: JSON.stringify({ data: { is_vip: false, is_vip_expired: true, vip_expire_date: 0 } }),
        },
    });
    const out = JSON.parse(rNct.donePayload.body);
    assert.equal(out.data.is_vip, true);
    assert.equal(out.data.is_vip_expired, false, 'nhaccuatui.js must set is_vip_expired to false');
}

// 3j. Soda.js
{
    const rSoda = runScriptInVm('js/Soda.js', {
        $request: { url: 'https://purchase-soda-api.snow.me/v1/purchase/subscription/subscriber/status', headers: {} },
        $response: { status: 200, headers: {}, body: JSON.stringify({ result: {} }) },
    });
    const out = JSON.parse(rSoda.donePayload.body);
    assert.equal(out.result.activated, true);
    assert.equal(out.result.products[0].status, 'ACTIVE');
}

// 3k. Duolingo.js
{
    const rDuo = runScriptInVm('js/Duolingo.js', {
        $request: { url: 'https://ios-api-2.duolingo.com/2023-05-22/users/123', headers: {} },
        $response: {
            status: 200,
            headers: {},
            body: JSON.stringify({ id: 123, super: false, subscription: null, features: null }),
        },
    });
    const out = JSON.parse(rDuo.donePayload.body);
    assert.equal(out.super, true);
    assert.equal(out.subscription.is_active, true);
    assert.equal(out.subscription.plan, 'super');
    assert.equal(out.features.super, true);
}

console.log('   PASS: All Shadowrocket VM harness unit tests succeeded.');
console.log('ALL ios-module checks PASSED!');
