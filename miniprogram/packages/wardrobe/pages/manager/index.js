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
    commonSizes:require('../../utils/garment-catalog').commonSizes,
    tab: "home",
    landingSheet:"", libraryFilter:"全部", libraryFilters:["全部","AI 生成","我创建的","收藏"],
    studioSheet:"", garmentFilters:{sort:"最近添加"}, family:"", child:"",
    memberTools:[{key:'alerts',label:'消息通知'},{key:'night',label:'切换夜间外观'},{key:'settings',label:'设置'}],
    memberMenu:[
      {key:'tasks',icon:'task',label:'任务中心',copy:'签到与新手任务'},
      {key:'invite',icon:'heart',label:'邀请好友',copy:'双方各得素豆'},
      {key:'preferences',icon:'dress',label:'风格偏好',copy:'选择你的穿搭风格'},
      {key:'gallery',icon:'camera',label:'人物照管理',copy:'AI 穿搭的人物参考图'},
      {key:'reports',icon:'analysis',label:'我的分析报告',copy:'查看历次 AI 穿搭分析'},
      {key:'security',icon:'shield',label:'安全中心',copy:'账号与隐私管理'},
      {key:'help',icon:'help',label:'帮助中心',copy:'使用指南与常见问题'}
    ],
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
    fillingAttributes: {},
    skinIndex: 0,
    feedbackImages: [],
  },
  onLoad(options) {
    this.options = options;
    this.showWardrobe(options);
    if(options.picker==='portrait'){
      this.setData({screen:'gallery',title:'人物照管理',choosingPortrait:true});
      this.refreshPortraits();
    }
    if(options.picker==='canvas'){
      this.canvasChannel=this.getOpenerEventChannel();
      this.setData({screen:'picker',title:'选择搭配单品',pickerMode:'canvas',pickedIds:[],pickerFamily:'',pickerFilters:{},pickerQuery:''});
      this.canvasChannel.on('canvasStart',({ids,reserved})=>{
        this.canvasReserved=reserved;
        this.setData({pickedIds:ids});
        this.refreshPicker();
      });
    }
    const supportedAction = ['editor', 'remake', 'archive', 'collection'].includes(options.action);
    if (supportedAction || options.look) this.openCommunity(options, false);
    else if (options.tab === 'shop') this.openCommunity({ tab:'shop' }, false);
    if (this.data.tab !== 'analysis' && !this.data.communityEntry) this.loadAccount();
  },
  async loadAccount() {
    if (this.loadingAccount) return;
    this.loadingAccount = true;
    this.setData({ accountError: '' });
    try {
      const needsCommunity = this.data.tab === 'mine';
      if (needsCommunity) await documents.openWorkspace('wardrobe', 'bangda');
      else await documents.openWorkspace('wardrobe');
      if (this.unloaded) return;
      this.communityReady = needsCommunity;
      if (!this.data.communityEntry && this.data.tab !== 'analysis') this.refresh(true);
      else this.setData({ darkMode: documents.wardrobeNight() });
      this.setData({ accountReady: true }, () => {
        if(this.data.choosingPortrait)this.refreshPortraits();
        require('../../utils/photo-storage').removeUnusedPhotos();
        if (this.options?.calendarMonth && !this.openedSharedCalendar) {
          this.openedSharedCalendar = true;
          this.openYearCalendar(this.options.calendarMonth);
        }
      });
      if(this.options?.invite && !this.openedInvite && /^[a-f0-9]{12}$/.test(this.options.invite)){
        this.openedInvite=true;this.setData({landingSheet:'invite',rewardInput:this.options.invite});
      }
      this.refreshLandingServices();
      await this.ensureCommunityData();
    } catch (error) {
      if (!this.unloaded) this.setData({ accountError: error.message || '读取衣橱失败' });
    } finally {
      this.loadingAccount = false;
    }
  },
  showWardrobe(options) {
    const { statusBarHeight, windowWidth } = wx.getWindowInfo();
    const capsule = wx.getMenuButtonBoundingClientRect?.();
    const gap = capsule ? capsule.top - statusBarHeight : 0;
    this.setData({
      top: statusBarHeight,
      darkMode: documents.wardrobeNight(),
        capsuleInset: capsule?.left && windowWidth ? windowWidth-capsule.left+4 : 100,
      navHeight: capsule && capsule.height > 0 && gap >= 0 ? capsule.height + gap * 2 : 44,
      ...(navigation.tabs.some(item => item.id === options.tab) ? { tab: options.tab } : {}),
    });
    this.updateStatusBar(this.data.tab);
  },
  onShow() {
    const darkMode = documents.wardrobeNight();
    if (!!this.data.darkMode !== darkMode) this.setData({ darkMode });
    this.updateStatusBar(this.data.communityEntry ? 'shop' : this.data.tab);
    if (this.data.accountReady && !this.data.communityEntry && this.data.tab !== 'analysis') {this.refresh();this.refreshLandingServices();}
  },
  updateStatusBar(tab) {
    const dark = tab === 'analysis' || !!this.data.darkMode;
    if(this.darkLanding===dark)return;
    this.darkLanding=dark;
    wx.setNavigationBarColor?.({frontColor:dark?'#ffffff':'#000000', backgroundColor:dark?'#141311':'#efe6d6',animation:{duration:0}});
  },
  refreshLandingServices(){
    if(this.data.tab==='home')this.loadForecast();
    if(this.data.tab==='mine')this.loadRewards();
    this.updateStatusBar(this.data.communityEntry ? 'shop' : this.data.tab);
  },
  openAnalysis() {
    return this.switchTab({detail:{tab:'analysis'}});
  },
  start() { wx.navigateTo({ url: '/packages/analysis/pages/detect/index' }); },
  openReports() { wx.navigateTo({ url: '/pages/reports/index' }); },
  onUnload() {
    this.unloaded = true;
    clearTimeout(this.citySearchTimer);
    this.extraction = null;
    this.editorSession = null;
    this.analysisSession = null;
  },
  onShareAppMessage(e) {
    const month = Number(e?.target?.dataset?.calendarMonth);
    const summary = this.data.studioSheet === 'yearCalendar' && this.data.calendarMonths?.find(m => m.month === month);
    if (summary) {
      const year = this.data.year;
      return {title:year+' 年 '+month+' 月 · 穿搭打卡 '+summary.marked+' 天',path:navigation.wardrobePage+'?tab=inspiration&calendarMonth='+year+'-'+String(month).padStart(2,'0')};
    }
    if(e?.target?.dataset?.invite && this.data.rewards?.code){
      const code=this.data.rewards.code;
      return {title:'邀请你加入我的衣橱 · '+code,path:navigation.wardrobePage+'?tab=mine&invite='+code};
    }
    const tab=this.data.tab || 'home';
    return {title:tab==='home'?'今日穿搭 · 我的衣橱':'我的衣橱',path:navigation.wardrobePage+'?tab='+tab};
  },
  refresh(useSavedSeason = false) {
    const raw = documents.read('wardrobe') || null;
    const state = store.read(raw);
    const community = this.communityReady ? documents.read('bangda') || {} : {};
    this.wardrobeVersion = documents.version('wardrobe');
    this.communityVersion = this.communityReady ? documents.version('bangda') : undefined;
    state.profile = {...state.profile, ...store.memberProfile(community.profile, raw?.profile || {})};
    const season = useSavedSeason ? state.settings.season : this.data.season;
    const studio=this.studioView(state);
    this.setData({
      state,
      ...studio,
      ...this.landingView(state,studio),
      ...(this.data.screen==='stylist' ? {chatMessages:this.chatCards(this.data.chatMessages || [],studio.studioItems,state)} : {}),
      season,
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
      inspirationItems: state.inspirations,
      avatarImage: state.profile.avatar || "/assets/member/default-avatar.jpg",
      outfitSelection: state.items.filter((item) => this.data.selected.includes(item.id)),
      skinImage: content.asset + "skin-" + state.settings.skin + ".jpg",
    });
    if(this.data.screen==='look'){
      const look=state.looks.find(row=>row.id===this.data.look?.id);
      if(look)this.setData(this.lookDetailData(look,state,studio.studioItems));
    }
    if(this.data.screen==='picker')this.refreshPicker();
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
    const tab = 'shop';
    this.updateStatusBar(tab);
    this.setData({
      communityMounted: true,
      communityEntry: { ...entry, tab },
      communityMenuVisible: !entry.action && !entry.look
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
    const tab=e.detail.tab;
    if(tab==='shop')return this.openCommunity({tab});
    if(!navigation.tabs.some(item=>item.id===tab))return;
    if(tab==='analysis' && this.data.tab!=='analysis')this.analysisReturnTab=this.data.tab;
    this.updateStatusBar(tab);
    const updateLists = this.data.query || this.data.selected.length ||
      this.wardrobeVersion !== documents.version('wardrobe') ||
      (this.communityReady && this.communityVersion !== documents.version('bangda'));
    this.stack = [];
    this.setData({
      tab, studioSheet:'', landingSheet:'', family:'', child:'',
      communityEntry: null,
      ...(e.detail.myOutfits ? { inspirationTab: '收藏' } : {}),
      screen: "",
      sheet: "",
      selecting: false,
      selected: [],
      query: "",
    });
    if(tab==='analysis')return;
    if (!this.data.accountReady) return this.loadAccount();
    if (updateLists) this.refresh(this.wardrobeVersion === undefined);
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    this.refreshLandingServices();
    return this.ensureCommunityData();
  },
  async ensureCommunityData() {
    const needsData = () => !this.unloaded && !this.data.communityEntry && this.data.tab === 'mine';
    if (this.communityReady || !needsData() || this.loadingCommunity) return;
    this.loadingCommunity = true;
    try {
      await documents.openWorkspace('wardrobe', 'bangda');
      this.communityReady = true;
      if (needsData()) this.refresh();
    } catch (error) {
      if (needsData()) this.toast(error.message || '读取个人资料失败');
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
    if(this.data.tab==='analysis' && !this.data.communityEntry)return this.switchTab({detail:{tab:this.analysisReturnTab || 'home'}});
    if(this.data.landingSheet){this.closeLanding();return;}
    if(this.data.studioSheet){this.dismissStudio();return;}
    if(this.data.choosingPortrait && this.data.screen==='gallery')return wx.navigateBack();
    if(this.canvasChannel && this.data.screen==='picker')return wx.navigateBack();
    if(this.data.screen==='extract' && !this.data.extractDetached){this.extraction=null;this.setData({extractBusy:false});}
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
  ...require('./landing-actions'),
  ...require('./profile-actions'),
  ...require('./studio-actions'),
  ...require('./reference-actions'),
  ...require('./catalog-actions'),
  ...require('./studio-media'),
  ...wardrobe,
  ...uploadActions,
  ...outfits,
  ...require("./collection-actions"),
  ...settings,
});
