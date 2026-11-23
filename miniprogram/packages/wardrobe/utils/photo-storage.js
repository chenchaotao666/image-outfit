const ownedName = /^(?:closet|cutout)-[a-z0-9]+\.(?:png|jpe?g|webp)$/i;
const fileInText = /(?:closet|cutout)-[a-z0-9]+\.(?:png|jpe?g|webp)/gi;

// Scan all locally cached accounts, old records and open pages. A filename
// match also protects paths stored using another wxfile/http prefix.
function referencedPhotos() {
  const names = new Set();
  function read(value) {
    for (const name of (JSON.stringify(value) || '').match(fileInText) || []) names.add(name.toLowerCase());
  }
  for (const key of wx.getStorageInfoSync().keys) read(wx.getStorageSync(key));
  if (typeof getApp === 'function') read(getApp()?.globalData);
  for (const page of getCurrentPages()) {
    read(page.data);
    read(page.db);
    read(page.stack);
    read(page.retryCutout);
    const community = page.selectComponent?.('#community-panel');
    if (community) { read(community.data); read(community.db); }
    if (page.uploadPhotoFiles) read(Array.from(page.uploadPhotoFiles.entries()));
  }
  return names;
}

function removeUnusedPhotos() {
  try {
    const fs = wx.getFileSystemManager?.();
    if (!wx.env?.USER_DATA_PATH || !fs?.readdirSync || !wx.getStorageInfoSync || typeof getCurrentPages !== 'function') return 0;
    const root = wx.env.USER_DATA_PATH + '/';
    const candidates = fs.readdirSync(wx.env.USER_DATA_PATH).filter(name => ownedName.test(name));
    if (!candidates.length) return 0;
    const referenced = referencedPhotos();
    let removed = 0;
    for (const name of candidates) {
      if (referenced.has(name.toLowerCase())) continue;
      try {
        const path = root + name;
        const stat = fs.statSync(path);
        const modified = stat.lastModifiedTime < 1e12 ? stat.lastModifiedTime * 1000 : stat.lastModifiedTime;
        if (!stat.isFile() || !modified || Date.now() - modified < 60000) continue;
        fs.unlinkSync(path);
        removed++;
      } catch { /* A file can disappear or still be in use by the native runtime. */ }
    }
    return removed;
  } catch {
    // If any reference source cannot be inspected, leave all files in place.
    return 0;
  }
}
async function refreshSimulatorStorage() {
  if (wx.getDeviceInfo?.().platform !== 'devtools') return false;
  const fs = wx.getFileSystemManager();
  const dirPath = wx.env.USER_DATA_PATH + '/wardrobe-quota-' + require('./closet-store').uid();
  // DevTools caches directory sizes across recompiles and misses host-side deletions.
  // Removing our own empty directory through its async API invalidates that tally.
  try {
    await new Promise((resolve,reject) => fs.mkdir({dirPath, success:resolve, fail:reject}));
    await new Promise((resolve,reject) => fs.rmdir({dirPath, recursive:false, success:resolve, fail:reject}));
    return true;
  } catch { return false; }
}
module.exports = {removeUnusedPhotos, refreshSimulatorStorage};
