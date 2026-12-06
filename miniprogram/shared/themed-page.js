const { wardrobeNight } = require('./account-document');

// Preserve each page's existing onShow work, including async report loading.
module.exports = function themedPage(options) {
  Page({
    ...options,
    onShow(...args) {
      const darkMode = wardrobeNight();
      if (!!this.data.darkMode !== darkMode) this.setData({ darkMode });
      return options.onShow?.apply(this, args);
    }
  });
};
