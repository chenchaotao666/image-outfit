const wardrobePage = '/packages/wardrobe/pages/manager/index';
const tabs = [
  { id: 'home', name: '首页' },
  { id: 'closet', name: '衣橱' },
  { id: 'inspiration', name: '搭配' },
  { id: 'analysis', name: 'AI分析' },
  { id: 'mine', name: '我的' }
];

function openTab(tab, options = {}) {
  const stack = getCurrentPages();
  const current = stack[stack.length - 1];
  if (current && '/' + current.route === wardrobePage) {
    return current.switchTab({ detail: { ...options, tab } });
  }
  const index = stack.map(page => '/' + page.route).lastIndexOf(wardrobePage);
  if (index >= 0) {
    return wx.navigateBack({ delta: stack.length - 1 - index,
      success: () => stack[index].switchTab({ detail: { ...options, tab } }) });
  }
  wx.redirectTo({ url: wardrobePage + '?tab=' + tab });
}

function leaveWorkspace() {
  const home = () => openTab('home');
  if (getCurrentPages().length <= 1) return home();
  wx.navigateBack({ fail: home });
}

module.exports = { tabs, wardrobePage, openTab, leaveWorkspace };
