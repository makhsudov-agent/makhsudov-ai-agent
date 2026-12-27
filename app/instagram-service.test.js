const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mediaProtocol = require('./media-protocol');
const {
  InstagramService, publicStatus, publicError, buildOAuthAuthorizeUrl, parseOAuthRedirect,
  oauthResultEnv, refreshResultEnv, shouldAutoRefresh,
  httpsUrl, publicHttpsUrl, isPrivateIp, safeMime, MAX_ARCHIVE_BYTES, MAX_ARCHIVE_TOTAL_BYTES,
} = require('./instagram-service');

function response(status, body, type = 'application/json', extraHeaders = {}) {
  const buffer = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name) => {
        const key = name.toLowerCase();
        if (key in extraHeaders) return extraHeaders[key];
        if (key === 'content-type') return type;
        if (key === 'content-length') return String(buffer.length);
        return null;
      },
    },
    text: async () => buffer.toString('utf8'),
    arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length),
    body: (async function* () {
      for (let offset = 0; offset < buffer.length; offset += 3) yield buffer.subarray(offset, Math.min(offset + 3, buffer.length));
    })(),
  };
}

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'instagram-service-'));
  try {
    const status = publicStatus({ INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_APP_SECRET: 'appsec', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123' });
    assert.strictEqual(status.configured, true);
    assert.strictEqual(status.hasToken, true);
    assert.strictEqual(status.hasAppSecret, true);
    assert.strictEqual(status.graphVersionValid, true);
    assert.strictEqual(JSON.stringify(status).includes('secret'), false, 'token status’da ko‘rinmasligi kerak');
    assert.strictEqual(JSON.stringify(status).includes('appsec'), false, 'appSecret status’da ko‘rinmasligi kerak');
    assert(status.unsupported.includes('direct_messages'));
    assert(status.unsupported.includes('instagram_calls'));
    assert(status.local.includes('messages:outbox:local'));
    assert(status.supported.includes('messages:private_reply'));
    assert.strictEqual(status.authMode, 'manual');
    assert.strictEqual(status.apiHost, 'graph.facebook.com');
    assert.strictEqual(status.oauthReady, false);
    assert.strictEqual(status.canRefresh, false);

    // OAuth rejimlari, host tanlash, token muddati va status maydonlari
    const igEnv = {
      INSTAGRAM_AUTH_MODE: 'instagram_login',
      INSTAGRAM_ACCESS_TOKEN: 'ig-token-xyz',
      INSTAGRAM_BUSINESS_ACCOUNT_ID: '1784',
      INSTAGRAM_APP_ID: '12345',
      INSTAGRAM_APP_SECRET: 'ig-secret-xyz',
      INSTAGRAM_OAUTH_REDIRECT_URI: 'https://app.example/instagram/callback',
      INSTAGRAM_GRAPH_VERSION: 'v22.0',
    };
    const igStatus = publicStatus(igEnv);
    assert.strictEqual(igStatus.authMode, 'instagram_login');
    assert.strictEqual(igStatus.apiHost, 'graph.instagram.com');
    assert.strictEqual(igStatus.oauthReady, true);
    assert.strictEqual(igStatus.canRefresh, true);
    assert.strictEqual(JSON.stringify(igStatus).includes('ig-token-xyz'), false);
    assert.strictEqual(JSON.stringify(igStatus).includes('ig-secret-xyz'), false);
    const uniEnv = {
      INSTAGRAM_AUTH_MODE: 'unified_login',
      INSTAGRAM_ACCESS_TOKEN: 'uni-token-xyz',
      INSTAGRAM_APP_ID: 'meta-app',
      INSTAGRAM_APP_SECRET: 'meta-secret-xyz',
      INSTAGRAM_OAUTH_REDIRECT_URI: 'https://app.example/instagram/callback',
      INSTAGRAM_CONFIG_ID: 'cfg-1',
      INSTAGRAM_CLIENT_BUSINESS_ID: 'biz-7',
      INSTAGRAM_SYSTEM_USER_ID: 'sys-9',
      INSTAGRAM_GRAPH_VERSION: 'v22.0',
    };
    const uniStatus = publicStatus(uniEnv);
    assert.strictEqual(uniStatus.apiHost, 'graph.facebook.com');
    assert.strictEqual(uniStatus.oauthReady, true);
    assert.strictEqual(uniStatus.canRefresh, true);
    assert.strictEqual(publicStatus({ ...uniEnv, INSTAGRAM_CONFIG_ID: '' }).oauthReady, false);
    assert.strictEqual(publicStatus({ ...uniEnv, INSTAGRAM_APP_SECRET: '' }).oauthReady, false);
    assert.strictEqual(publicStatus({ ...uniEnv, INSTAGRAM_OAUTH_REDIRECT_URI: 'http://app.example/cb' }).oauthReady, false);
    assert.strictEqual(publicStatus({ ...uniEnv, INSTAGRAM_OAUTH_SCOPES: 'bad$scope' }).oauthReady, false);
    assert.strictEqual(publicStatus({ ...uniEnv, INSTAGRAM_CLIENT_BUSINESS_ID: '' }).canRefresh, false);

    const hoursFromNow = (h) => new Date(Date.now() + h * 3600000).toISOString();
    const dueStatus = publicStatus({
      ...igEnv,
      INSTAGRAM_TOKEN_EXPIRES_AT: hoursFromNow(48),
      INSTAGRAM_TOKEN_UPDATED_AT: hoursFromNow(-36),
    });
    assert.strictEqual(dueStatus.tokenExpired, false);
    assert.strictEqual(dueStatus.tokenRefreshDue, true);
    assert.strictEqual(shouldAutoRefresh(dueStatus), true);
    assert.strictEqual(shouldAutoRefresh({ ...dueStatus, tokenUpdatedAt: hoursFromNow(-2) }), false, '24 soatdan yangi token qayta yangilanmasligi kerak');
    assert.strictEqual(shouldAutoRefresh({ ...dueStatus, tokenExpired: true }), false, 'muddati tugagan token avtomatik yangilanmaydi');
    assert.strictEqual(shouldAutoRefresh(publicStatus({
      INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123',
      INSTAGRAM_TOKEN_EXPIRES_AT: hoursFromNow(48), INSTAGRAM_TOKEN_UPDATED_AT: hoursFromNow(-36),
    })), false, 'manual rejimda avtomatik refresh bo‘lmaydi');
    const expiredStatus = publicStatus({ ...igEnv, INSTAGRAM_TOKEN_EXPIRES_AT: hoursFromNow(-1) });
    assert.strictEqual(expiredStatus.tokenExpired, true);
    assert.strictEqual(expiredStatus.tokenRefreshDue, false);

    // OAuth authorize URL va redirect parsing
    const igAuthUrl = new URL(buildOAuthAuthorizeUrl(igEnv, 'state-123'));
    assert.strictEqual(igAuthUrl.origin, 'https://www.instagram.com');
    assert.strictEqual(igAuthUrl.pathname, '/oauth/authorize');
    assert.strictEqual(igAuthUrl.searchParams.get('client_id'), '12345');
    assert.strictEqual(igAuthUrl.searchParams.get('redirect_uri'), 'https://app.example/instagram/callback');
    assert.strictEqual(igAuthUrl.searchParams.get('response_type'), 'code');
    assert.strictEqual(igAuthUrl.searchParams.get('state'), 'state-123');
    assert.deepStrictEqual(igAuthUrl.searchParams.get('scope').split(','), [
      'instagram_business_basic', 'instagram_business_manage_comments', 'instagram_business_content_publish',
      'instagram_business_manage_insights', 'instagram_business_manage_messages',
    ]);
    const customAuthUrl = new URL(buildOAuthAuthorizeUrl({ ...igEnv, INSTAGRAM_OAUTH_SCOPES: 'instagram_business_basic, instagram_business_manage_messages' }, 's'));
    assert.strictEqual(customAuthUrl.searchParams.get('scope'), 'instagram_business_basic,instagram_business_manage_messages');
    const uniAuthUrl = new URL(buildOAuthAuthorizeUrl(uniEnv, 'st-9'));
    assert.strictEqual(uniAuthUrl.origin, 'https://www.facebook.com');
    assert.strictEqual(uniAuthUrl.pathname, '/dialog/oauth');
    assert.strictEqual(uniAuthUrl.searchParams.get('client_id'), 'meta-app');
    assert.strictEqual(uniAuthUrl.searchParams.get('config_id'), 'cfg-1');
    assert.strictEqual(uniAuthUrl.searchParams.get('redirect_uri'), 'https://app.example/instagram/callback');
    assert.strictEqual(uniAuthUrl.searchParams.get('response_type'), 'code');
    assert.strictEqual(uniAuthUrl.searchParams.get('display'), 'popup');
    assert.strictEqual(uniAuthUrl.searchParams.get('prompt'), 'login');
    assert.strictEqual(uniAuthUrl.searchParams.get('state'), 'st-9');
    assert.strictEqual(uniAuthUrl.searchParams.has('scope'), false);
    assert.throws(() => buildOAuthAuthorizeUrl({ ...igEnv, INSTAGRAM_AUTH_MODE: 'manual' }, 's'), /OAuth/);
    assert.throws(() => buildOAuthAuthorizeUrl({ ...uniEnv, INSTAGRAM_CONFIG_ID: '' }, 's'), /Configuration ID/);
    assert.throws(() => buildOAuthAuthorizeUrl({ ...uniEnv, INSTAGRAM_APP_SECRET: '' }, 's'), /App Secret/);
    assert.throws(() => buildOAuthAuthorizeUrl({ ...igEnv, INSTAGRAM_OAUTH_REDIRECT_URI: 'http://app.example/cb' }, 's'), /HTTPS/);
    assert.throws(() => buildOAuthAuthorizeUrl({ ...igEnv, INSTAGRAM_APP_ID: 'bad id!' }, 's'), /App ID/);

    const redirect = 'https://app.example/instagram/callback';
    const goodRedirect = parseOAuthRedirect(redirect, `${redirect}/?code=AQD123%23_&state=abc`);
    assert.strictEqual(goodRedirect.matched, true);
    assert.strictEqual(goodRedirect.code, 'AQD123');
    assert.strictEqual(goodRedirect.state, 'abc');
    assert.strictEqual(parseOAuthRedirect(redirect, 'https://evil.example/instagram/callback?code=x').matched, false);
    assert.strictEqual(parseOAuthRedirect(redirect, 'https://app.example/other?code=x').matched, false);
    assert.strictEqual(parseOAuthRedirect(redirect, 'not a url').matched, false);
    const deniedRedirect = parseOAuthRedirect(redirect, `${redirect}?error=access_denied&error_description=User+denied&state=abc`);
    assert.strictEqual(deniedRedirect.error, 'access_denied');
    assert.strictEqual(deniedRedirect.errorDescription, 'User denied');
    assert.strictEqual(deniedRedirect.matched, true);

    // .env update xaritalari
    const oauthUpdates = oauthResultEnv({
      mode: 'unified_login', token: 'tok-1', accountId: 'ig-1',
      tokenExpiresAt: '2027-01-01T00:00:00.000Z', tokenUpdatedAt: '2026-12-01T00:00:00.000Z',
      clientBusinessId: 'biz-1', systemUserId: 'sys-1',
    });
    assert.deepStrictEqual(oauthUpdates, {
      INSTAGRAM_ACCESS_TOKEN: 'tok-1',
      INSTAGRAM_BUSINESS_ACCOUNT_ID: 'ig-1',
      INSTAGRAM_AUTH_MODE: 'unified_login',
      INSTAGRAM_TOKEN_EXPIRES_AT: '2027-01-01T00:00:00.000Z',
      INSTAGRAM_TOKEN_UPDATED_AT: '2026-12-01T00:00:00.000Z',
      INSTAGRAM_CLIENT_BUSINESS_ID: 'biz-1',
      INSTAGRAM_SYSTEM_USER_ID: 'sys-1',
    });
    const clearedOauth = oauthResultEnv({ mode: 'instagram_login', token: 'tok-2', tokenExpiresAt: '' });
    assert.strictEqual(clearedOauth.INSTAGRAM_TOKEN_EXPIRES_AT, '', 'eski expiry tozalanishi kerak');
    assert.strictEqual('INSTAGRAM_TOKEN_UPDATED_AT' in clearedOauth, false);
    assert.strictEqual('INSTAGRAM_SYSTEM_USER_ID' in clearedOauth, false);
    assert.deepStrictEqual(refreshResultEnv({ token: 'tok-3', tokenExpiresAt: '', tokenUpdatedAt: 'now' }), {
      INSTAGRAM_ACCESS_TOKEN: 'tok-3', INSTAGRAM_TOKEN_EXPIRES_AT: '', INSTAGRAM_TOKEN_UPDATED_AT: 'now',
    });

    // Xato matnlaridan token/secret/code/proof redaksiya qilinishi
    const redacted = publicError(new Error('x access_token=abc123 client_secret=sec999 appsecret_proof=proof777 Bearer headtok user=super-secret-val'), ['super-secret-val']);
    assert.strictEqual(redacted.includes('abc123'), false);
    assert.strictEqual(redacted.includes('sec999'), false);
    assert.strictEqual(redacted.includes('proof777'), false);
    assert.strictEqual(redacted.includes('headtok'), false);
    assert.strictEqual(redacted.includes('super-secret-val'), false);
    assert(redacted.includes('[redacted]'));

    // Noto'g'ri Graph versiyasi status()'ni yiqitmasligi kerak
    const badVer = publicStatus({ INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123', INSTAGRAM_GRAPH_VERSION: 'bad' });
    assert.strictEqual(badVer.configured, false);
    assert.strictEqual(badVer.graphVersionValid, false);
    assert(badVer.graphVersionError);

    assert.throws(() => httpsUrl('http://example.com/a.jpg'), /HTTPS/);
    assert.strictEqual(isPrivateIp('127.0.0.1'), true);
    assert.strictEqual(isPrivateIp('192.168.1.5'), true);
    assert.strictEqual(isPrivateIp('localhost'), true);
    assert.strictEqual(isPrivateIp('::1'), true);
    assert.strictEqual(isPrivateIp('cdn.example'), false);
    assert.throws(() => publicHttpsUrl('https://127.0.0.1/secret.jpg'), /lokal/);
    assert.throws(() => publicHttpsUrl('https://192.168.0.1/a.jpg'), /lokal/);
    assert.strictEqual(safeMime('video/mp4'), 'video/mp4');
    assert.throws(() => safeMime('image/svg+xml'), /format/);

    const failing = new InstagramService({
      dataDir: path.join(root, 'error'), env: { INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123' },
      fetchImpl: async () => response(400, { error: { message: 'Bearer secret access_token=secret' } }),
    });
    await assert.rejects(() => failing.profile(), (error) => {
      assert.strictEqual(error.message.includes('secret'), false);
      assert(error.message.includes('[redacted]'));
      return true;
    });

    let cdnLoads = 0;
    let pollCount = 0;
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      const target = String(url);
      calls.push({ target, init });
      if (target.includes('cdn.example/redirect-local')) {
        return response(302, '', 'text/plain', { location: 'https://127.0.0.1/internal.jpg' });
      }
      if (target.includes('cdn.example/photo.jpg') || target.includes('cdn.example/slide2.jpg') || target.includes('cdn.example/story1.jpg')) {
        cdnLoads += 1;
        return response(200, Buffer.from([255, 216, 255, 1, 2, 3]), 'image/jpeg');
      }
      if (target.includes('/v22.0/123?')) {
        return response(200, { id: '123', username: 'owner', name: 'Owner' });
      }
      if (target.includes('/v22.0/123/stories?')) {
        return response(200, { data: [{ id: 'st1', media_type: 'IMAGE', media_url: 'https://cdn.example/story1.jpg' }] });
      }
      if (target.includes('/v22.0/st1?')) {
        return response(200, { id: 'st1', media_type: 'IMAGE', media_url: 'https://cdn.example/story1.jpg' });
      }
      if (target.includes('/v22.0/123/insights?')) {
        if (target.includes('metric=reach')) return response(200, { data: [{ name: 'reach', period: 'day', values: [{ value: 420 }] }] });
        return response(200, { data: [{ name: 'views', period: 'day', total_value: { value: 980 } }] });
      }
      if (target.includes('/v22.0/m1/insights?')) {
        return response(200, { data: [{ name: 'reach', values: [{ value: 150 }] }, { name: 'saved', values: [{ value: 12 }] }] });
      }
      if (target.includes('/v22.0/m1?')) {
        return response(200, {
          id: 'm1', media_type: 'CAROUSEL_ALBUM', caption: 'Test',
          media_url: 'https://cdn.example/photo.jpg', permalink: 'https://instagram.com/p/m1/',
          children: { data: [{ id: 'ch1', media_type: 'IMAGE', media_url: 'https://cdn.example/photo.jpg' }, { id: 'ch2', media_type: 'IMAGE', media_url: 'https://cdn.example/slide2.jpg' }] },
        });
      }
      if (target.includes('/v22.0/m1/comments?')) {
        return response(200, {
          data: [{ id: 'c1', text: 'Birinchi comment', username: 'tester', hidden: false, replies: { data: [{ id: 'r1', text: 'Salom', username: 'owner' }] } }],
          paging: { cursors: { after: 'comments-next' } },
        });
      }
      if (target.includes('/v22.0/m1/comments') && init.method === 'POST') {
        return response(200, { id: 'new-comment' });
      }
      if (target.includes('/v22.0/c1/replies') && init.method === 'POST') {
        return response(200, { id: 'reply-1' });
      }
      if (target.includes('/v22.0/c1') && init.method === 'POST') {
        return response(200, { success: true });
      }
      if (target.includes('/v22.0/c1') && init.method === 'DELETE') {
        return response(200, { success: true });
      }
      if (target.includes('/v22.0/container-reel?') && target.includes('status_code')) {
        pollCount += 1;
        return response(200, { status_code: pollCount < 2 ? 'IN_PROGRESS' : 'FINISHED' });
      }
      if (target.includes('/v22.0/container-carousel?') && target.includes('status_code')) {
        return response(200, { status_code: 'FINISHED' });
      }
      if (target.includes('/v22.0/123/media?')) {
        return response(200, { data: [{ id: 'm1', media_type: 'IMAGE' }], paging: { next: 'next-cursor' } });
      }
      if (target.includes('/v22.0/123/media_publish')) {
        return response(200, { id: 'published-1' });
      }
      if (target.includes('/v22.0/123/media') && init.method === 'POST') {
        const body = JSON.parse(init.body);
        if (body.media_type === 'REELS') return response(200, { id: 'container-reel' });
        if (body.media_type === 'CAROUSEL') return response(200, { id: 'container-carousel' });
        return response(200, { id: 'container-1' });
      }
      throw new Error(`Unexpected request: ${target}`);
    };

    const service = new InstagramService({
      dataDir: path.join(root, 'data'),
      env: { INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123' },
      fetchImpl,
      sleepImpl: async () => {},
    });

    const verified = await service.verify();
    assert.strictEqual(verified.profile.username, 'owner');
    const listed = await service.listMedia({ limit: 5 });
    assert.strictEqual(listed.data.length, 1);
    assert.strictEqual(listed.paging.next, 'next-cursor');
    const stories = await service.listStories();
    assert.strictEqual(stories.data.length, 1);
    const archivedStory = await service.archiveStory('st1');
    assert.strictEqual(archivedStory.mediaType, 'STORY');

    const accInsights = await service.accountInsights({ period: 'day' });
    assert(accInsights.metrics.some((m) => m.name === 'reach' && m.value === 420));
    assert(accInsights.metrics.some((m) => m.name === 'views' && m.value === 980));
    const medInsights = await service.mediaInsights('m1');
    assert(medInsights.metrics.some((m) => m.name === 'saved' && m.value === 12));

    const commentPage = await service.commentsPage('m1');
    assert.strictEqual(commentPage.items[0].id, 'c1');
    assert.strictEqual(commentPage.items[0].replies.data[0].id, 'r1');
    assert.strictEqual(commentPage.nextCursor, 'comments-next');
    await service.commentsPage('m1', { after: 'comments-next' });
    assert(calls.some((call) => call.target.includes('after=comments-next')));
    await service.comment('m1', 'Yangi comment');
    await service.replyComment('c1', 'Javob');
    await service.hideComment('c1', true);
    await service.deleteComment('c1');
    const newCommentCall = calls.find((call) => call.target.includes('/v22.0/m1/comments') && call.init.method === 'POST');
    const replyCall = calls.find((call) => call.target.includes('/v22.0/c1/replies'));
    assert.strictEqual(JSON.parse(newCommentCall.init.body).message, 'Yangi comment');
    assert.strictEqual(JSON.parse(replyCall.init.body).message, 'Javob');
    assert(calls.some((call) => call.target.includes('/v22.0/c1') && call.init.method === 'POST' && JSON.parse(call.init.body).hide === true));
    assert(calls.some((call) => call.target.includes('/v22.0/c1') && call.init.method === 'DELETE'));

    // Carousel slide archiving + SSRF redirect rejection
    const slideArchived = await service.archiveMedia('m1', { childId: 'ch2' });
    assert.strictEqual(slideArchived.parentId, 'm1');
    assert.strictEqual(slideArchived.id, 'ch2');
    await assert.rejects(() => service.archiveRemote({ id: 'ssrf', url: 'https://cdn.example/redirect-local' }), /lokal/);

    // Parallel arxiv yozuvlari bir-birini yo'qotmasligi kerak
    const beforeParallel = service.archiveList().length;
    await Promise.all([
      service.archiveRemote({ id: 'p1', url: 'https://cdn.example/photo.jpg', name: 'p1' }),
      service.archiveRemote({ id: 'p2', url: 'https://cdn.example/photo.jpg', name: 'p2' }),
      service.archiveRemote({ id: 'p3', url: 'https://cdn.example/photo.jpg', name: 'p3' }),
    ]);
    assert.strictEqual(service.archiveList().length, beforeParallel + 3);

    const loadsBefore = cdnLoads;
    const archived = await service.archiveMedia('m1');
    assert.strictEqual(archived.mime, 'image/jpeg');
    assert.strictEqual(archived.url, `igmedia://m/${archived.key}`);
    assert.strictEqual(service.cached(archived.key).size, archived.size);
    assert.strictEqual(service.cached('0'.repeat(32)), null, 'boshqa kesh kaliti ochilmasligi kerak');
    await service.archiveMedia('m1');
    assert.strictEqual(cdnLoads, loadsBefore + 1, 'qayta arxivlash CDN’dan yana yuklamasligi kerak');

    const reopened = new InstagramService({
      dataDir: service.dataDir,
      env: { INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123' },
      fetchImpl: async () => { throw new Error('Qayta ochishda tarmoq so‘rov bo‘lmasligi kerak'); },
    });
    assert.strictEqual(reopened.cached(archived.key).size, archived.size);
    const streamed = await mediaProtocol.respond({
      url: `igmedia://m/${archived.key}`, method: 'GET', headers: { get: () => null },
    }, service.dataDir, { allowKey: (key) => key === archived.key });
    assert.strictEqual(streamed.status, 200);
    assert.strictEqual(streamed.headers.get('content-type'), 'image/jpeg');
    assert.strictEqual((await streamed.arrayBuffer()).byteLength, archived.size);
    const denied = mediaProtocol.respond({
      url: `igmedia://m/${'0'.repeat(32)}`, method: 'GET', headers: { get: () => null },
    }, service.dataDir, { allowKey: () => false });
    assert.strictEqual(denied.status, 404, 'igmedia faqat archive kalitlarini ochishi kerak');

    const deleted = await service.deleteArchive(archived.key);
    assert.strictEqual(deleted.deleted, true);
    assert.strictEqual(service.cached(archived.key), null);
    await assert.rejects(() => service.deleteArchive('0'.repeat(32)), /topilmadi/);

    // Publishing: IMAGE, REELS (with polling!), CAROUSEL, and reject unknown
    const published = await service.publish({ type: 'IMAGE', url: 'https://cdn.example/photo.jpg', caption: 'Salom' });
    assert.strictEqual(published.published.id, 'published-1');
    const reelPublished = await service.publish({ type: 'REELS', url: 'https://cdn.example/reel.mp4', caption: 'Reel', shareToFeed: true, pollIntervalMs: 0 });
    assert.strictEqual(reelPublished.published.id, 'published-1');
    assert(pollCount >= 2, 'REELS status_code FINISHED bo‘lguncha kutishi kerak');
    const carouselPublished = await service.publish({
      type: 'CAROUSEL',
      caption: 'Slides',
      items: [{ type: 'IMAGE', url: 'https://cdn.example/a.jpg' }, { type: 'IMAGE', url: 'https://cdn.example/b.jpg' }],
      pollIntervalMs: 0,
    });
    assert.strictEqual(carouselPublished.children.length, 2);
    assert.strictEqual(calls.some((call) => String(call.init.headers?.authorization || '').includes('secret') && call.target.includes('cdn.example')), false);
    await assert.rejects(() => service.publish({ type: 'INVALID', url: 'https://cdn.example/photo.jpg' }), /IMAGE, VIDEO, REELS, STORIES yoki CAROUSEL/);

    const tooBig = new InstagramService({
      dataDir: path.join(root, 'big'),
      env: { INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123' },
      fetchImpl: async () => response(200, Buffer.alloc(16), 'image/jpeg'),
    });
    tooBig.fetch = async () => ({
      ok: true, status: 200,
      headers: { get: (name) => name.toLowerCase() === 'content-length' ? String(MAX_ARCHIVE_BYTES + 1) : 'image/jpeg' },
      arrayBuffer: async () => new ArrayBuffer(0), text: async () => '',
    });
    await assert.rejects(() => tooBig.archiveRemote({ id: 'big', url: 'https://cdn.example/big.jpg' }), /500 MB/);

    const capacityDir = path.join(root, 'capacity');
    fs.mkdirSync(path.join(capacityDir, 'instagram'), { recursive: true });
    fs.writeFileSync(path.join(capacityDir, 'instagram', 'archive.json'), JSON.stringify([{
      id: 'old', key: 'a'.repeat(32), size: MAX_ARCHIVE_TOTAL_BYTES, mime: 'image/jpeg', name: 'old.jpg',
    }]));
    const capacity = new InstagramService({
      dataDir: capacityDir,
      env: { INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123' },
      fetchImpl: async () => response(200, Buffer.from([1]), 'image/jpeg'),
    });
    await assert.rejects(() => capacity.archiveRemote({ id: 'new', url: 'https://cdn.example/new.jpg' }), /2 GB/);

    // ===== OAuth: Instagram Business Login (code almashinuvi) =====
    const igOauthCalls = [];
    const igOauthService = new InstagramService({
      dataDir: path.join(root, 'oauth-ig'),
      env: { ...igEnv, INSTAGRAM_AUTH_MODE: 'instagram_login' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(String(url));
        igOauthCalls.push({ u, init });
        if (u.href === 'https://api.instagram.com/oauth/access_token' && init.method === 'POST') {
          return response(200, { data: [{ access_token: 'short-ig-token', user_id: '1784', permissions: 'instagram_business_basic' }] });
        }
        if (u.origin === 'https://graph.instagram.com' && u.pathname === '/access_token') {
          return response(200, { access_token: 'long-ig-token', token_type: 'bearer', expires_in: 5184000 });
        }
        if (u.origin === 'https://graph.instagram.com' && u.pathname === '/v22.0/me') {
          return response(200, { user_id: '1784', username: 'studio' });
        }
        throw new Error(`Unexpected OAuth request: ${u.href}`);
      },
    });
    const igExchanged = await igOauthService.exchangeOAuthCode('ig-code-1');
    assert.strictEqual(igExchanged.mode, 'instagram_login');
    assert.strictEqual(igExchanged.token, 'long-ig-token');
    assert.strictEqual(igExchanged.accountId, '1784');
    assert.strictEqual(igExchanged.username, 'studio');
    assert.strictEqual(igExchanged.expiresIn, 5184000);
    assert(Number.isFinite(Date.parse(igExchanged.tokenExpiresAt)));
    assert(Number.isFinite(Date.parse(igExchanged.tokenUpdatedAt)));
    assert.deepStrictEqual(igExchanged.accounts, [{ id: '1784', username: 'studio' }]);
    assert.strictEqual(igOauthCalls.length, 3);
    const shortCall = igOauthCalls[0];
    assert.strictEqual(shortCall.u.href, 'https://api.instagram.com/oauth/access_token');
    assert.strictEqual(shortCall.init.method, 'POST');
    assert.strictEqual(shortCall.init.headers['content-type'], 'application/x-www-form-urlencoded');
    const shortBody = new URLSearchParams(shortCall.init.body);
    assert.strictEqual(shortBody.get('client_id'), '12345');
    assert.strictEqual(shortBody.get('client_secret'), 'ig-secret-xyz');
    assert.strictEqual(shortBody.get('grant_type'), 'authorization_code');
    assert.strictEqual(shortBody.get('redirect_uri'), 'https://app.example/instagram/callback');
    assert.strictEqual(shortBody.get('code'), 'ig-code-1');
    const longCall = igOauthCalls[1];
    assert.strictEqual(longCall.u.pathname, '/access_token');
    assert.strictEqual(longCall.u.searchParams.get('grant_type'), 'ig_exchange_token');
    assert.strictEqual(longCall.u.searchParams.get('client_secret'), 'ig-secret-xyz');
    assert.strictEqual(longCall.u.searchParams.get('access_token'), 'short-ig-token');
    const meCall = igOauthCalls[2];
    assert.strictEqual(meCall.u.pathname, '/v22.0/me');
    assert.strictEqual(meCall.u.searchParams.get('fields'), 'user_id,username');
    assert.strictEqual(meCall.u.searchParams.get('access_token'), 'long-ig-token');
    assert.strictEqual(meCall.u.searchParams.has('client_secret'), false);

    // OAuth xatolarida code/secret/token ko'rinmasligi kerak
    const oauthFailService = new InstagramService({
      dataDir: path.join(root, 'oauth-fail'),
      env: { ...igEnv, INSTAGRAM_AUTH_MODE: 'instagram_login' },
      fetchImpl: async () => response(400, { error_message: 'bad ig-code-secret ig-secret-xyz short-ig-secret' }),
    });
    await assert.rejects(() => oauthFailService.exchangeOAuthCode('ig-code-secret'), (error) => {
      assert.strictEqual(error.message.includes('ig-code-secret'), false);
      assert.strictEqual(error.message.includes('ig-secret-xyz'), false);
      return true;
    });

    // ===== OAuth: Unified Login (Facebook Login for Business) =====
    const uniCalls = [];
    const uniOauthService = new InstagramService({
      dataDir: path.join(root, 'oauth-uni'),
      env: { ...uniEnv, INSTAGRAM_BUSINESS_ACCOUNT_ID: 'ig-2' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(String(url));
        uniCalls.push({ u, init });
        if (u.origin === 'https://graph.facebook.com' && u.pathname === '/v22.0/oauth/access_token') {
          return response(200, { access_token: 'EAAB-uni-token', token_type: 'bearer', expires_in: 5184000 });
        }
        if (u.pathname === '/v22.0/me') {
          return response(200, { id: 'sys-9', client_business_id: 'biz-7' });
        }
        if (u.pathname === '/v22.0/me/assigned_instagram_accounts') {
          return response(200, { data: [{ id: 'ig-1', username: 'one' }, { id: 'ig-2', username: 'two' }] });
        }
        throw new Error(`Unexpected Unified OAuth request: ${u.href}`);
      },
    });
    const uniExchanged = await uniOauthService.exchangeOAuthCode('uni-code-1');
    assert.strictEqual(uniExchanged.mode, 'unified_login');
    assert.strictEqual(uniExchanged.token, 'EAAB-uni-token');
    assert.strictEqual(uniExchanged.accountId, 'ig-2');
    assert.strictEqual(uniExchanged.username, 'two');
    assert.strictEqual(uniExchanged.clientBusinessId, 'biz-7');
    assert.strictEqual(uniExchanged.systemUserId, 'sys-9');
    assert.strictEqual(uniExchanged.accounts.length, 2);
    assert.strictEqual(uniCalls.length, 3);
    const uniTokenCall = uniCalls[0];
    assert.strictEqual(uniTokenCall.u.searchParams.get('client_id'), 'meta-app');
    assert.strictEqual(uniTokenCall.u.searchParams.get('client_secret'), 'meta-secret-xyz');
    assert.strictEqual(uniTokenCall.u.searchParams.get('redirect_uri'), 'https://app.example/instagram/callback');
    assert.strictEqual(uniTokenCall.u.searchParams.get('code'), 'uni-code-1');
    const uniMeCall = uniCalls[1];
    assert.strictEqual(uniMeCall.u.searchParams.get('fields'), 'client_business_id,id');
    assert.strictEqual(uniMeCall.u.searchParams.get('access_token'), 'EAAB-uni-token');
    const uniAccountsCall = uniCalls[2];
    assert.strictEqual(uniAccountsCall.u.pathname, '/v22.0/me/assigned_instagram_accounts');
    assert.strictEqual(uniAccountsCall.u.searchParams.get('fields'), 'id,username');
    assert.strictEqual(uniAccountsCall.u.searchParams.get('access_token'), 'EAAB-uni-token');

    const emptyUniService = new InstagramService({
      dataDir: path.join(root, 'oauth-uni-empty'),
      env: uniEnv,
      fetchImpl: async (url) => {
        const u = new URL(String(url));
        if (u.pathname === '/v22.0/oauth/access_token') return response(200, { access_token: 'EAAB-token' });
        if (u.pathname === '/v22.0/me') return response(200, { id: 'sys-9', client_business_id: 'biz-7' });
        if (u.pathname === '/v22.0/me/assigned_instagram_accounts') return response(200, { data: [] });
        throw new Error(`Unexpected: ${u.href}`);
      },
    });
    await assert.rejects(() => emptyUniService.exchangeOAuthCode('c'), /Instagram Professional akkaunt topilmadi/);

    // ===== Token refresh =====
    const igRefreshCalls = [];
    const igRefreshService = new InstagramService({
      dataDir: path.join(root, 'refresh-ig'),
      env: { ...igEnv, INSTAGRAM_ACCESS_TOKEN: 'long-ig-token' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(String(url));
        igRefreshCalls.push({ u, init });
        if (u.origin === 'https://graph.instagram.com' && u.pathname === '/refresh_access_token') {
          return response(200, { access_token: 'refreshed-ig-token', token_type: 'bearer', expires_in: 5184000 });
        }
        throw new Error(`Unexpected refresh request: ${u.href}`);
      },
    });
    const igRefreshed = await igRefreshService.refreshAccessToken();
    assert.strictEqual(igRefreshed.mode, 'instagram_login');
    assert.strictEqual(igRefreshed.token, 'refreshed-ig-token');
    assert.strictEqual(igRefreshed.expiresIn, 5184000);
    assert(Number.isFinite(Date.parse(igRefreshed.tokenExpiresAt)));
    assert.strictEqual(igRefreshCalls.length, 1);
    assert.strictEqual(igRefreshCalls[0].u.origin, 'https://graph.instagram.com');
    assert.strictEqual(igRefreshCalls[0].u.pathname, '/refresh_access_token');
    assert.strictEqual(igRefreshCalls[0].u.searchParams.get('grant_type'), 'ig_refresh_token');
    assert.strictEqual(igRefreshCalls[0].u.searchParams.get('access_token'), 'long-ig-token');

    const uniRefreshCalls = [];
    const uniRefreshService = new InstagramService({
      dataDir: path.join(root, 'refresh-uni'),
      env: { ...uniEnv, INSTAGRAM_ACCESS_TOKEN: 'EAAB-uni-token' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(String(url));
        uniRefreshCalls.push({ u, init });
        if (u.origin === 'https://graph.facebook.com' && u.pathname === '/v22.0/biz-7/system_user_access_tokens') {
          // Meta hujjatlaridagi javob misoli: faqat access_token (expires_in bo'lmasligi mumkin)
          return response(200, { access_token: 'EAAB-refreshed-token' });
        }
        throw new Error(`Unexpected unified refresh request: ${u.href}`);
      },
    });
    const beforeUniRefresh = Date.now();
    const uniRefreshed = await uniRefreshService.refreshAccessToken();
    assert.strictEqual(uniRefreshed.mode, 'unified_login');
    assert.strictEqual(uniRefreshed.token, 'EAAB-refreshed-token');
    assert.strictEqual(uniRefreshed.expiresIn, 60 * 24 * 60 * 60, 'expires_in bo‘lmasa 60 kunlik muddat olinadi');
    const uniExpiresMs = Date.parse(uniRefreshed.tokenExpiresAt);
    assert(Number.isFinite(uniExpiresMs));
    const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;
    assert(uniExpiresMs >= beforeUniRefresh + sixtyDaysMs - 5000, 'muddat 60 kundan kam bo‘lmasligi kerak');
    assert(uniExpiresMs <= Date.now() + sixtyDaysMs + 5000);
    assert.strictEqual(uniRefreshCalls.length, 1);
    const uniRefreshCall = uniRefreshCalls[0];
    assert.strictEqual(uniRefreshCall.init.method, 'POST');
    assert.strictEqual(uniRefreshCall.u.searchParams.has('fetch_only'), false, 'fetch_only=true o‘qish rejimi; yangilashda yuborilmaydi');
    assert.strictEqual(uniRefreshCall.u.searchParams.get('set_token_expires_in_60_days'), 'true');
    assert.strictEqual(uniRefreshCall.u.searchParams.get('system_user_id'), 'sys-9');
    assert.strictEqual(uniRefreshCall.u.searchParams.get('access_token'), 'EAAB-uni-token');
    const expectedProof = crypto.createHmac('sha256', 'meta-secret-xyz').update('EAAB-uni-token').digest('hex');
    assert.strictEqual(uniRefreshCall.u.searchParams.get('appsecret_proof'), expectedProof);

    const uniRefreshNoToken = new InstagramService({
      dataDir: path.join(root, 'refresh-uni-empty'),
      env: { ...uniEnv, INSTAGRAM_ACCESS_TOKEN: 'EAAB-uni-token' },
      fetchImpl: async () => response(200, { expires_in: 5184000 }),
    });
    await assert.rejects(() => uniRefreshNoToken.refreshAccessToken(), /access_token yo‘q/);

    const manualRefresh = new InstagramService({
      dataDir: path.join(root, 'refresh-manual'),
      env: { INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123' },
      fetchImpl: async () => { throw new Error('Manual refresh tarmoqqa chiqmasligi kerak'); },
    });
    await assert.rejects(() => manualRefresh.refreshAccessToken(), /OAuth/);

    // Refresh xatosida token va proof redaksiya qilinishi
    const uniRefreshFail = new InstagramService({
      dataDir: path.join(root, 'refresh-fail'),
      env: { ...uniEnv, INSTAGRAM_ACCESS_TOKEN: 'EAAB-uni-secret-token' },
      fetchImpl: async (url) => {
        const u = new URL(String(url));
        return response(400, {
          error: { message: `bad token EAAB-uni-secret-token proof ${u.searchParams.get('appsecret_proof')} secret meta-secret-xyz` },
        });
      },
    });
    await assert.rejects(() => uniRefreshFail.refreshAccessToken(), (error) => {
      assert.strictEqual(error.message.includes('EAAB-uni-secret-token'), false);
      assert.strictEqual(error.message.includes('meta-secret-xyz'), false);
      assert.strictEqual(error.message.includes(expectedProof), false);
      return true;
    });

    // ===== Private Reply va lokal xabar arxivi =====
    const messageCalls = [];
    const messageService = new InstagramService({
      dataDir: path.join(root, 'messages'),
      env: { INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(String(url));
        messageCalls.push({ u, init });
        if (u.pathname === '/v22.0/123/messages' && init.method === 'POST') {
          const id = `mid-${messageCalls.length}`;
          return response(200, { message_id: id, recipient_id: 'recip-1' });
        }
        throw new Error(`Unexpected message request: ${u.href}`);
      },
    });
    const firstReply = await messageService.privateReply('comment-1', 'Salom, DM ga yozdim', { mediaId: 'media-1' });
    assert.strictEqual(firstReply.messageId, 'mid-1');
    assert.strictEqual(firstReply.recipientId, 'recip-1');
    assert.strictEqual(firstReply.item.commentId, 'comment-1');
    assert.strictEqual(firstReply.item.mediaId, 'media-1');
    assert.strictEqual(firstReply.item.text, 'Salom, DM ga yozdim');
    assert.strictEqual(messageCalls.length, 1);
    assert.strictEqual(messageCalls[0].init.method, 'POST');
    assert.strictEqual(messageCalls[0].u.pathname, '/v22.0/123/messages');
    assert.deepStrictEqual(JSON.parse(messageCalls[0].init.body), {
      recipient: { comment_id: 'comment-1' },
      message: { text: 'Salom, DM ga yozdim' },
    });
    await assert.rejects(() => messageService.privateReply('comment-1', 'Ikkinchi javob'), /allaqachon/);
    assert.strictEqual(messageCalls.length, 1, 'takroriy private reply API ga yuborilmasligi kerak');
    await assert.rejects(() => messageService.privateReply('comment-2', '   '), /matni/);
    await assert.rejects(() => messageService.privateReply('bad id!', 'Matn'), /Comment ID/);
    const longReply = await messageService.privateReply('comment-2', 'x'.repeat(1200));
    assert.strictEqual(longReply.item.text.length, 1000);
    assert.strictEqual(longReply.item.mediaId, '');
    const archiveRows = messageService.messageArchive();
    assert.strictEqual(archiveRows.length, 2);
    assert.strictEqual(archiveRows[0].commentId, 'comment-2', 'arxiv eng yangisi birinchi bo‘lishi kerak');
    assert.deepStrictEqual(messageService.messages(), archiveRows, 'messages() alias mos bo‘lishi kerak');
    assert.deepStrictEqual(Object.keys(archiveRows[0]).sort(), ['commentId', 'id', 'mediaId', 'recipientId', 'sentAt', 'text']);
    const reopenedMessages = new InstagramService({
      dataDir: path.join(root, 'messages'),
      env: { INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123' },
      fetchImpl: async () => { throw new Error('Arxivni o‘qish tarmoqqa chiqmasligi kerak'); },
    });
    assert.strictEqual(reopenedMessages.messageArchive().length, 2);
    assert.strictEqual(reopenedMessages.messageArchive()[1].messageId, undefined);
    assert.strictEqual(reopenedMessages.messageArchive()[1].id, 'mid-1');
    await assert.rejects(() => reopenedMessages.privateReply('comment-1', 'Yana'), /allaqachon/);
    console.log('instagram-service: OK');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
