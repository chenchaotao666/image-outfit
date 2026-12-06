const navigation = require('../../shared/wardrobe-navigation');

Page({
  onLoad() { this.enterWorkspace(); },
  enterWorkspace() {
    this.setData({ failed: false });
    wx.redirectTo({ url: navigation.wardrobePage + '?tab=home',
      fail: () => this.setData({ failed: true }) });
  }
});
