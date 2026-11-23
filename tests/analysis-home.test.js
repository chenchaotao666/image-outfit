const test = require('node:test');
const assert = require('node:assert/strict');
const navigation = require('../miniprogram/shared/wardrobe-navigation');
const reports = require('../miniprogram/shared/account-reports');
const cache = require('../miniprogram/shared/report-store');
let definition;
global.Page = page => { definition = page; };
require('../miniprogram/pages/home/index');
const launcher = definition;
require('../miniprogram/packages/wardrobe/pages/manager/index');
delete global.Page;

function home() {
  return { ...definition, data: structuredClone(definition.data || {}),
    setData(update) { Object.assign(this.data, update); } };
}

test('analysis is the launch page and the six destinations return to the existing home', () => {
  const app = require('../miniprogram/app.json');
  assert.equal(app.pages[0], 'pages/home/index');
  assert.deepEqual(navigation.tabs.map(tab => tab.name), ['AI分析','衣橱','搭配','帮搭','搭购','我的']);
  let route;
  global.wx = {redirectTo(args) { route = args.url; }, getWindowInfo: () => ({statusBarHeight:24})};
  launcher.onLoad.call({...launcher,setData() {}});
  assert.equal(route, navigation.wardrobePage + '?tab=analysis');
  const page = home();
  page.loadAccount = () => assert.fail('analysis landing should not wait for wardrobe records');
  page.onLoad({tab:'analysis'});
  assert.equal(page.data.tab, 'analysis');
});

test('returning to analysis while the wardrobe loads keeps the selected tab and reuses the loaded records', async t => {
  const docs = require('../miniprogram/shared/account-document');
  let finish;
  const load = t.mock.method(docs,'openWorkspace', () => new Promise(resolve => {finish = resolve;}));
  global.wx = {getWindowInfo: () => ({statusBarHeight:24}),pageScrollTo() {}};
  const page = home();
  page.refresh = () => {};
  page.onLoad({tab:'analysis'});
  const pending = page.switchTab({detail:{tab:'closet'}});
  assert.equal(page.data.tab,'closet');
  await page.switchTab({detail:{tab:'analysis'}});
  finish();
  await pending;
  assert.equal(page.data.tab,'analysis');
  assert.equal(page.data.accountReady,true);
  await page.switchTab({detail:{tab:'closet'}});
  assert.equal(load.mock.callCount(),1);
});

test('the landing page opens reports on demand and starts camera analysis directly', () => {
  const routes = [];
  global.wx = { navigateTo({url}) { routes.push(url); } };
  const page = home();
  page.openReports();
  page.start();
  assert.deepEqual(routes, ['/pages/reports/index','/packages/analysis/pages/detect/index']);
});

test('browsing a sample opens a preview, while experiencing it saves a local demo without photos', t => {
  const routes = [];
  global.wx = {
    showActionSheet({success}) { success({tapIndex:1}); },
    navigateTo({url}) { routes.push(url); },
    redirectTo({url}) { routes.push(url); }
  };
  const save = t.mock.method(cache,'save',row => row);
  let reportList;
  global.Page = value => { reportList=value; };
  require('../miniprogram/pages/reports/index');
  delete global.Page;
  reportList.sample();
  assert.equal(routes.pop(),'/packages/analysis/pages/report-v2/index?sample=men');
  assert.equal(save.mock.callCount(),0);
  let detect;
  global.Page = value => { detect=value; };
  require('../miniprogram/packages/analysis/pages/detect/index');
  delete global.Page;
  detect.tryExample.call({...detect,setData() {}});
  const report = save.mock.calls[0].arguments[0];
  assert.equal(report.mode,'demo');
  assert.equal(report.profile.gender,'女');
  assert.equal(routes.pop(),reports.detailUrl(report));
});
