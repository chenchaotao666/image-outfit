const documents = require('../../../../shared/account-document');
const store = require("../../utils/closet-store");
const content = require("../../utils/closet-data");
const statisticsModel = require("../../utils/closet-statistics");
const navigation = require('../../../../shared/wardrobe-navigation');
const uploadActions = require('./upload-actions');
const wardrobe = require("./wardrobe-actions");
const outfits = require("./outfit-actions");
const settings = require("./settings-actions");
Page({
  data: {
    ...content,
    tab: "closet",
    communityEntry: null,
    communityMenuVisible: true,
    screen: "",
    title: "",
    top: 44,
    navHeight: 44,
    sheet: "",
    uploadDrafts: [],
    uploadIndex: 0,
    category: "全部",
    season: "四季",
    color: "",
    query: "",
    sort: "最新上传",
    selected: [],
    selecting: false,
    inspirationTab: "收藏",
    album: "默认分类",
    activeLayer: 0,
    layers: [],
    background: "#ffffff",
    caption: "",
    expandedCategory: "",
    selectedDate: "",
    calendarList: false,
    calendarEditing: false,
    calendarFrom: '',
    calendarTo: '',
    statsTab: "单品",
    tutorialStep: 0,
    tutorialSlides: [
      { image: "tutorial.jpg", copy: "选择一处纯色平整（如床单）背景，颜色不要与衣服色相近，以免影响抠图效果" },
      { image: "tutorial-flat.jpg", copy: "单件服饰去掉衣架，平铺在背景" },
      { image: "tutorial-room.jpg", copy: "尽可能正上方拍照" },
    ],
    busy: false,
    photoProcessing: false,
    skinIndex: 0,
    feedbackImages: [],
  },
  onLoad(options) {
    this.options = options;
    this.showWardrobe(options);
    if (options.tab === 'square' || options.tab === 'shop' || options.action || options.look) {
      this.openCommunity(options, false);
    }
    if (this.data.tab !== 'analysis' && !this.data.communityEntry) this.loadAccount();
  },
  async loadAccount() {
    if (this.loadingAccount) return;
    this.loadingAccount = true;
    this.setData({ accountError: '' });
    try {
      const needsCommunity = ['mine', 'inspiration'].includes(this.data.tab);
      if (needsCommunity) await documents.openWorkspace('wardrobe', 'bangda');
      else await documents.openWorkspace('wardrobe');
      if (this.unloaded) return;
      this.communityReady = needsCommunity;
      if (!this.data.communityEntry && this.data.tab !== 'analysis') this.refresh(true);
      this.setData({ accountReady: true }, () => require('../../utils/photo-storage').removeUnusedPhotos());
      await this.ensureCommunityData();
    } catch (error) {
      if (!this.unloaded) this.setData({ accountError: error.message || '读取衣橱失败' });
    } finally {
      this.loadingAccount = false;
    }
  },
  showWardrobe(options) {
    const { statusBarHeight } = wx.getWindowInfo();
    const capsule = wx.getMenuButtonBoundingClientRect?.();
    const gap = capsule ? capsule.top - statusBarHeight : 0;
    this.setData({
      top: statusBarHeight,
      navHeight: capsule && capsule.height > 0 && gap >= 0 ? capsule.height + gap * 2 : 44,
      ...(['analysis', 'closet', 'mine', 'inspiration'].includes(options.tab) ? { tab: options.tab } : {}),
    });
    this.updateStatusBar(this.data.tab);
  },
  onShow() {
    if (this.data.accountReady && !this.data.communityEntry && this.data.tab !== 'analysis') this.refresh();
  },
  updateStatusBar(tab) {
    const analysis = tab === 'analysis';
    if (this.darkLanding === analysis) return;
    this.darkLanding = analysis;
    wx.setNavigationBarColor?.({ frontColor: analysis ? '#ffffff' : '#000000',
      backgroundColor: analysis ? '#04060b' : '#ffffff', animation: { duration: 0 } });
  },
  start() { wx.navigateTo({ url: '/packages/analysis/pages/detect/index' }); },
  openReports() { wx.navigateTo({ url: '/pages/reports/index' }); },
  onUnload() {
    this.unloaded = true;
    this.editorSession = null;
    this.analysisSession = null;
  },
  onShareAppMessage() {
    const tab = this.data.communityEntry?.tab || this.data.tab;
    if (tab === 'analysis') return { title: 'AI 穿搭分析', path: navigation.wardrobePage + '?tab=analysis' };
    return { title: this.data.communityEntry ? '帮搭 · 发现适合你的穿搭' : '我的衣橱', path: navigation.wardrobePage + '?tab=' + tab };
  },
  refresh(useSavedSeason = false) {
    const raw = documents.read('wardrobe') || null;
    const state = store.read(raw);
    const community = this.communityReady ? documents.read('bangda') || {} : {};
    this.wardrobeVersion = documents.version('wardrobe');
    this.communityVersion = this.communityReady ? documents.version('bangda') : undefined;
    state.profile = {...state.profile, ...store.memberProfile(community.profile, raw?.profile || {})};
    const season = useSavedSeason ? state.settings.season : this.data.season;
    const imported = new Set(state.looks.map(look => look.sourceOutfitId));
    const looksByAlbum = new Map(state.outfitAlbums.map(name => [name, []]));
    for (const look of state.looks) {
      const group = looksByAlbum.get(look.album) || looksByAlbum.get('默认分类');
      group.push(look);
    }
    this.setData({
      state,
      season,
      communityOutfits: (community.outfits || []).filter(outfit => !imported.has(outfit.id)),
      ...(this.data.screen === 'statistics' ? statisticsModel.summarize(state) : {}),
      categories: state.categories.map(c => ({ ...c, childRows: c.children.map(name => ({
        name, hidden: Boolean(c.hiddenChildren?.includes(name))
      })) })),
      visibleCategories: state.categories.filter((category) => !category.hidden),
      tagGroups: (state.uploadGroups || {}).tags || [{ name: '我建的标签', values: [] }],
      categoryNames: state.categories.map((c) => c.name),
      categoryChildren: store.visibleChildren(state.categories.find(c => c.name === this.data.category)),
      visibleItems: store
        .filterItems(state.items, {...this.data, season})
        .map((i) => ({ ...i, selected: this.data.selected.includes(i.id) })),
      outfitGroups: Array.from(looksByAlbum, ([name, looks]) => ({ name, looks })),
      inspirationItems: state.inspirations,
      categoryCover: store.categoryCover(this.data.category),
      avatarImage: state.profile.avatar || content.asset + "avatar-cat.jpg",
      outfitSelection: state.items.filter((item) => this.data.selected.includes(item.id)),
      skinImage: content.asset + "skin-" + state.settings.skin + ".jpg",
    });
    if (this.data.screen === "calendar") this.renderCalendar();
    if (this.data.screen === "outfit-collection") this.refreshCollection();
  },
  persist(fn) {
    try {
      store.update(fn);
      this.refresh();
      return true;
    } catch (error) {
      wx.showToast({ title: "保存失败，请检查本机存储空间", icon: "none" });
      return false;
    }
  },
  toast(title) {
    wx.showToast({ title, icon: "none" });
  },
  openCommunity(entry, fromWardrobe = true) {
    this.returnToWardrobe = fromWardrobe && Boolean(entry.action || entry.look);
    const tab = entry.tab === 'square' ? 'square' : 'shop';
    this.updateStatusBar(tab);
    this.setData({
      communityMounted: true,
      communityEntry: { ...entry, tab },
      communityMenuVisible: (!entry.action && !entry.look) || entry.action === 'myRequests'
    });
  },
  communityMenuChanged(e) {
    if (this.data.communityEntry && this.data.communityMenuVisible !== e.detail.visible) {
      this.setData({ communityMenuVisible: e.detail.visible });
    }
  },
  exitCommunity() {
    if (this.returnToWardrobe) {
      this.setData({ communityEntry: null });
      this.refresh();
    } else navigation.leaveWorkspace();
  },
  async switchTab(e) {
    const tab = e.detail.tab;
    this.updateStatusBar(tab);
    if (tab === 'analysis') {
      this.stack = [];
      const previousWardrobeTab = this.data.tab === 'analysis' ? this.data.previousWardrobeTab : this.data.tab;
      this.setData({ tab, previousWardrobeTab: previousWardrobeTab || '', communityEntry: null, screen: '', sheet: '' });
      return;
    }
    if (tab === 'shop' || tab === 'square') return this.openCommunity({ tab });
    const updateLists = this.data.query || this.data.selected.length ||
      this.wardrobeVersion !== documents.version('wardrobe') ||
      (this.communityReady && this.communityVersion !== documents.version('bangda'));
    this.stack = [];
    this.setData({
      tab,
      communityEntry: null,
      ...(e.detail.myOutfits ? { inspirationTab: '收藏' } : {}),
      screen: "",
      sheet: "",
      selecting: false,
      selected: [],
      query: "",
    });
    if (!this.data.accountReady) return this.loadAccount();
    if (updateLists) this.refresh(this.wardrobeVersion === undefined);
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    return this.ensureCommunityData();
  },
  async ensureCommunityData() {
    const needsData = () => !this.unloaded && !this.data.communityEntry && ['mine', 'inspiration'].includes(this.data.tab);
    if (this.communityReady || !needsData() || this.loadingCommunity) return;
    this.loadingCommunity = true;
    try {
      await documents.openWorkspace('wardrobe', 'bangda');
      this.communityReady = true;
      if (needsData()) this.refresh();
    } catch (error) {
      if (needsData()) this.toast(error.message || '读取帮搭记录失败');
    } finally {
      this.loadingCommunity = false;
    }
  },
  open(e) {
    this.go(e.currentTarget.dataset.screen, e.currentTarget.dataset.title);
  },
  go(screen, title) {
    this.stack = this.stack || [];
    const { screen: previousScreen, title: previousTitle, selecting, category, season, color, query } = this.data;
    this.stack.push({ screen: previousScreen, title: previousTitle, selecting, category, season, color, query });
    this.setData({ screen, title: title || "", sheet: "", selecting: false,
      ...(screen === 'statistics' ? statisticsModel.summarize(this.data.state) : {}) });
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    if (screen === "calendar") this.initCalendar();
    if (screen === "skins") this.setData({ skinIndex: Math.max(0, content.skins.findIndex((skin) => skin.id === this.data.state.settings.skin)) });
  },
  back() {
    if (this.data.sheet) {
      this.closeSheet();
      return;
    }
    if (this.data.screen === 'upload' && this.data.busy) return;
    if (this.data.screen === 'upload') this.endBatchUpload();
    const previous = (this.stack || []).pop();
    if (previous) {
      this.setData({ ...previous, sheet: "" });
      this.refresh();
    }
    else if (this.data.screen) this.setData({ screen: "", sheet: "" });
    else navigation.leaveWorkspace();
  },
  openSheet(e) {
    this.setData({ sheet: e.currentTarget.dataset.sheet });
  },
  closeSheet() {
    this.setData({ sheet: "" });
  },
  noop() {},
  input(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },
  ...wardrobe,
  ...uploadActions,
  ...outfits,
  ...require("./collection-actions"),
  ...settings,
});
