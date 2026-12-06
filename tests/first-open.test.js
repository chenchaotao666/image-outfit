const test = require('node:test');
const assert = require('node:assert/strict');
const documents = require('../miniprogram/shared/account-document');

test('closet opens independently and navigation reuses only recently synced records for the same owner', async t => {
  const api = require('../miniprogram/shared/account-api');
  const storage = new Map(), requests = [];
  let owner = 'closet-owner', definition, simultaneous = 0, peak = 0;
  global.Page = page => { definition = page; };
  global.wx = {
    getStorageSync: key => structuredClone(storage.get(key)),
    setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
    getWindowInfo: () => ({ statusBarHeight: 44 }),
    pageScrollTo() {}
  };
  t.after(() => { delete global.Page; delete global.wx; });
  t.mock.method(api, 'session', async () => ({ userId: owner }));
  t.mock.method(api, 'cachedUser', () => owner);
  t.mock.method(api, 'call', async (path, method, value, userId) => {
    if (path==='/wardrobe/rewards')return {code:'test',balance:0};
    requests.push([path, userId]);
    peak = Math.max(peak, ++simultaneous);
    await new Promise(resolve => setImmediate(resolve));
    simultaneous--;
    return { revision: 1, value: { owner: userId } };
  });
  const path = require.resolve('../miniprogram/packages/wardrobe/pages/manager/index');
  delete require.cache[path];
  require(path);
  delete require.cache[path];
  const page = { ...definition, options: {}, data: structuredClone(definition.data),
    setData(values) { Object.assign(this.data, values); } };
  page.data.tab='closet';
  await page.loadAccount();
  assert.equal(page.data.accountReady, true, page.data.accountError);
  assert.deepEqual(requests, [['/data/wardrobe', owner]]);
  await page.switchTab({ detail: { tab: 'inspiration' } });
  assert.equal(requests.length, 1);
  await page.switchTab({ detail: { tab: 'mine' } });
  assert.deepEqual(requests.slice(1), [['/data/bangda', owner]]);
  await documents.openWorkspace('bangda', 'wardrobe');
  assert.equal(requests.length, 2);
  owner = 'other-owner';
  await Promise.all([documents.openWorkspace('bangda', 'wardrobe'), documents.openWorkspace('wardrobe')]);
  assert.equal(requests.length, 4);
  assert.equal(peak, 2);
  assert.equal(documents.read('wardrobe').owner, owner);
  const later = Date.now() + 31000;
  t.mock.method(Date, 'now', () => later);
  await documents.openWorkspace('wardrobe');
  assert.equal(requests.length, 5);
});

test('first launch offline opens both pages and imports edits after reconnecting', async t => {
  const storage = new Map(), remote = new Map();
  let offline = true, definition;
  global.Page = page => { definition = page; };
  global.wx = {
    getDeviceInfo: () => ({ platform: offline ? 'ios' : 'devtools' }),
    getWindowInfo: () => ({ statusBarHeight: 44, windowWidth: 375 }),
    getStorageSync: key => structuredClone(storage.get(key)),
    setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
    removeStorageSync: key => storage.delete(key),
    showToast() {},
    showModal: options => options.success({ confirm: true }),
    request(options) {
      assert.equal(offline, false);
      const path = new URL(options.url).pathname;
      let data;
      if (path === '/api/session') data = { userId: 'alice', token: 'test', expires: Date.now() + 3600000 };
      else if (options.method === 'GET') data = { revision: 0, value: null };
      else { remote.set(path, options.data.value); data = { revision: 1 }; }
      options.success({ statusCode: 200, data });
    }
  };
  t.after(() => { delete global.Page; delete global.wx; });
  for (const [kind, page] of [['wardrobe', 'wardrobe/pages/manager'], ['bangda', 'bangda/pages/bangda']]) {
    if (kind === 'bangda') definition = require('../miniprogram/packages/' + page + '/workspace');
    else require('../miniprogram/packages/' + page + '/index');
    const instance = { ...definition, options: {}, data: structuredClone(definition.data),
      setData(update) { Object.assign(this.data, update); }
    };
    await instance.loadAccount();
    assert.equal(instance.data.accountReady, true, instance.data.accountError);
    const draft = { favorites: ['本机收藏'] };
    documents.write(kind, draft);
    assert.deepEqual(documents.read(kind), draft);
  }
  offline = false;
  for (const kind of ['wardrobe', 'bangda']) {
    await documents.open(kind);
    assert.deepEqual(remote.get('/api/data/' + kind), { favorites: ['本机收藏'] });
    assert.equal(storage.has('account.draft.' + kind), false);
  }
});
