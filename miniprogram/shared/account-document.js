const api = require('./account-api');
const { shopDocument } = require('./shop-document');
const legacyKeys = { wardrobe: 'yanchuang.wardrobe.v1', bangda: 'bangda.local.v1' };
const active = new Map();
const versions = new Map();
function version(kind) { return versions.get(kind) || 0; }
function changed(kind) { versions.set(kind, version(kind) + 1); }
const pendingWrites = new Map();
const workspaceFreshMs = 30000;
const opening = new Map();
let dialogs = Promise.resolve();
const mutationId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
// Older storage adapters could embed a photo as a data URL. Keep those files on the device.
function keepPhotosLocal(value) {
  const text = JSON.stringify(value);
  if (!text.includes('data:image/')) return value;
  const files = new Map();
  return JSON.parse(text, (_, item) => {
    if (typeof item !== 'string' || !item.startsWith('data:image/')) return item;
    if (!files.has(item)) {
      const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(item);
      if (!match) throw Error('照片格式无法保存，请重新选择照片');
      const path = wx.env.USER_DATA_PATH + '/photo-' + mutationId() + '.' + match[1];
      wx.getFileSystemManager().writeFileSync(path, match[2], 'base64');
      files.set(item, path);
    }
    return files.get(item);
  });
}
// Persist portable references so previews and physical devices can use their own API origin.
function wardrobeReferences(kind, value, display) {
  if (kind !== 'wardrobe' || !value) return value;
  return JSON.parse(JSON.stringify(value, (_, field) => {
    if (typeof field !== 'string') return field;
    const photo = /^(?:https?:\/\/[^/]+)?\/api\/wardrobe\/photos\/([a-f0-9]{64})$/.exec(field);
    return photo ? (display ? api.BASE : '/api') + '/wardrobe/photos/' + photo[1] : field;
  }));
}

const wardrobePhotos = require('./wardrobe-photo');
const migrations = new Set();
function replacePictures(value, replacements) {
  return JSON.parse(JSON.stringify(value, (_, field) => replacements.get(field) || field));
}

async function importedPhotos(kind, value, owner) {
  if (kind !== 'wardrobe') return keepPhotosLocal(value);
  const inline = new Map();
  JSON.stringify(value, (_, field) => {
    if (typeof field === 'string' && field.startsWith('data:image/')) inline.set(field,null);
    return field;
  });
  for (const path of inline.keys()) inline.set(path,await wardrobePhotos.save(path,owner));
  return wardrobeReferences(kind,replacePictures(value,inline),false);
}

// Replace only paths still present when the upload finishes. Edits made in the meantime win.
async function migrateWardrobePictures(doc) {
  if (migrations.has(doc.key)) return;
  const root = wx.env?.USER_DATA_PATH;
  if (!root) return;
  const paths = new Map();
  const value = read('wardrobe');
  for (const item of value?.items || []) {
    for (const path of [item.image,...(Array.isArray(item.pictures) ? item.pictures : [])]) {
      if (typeof path === 'string' && path.startsWith(root+'/') &&
          /\/(?:closet|cutout|photo)-[\w-]+\.(?:png|jpe?g|webp)$/i.test(path)) paths.set(path,null);
    }
  }
  if (!paths.size) return;
  migrations.add(doc.key);
  try {
    const migrated = new Map();
    for (const path of paths.keys()) {
      if (active.get('wardrobe') !== doc || api.cachedUser() !== doc.userId) return;
      try { migrated.set(path,await wardrobePhotos.save(path,doc.userId)); }
      catch (error) { if (error.offline || error.status) break; }
    }
    if (migrated.size && active.get('wardrobe') === doc && api.cachedUser() === doc.userId) {
      write('wardrobe',replacePictures(read('wardrobe'),migrated));
    }
  } finally { migrations.delete(doc.key); }
}

function confirm(options) {
  const result = dialogs.then(() => new Promise((resolve, reject) => wx.showModal({
    ...options, success: choice => resolve(choice.confirm), fail: reject
  })));
  dialogs = result.catch(() => {});
  return result;
}

function read(kind) {
  const doc = active.get(kind);
  if (doc?.localKey) {
    const value = wx.getStorageSync(doc.localKey) || (doc.legacyKey && wx.getStorageSync(doc.legacyKey));
    return wardrobeReferences(kind, shopDocument(kind, value), true);
  }
  const value = doc ? wx.getStorageSync(doc.key).value : wx.getStorageSync(legacyKeys[kind]);
  return wardrobeReferences(kind, shopDocument(kind, value), true);
}

async function flush(doc) {
  let entry = wx.getStorageSync(doc.key);
  while (entry.pending) {
    const mutation = entry.pending;
    entry.sent = mutation;
    wx.setStorageSync(doc.key, entry);
    const result = await api.call('/data/' + doc.kind, 'PUT', {
      revision: entry.revision, mutation, value: shopDocument(doc.kind, entry.value)
    }, doc.userId);
    // New edits can arrive while the last snapshot is in transit.
    entry = wx.getStorageSync(doc.key);
    entry.revision = result.revision;
    delete entry.sent;
    if (entry.pending === mutation) delete entry.pending;
    wx.setStorageSync(doc.key, entry);
  }
}

function schedule(doc) {
  if (!pendingWrites.has(doc.key)) {
    const work = flush(doc).finally(() => pendingWrites.delete(doc.key));
    pendingWrites.set(doc.key, work);
  }
  return pendingWrites.get(doc.key);
}

function write(kind, value) {
  value = wardrobeReferences(kind, shopDocument(kind, value), false);
  const doc = active.get(kind);
  if (!doc || doc.localKey) {
    wx.setStorageSync(doc?.localKey || legacyKeys[kind], value);
    changed(kind);
    return;
  }
  const entry = wx.getStorageSync(doc.key);
  doc.freshUntil = 0;
  wx.setStorageSync(doc.key, { ...entry, value: kind === 'wardrobe' ? value : keepPhotosLocal(value), pending: mutationId() });
  changed(kind);
  schedule(doc).catch(() => {
    doc.freshUntil = 0;
    wx.showToast({ title: '已暂存，重新进入页面可同步', icon: 'none' });
  });
}

async function fetchDocument(kind, userId, online) {
  try {
    if (!online) return { userId, offline: true };
    const work = pendingWrites.get('account.data.' + userId + '.' + kind);
    if (work) await work.catch(() => {});
    const remote = await api.call('/data/' + kind, 'GET', undefined, userId);
    return { userId, remote };
  } catch (error) {
    if (!error.offline) throw error;
    return { userId, offline: true };
  }
}

async function applyDocument(kind, { userId, remote, offline }) {
  if (userId !== api.cachedUser()) throw Error('登录账号已更改，请重新打开页面');
  if (offline) {
    const key = 'account.data.' + userId + '.' + kind;
    const legacyKey = legacyKeys[kind];
    const unclaimed = !wx.getStorageSync(legacyKey + '.claimed');
    if (userId && (wx.getStorageSync(key) || !unclaimed || !wx.getStorageSync(legacyKey))) {
      if (!wx.getStorageSync(key)) wx.setStorageSync(key, { revision: 0, value: null });
      active.set(kind, { kind, userId, key });
    } else {
      active.set(kind, { localKey: 'account.draft.' + kind, legacyKey: unclaimed ? legacyKey : null });
    }
    return;
  }
  const key = 'account.data.' + userId + '.' + kind;
  const doc = { kind, userId, key };
  const draftKey = 'account.draft.' + kind;
  const draft = wx.getStorageSync(draftKey);
  let entry = wx.getStorageSync(key);
  if (!entry) {
    entry = { revision: remote.revision, value: remote.value };
    const legacyKey = legacyKeys[kind];
    const legacy = wx.getStorageSync(legacyKey);
    if (!draft && legacy && !wx.getStorageSync(legacyKey + '.claimed')) {
      const importOld = await confirm({ title: '发现旧版本的本机记录', content: '将本机记录作为当前账号的版本保存？若账号已有记录，将被本机版本覆盖。', confirmText: '导入本机', cancelText: '使用账号' });
      if (importOld) entry = { revision: remote.revision, value: await importedPhotos(kind,legacy,userId), pending: mutationId() };
      wx.setStorageSync(key, entry);
      wx.setStorageSync(legacyKey + '.claimed', userId);
    }
  } else if (!entry.pending) {
    entry = { revision: remote.revision, value: remote.value };
  } else if (remote.mutation && remote.mutation === entry.sent) {
    entry.revision = remote.revision;
    if (entry.pending === entry.sent) delete entry.pending;
    delete entry.sent;
  } else if (entry.revision !== remote.revision) {
    const keepLocal = await confirm({ title: '两台设备都修改了记录', content: '请选择要保留的整份记录。同步后，所选版本会成为当前账号的版本。', confirmText: '保留本机', cancelText: '保留账号' });
    entry = keepLocal ? { ...entry, revision: remote.revision } : { revision: remote.revision, value: remote.value };
  }
  if (draft) {
    const importDraft = await confirm({ title: '发现离线记录', content: '选择本机版本将用离线记录替换当前账号的这份数据。', confirmText: '使用本机', cancelText: '使用账号' });
    if (importDraft) entry = { revision: remote.revision, value: await importedPhotos(kind,draft,userId), pending: mutationId() };
  }
  wx.setStorageSync(key, entry);
  if (draft) {
    if (wx.getStorageSync(legacyKeys[kind]) && !wx.getStorageSync(legacyKeys[kind] + '.claimed')) {
      wx.setStorageSync(legacyKeys[kind] + '.claimed', userId);
    }
    wx.removeStorageSync(draftKey);
  }
  if (entry.pending) await schedule(doc);
  active.set(kind, doc);
  if (kind === 'wardrobe') migrateWardrobePictures(doc).catch(() => {});
}
function notifyOffline() {
  wx.showToast({ title: '离线使用，修改将暂存本机', icon: 'none' });
}

async function loadDocument(kind, userId, online, reuse) {
  const doc = active.get(kind);
  if (reuse && online && doc?.userId === userId && Date.now() < doc.freshUntil) return true;
  const key = JSON.stringify([kind, userId, online]);
  if (opening.has(key)) return opening.get(key);
  const work = (async () => {
    const result = await fetchDocument(kind, userId, online);
    await applyDocument(kind, result);
    changed(kind);
    if (!result.offline) active.get(kind).freshUntil = Date.now() + workspaceFreshMs;
    return !result.offline;
  })();
  opening.set(key, work);
  try { return await work; }
  finally { opening.delete(key); }
}

async function openDocuments(kinds, reuse) {
  let account;
  try { account = await api.session(); }
  catch (error) { if (!error.offline) throw error; }
  const owner = account?.userId || api.cachedUser();
  const results = await Promise.all(kinds.map(kind => loadDocument(kind, owner, Boolean(account), reuse)));
  if (results.includes(false)) notifyOffline();
}

function open(kind) {
  return openDocuments([kind], false);
}

function openWorkspace(...kinds) {
  return openDocuments(kinds, true);
}

// Report and editor deep links can open before the wardrobe workspace is loaded.
function wardrobeNight() {
  const owner = api.cachedUser();
  const doc = active.get('wardrobe');
  if (doc && (doc.userId === owner || (!owner && doc.localKey))) return !!read('wardrobe')?.settings?.night;
  const cached = owner && wx.getStorageSync('account.data.' + owner + '.wardrobe');
  if (cached) return !!cached.value?.settings?.night;
  const legacy = legacyKeys.wardrobe;
  const draft = wx.getStorageSync('account.draft.wardrobe') ||
    (!wx.getStorageSync(legacy + '.claimed') && wx.getStorageSync(legacy));
  return !!draft?.settings?.night;
}

module.exports = { open, openWorkspace, read, write, version, wardrobeNight };
