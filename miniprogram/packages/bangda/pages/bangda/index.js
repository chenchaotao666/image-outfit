const navigation = require('../../../../shared/wardrobe-navigation');
Page({
  onLoad(options) {
    const query = Object.keys(options).map(key => encodeURIComponent(key) + '=' + encodeURIComponent(options[key]));
    if (!options.tab) query.push('tab=shop');
    wx.redirectTo({ url: navigation.wardrobePage + '?' + query.join('&') });
  }
});