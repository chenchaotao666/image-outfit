function isStorageFull(reason) {
  return /quota|ENOSPC|no space left|not enough (disk )?space|storage.{0,45}(limit|exceed|full)|exceed.{0,45}storage|空间不足|存储.{0,12}上限/i.test(reason);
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
module.exports = {isStorageFull, refreshSimulatorStorage};
