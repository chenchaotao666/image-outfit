const store = require("../../utils/closet-store");
const calendarLabels = require('../../utils/calendar-labels');
const {outfitOccasions} = require('../../../../shared/outfit-scenes');
module.exports = {
  openStyleArchive() { this.openCommunity({ action: 'archive' }); },
  openCommunityCollection() { this.openCommunity({ action: 'collection' }); },
  createWithItem() { this.openCommunity({ action: 'editor', item: this.data.detail.id }); },
  startOutfit() {
    if (this.data.screen === 'catalog' && this.data.selecting && this.data.selected.length) {
      if (this.data.selected.length > store.MAX_OUTFIT_ITEMS) return this.toast(`最多选择 ${store.MAX_OUTFIT_ITEMS} 件单品`);
      return this.openCommunity({ action: 'editor', itemIds: this.data.selected.slice() });
    }
    this.openCommunity({ action: 'editor' });
  },
  lookDetailData(look,state,items) {
    const today=this.formatLookDate(Date.now());
    const days=new Set(state.calendar.filter(row=>row.lookId===look.id && row.date<=today).map(row=>row.date));
    const byId=new Map(items.map(item=>[item.id,item]));
    const lookPieces=look.layers.map(layer=>{
      const garment=byId.get(layer.itemId);
      return {...layer,family:garment?.family,seasonLabel:garment?.seasonLabel};
    });
    const lookDate = this.formatLookDate(look.createdAt);
    const lookCreatedLabel = lookDate.slice(0,4) === today.slice(0,4) ? lookDate.slice(5) : lookDate;
    const neutral = !look.background || /^(?:#fff(?:fff)?|white|transparent)$/i.test(look.background);
    const lookPreviewBackground = neutral ? 'var(--look-preview-board)' : look.background;
    // Legacy square boards occupy the centered square of the portrait editor.
    const lookPreviewLayers = look.portraitBoard ? look.layers : look.layers.map(layer => ({
      ...layer,
      y: 12.5 + layer.y * 0.75,
      height: (layer.height || layer.width) * 0.75,
    }));
    return {look,lookPreviewLayers,lookPreviewBackground,lookPieces,lookDate,lookCreatedLabel,lookWears:days.size,lookWornToday:days.has(today)};
  },
  openLook(e) {
    const look = this.data.state.looks.find(l => l.id === e.currentTarget.dataset.id);
    if (!look) return this.toast('搭配已不存在');
    this.setData({
      ...this.lookDetailData(look,this.data.state,this.data.studioItems),
      showLookFitting: Boolean(look.tryOnId),
    });
    this.go("look", "搭配详情");
  },
  editLookInfo() {
    const {look} = this.data;
    this.setData({
      studioSheet:'lookInfo', lookInfoName:look.name || '', lookInfoOccasion:look.occasion || '',
      lookInfoOccasions:[...new Set([...outfitOccasions, look.occasion].filter(Boolean))],
      lookInfoSeasons:['春','夏','秋','冬'].map(name=>({name,on:(look.seasons || []).includes(name)})),
      lookInfoPieces:look.layers.map(layer=>layer.title).filter(Boolean).join(' / '),
    });
  },
  typeLookName(e) { this.setData({lookInfoName:e.detail.value}); },
  clearLookName() { this.setData({lookInfoName:''}); },
  pickLookOccasion(e) {
    const name=e.currentTarget.dataset.name;
    this.setData({lookInfoOccasion:this.data.lookInfoOccasion===name?'':name});
  },
  pickLookSeason(e) {
    const name=e.currentTarget.dataset.name;
    this.setData({lookInfoSeasons:this.data.lookInfoSeasons.map(s=>s.name===name?{...s,on:!s.on}:s)});
  },
  saveLookInfo() {
    const {look,lookInfoName,lookInfoOccasion,lookInfoSeasons}=this.data;
    if (this.persist(state=>{
      const saved=state.looks.find(row=>row.id===look.id);
      if (!saved) throw Error('搭配已不存在');
      saved.name=lookInfoName.trim() || '今日搭配';
      saved.occasion=lookInfoOccasion;
      saved.seasons=lookInfoSeasons.filter(s=>s.on).map(s=>s.name);
    })) {
      this.closeStudio();
      this.toast('已保存搭配');
    }
  },
  favoriteLook(){
    const id=this.data.look.id;
    if(this.persist(s=>{const look=s.looks.find(l=>l.id===id);if(look)look.favorite=!look.favorite;})){
      const look=this.data.state.looks.find(l=>l.id===id);if(look)this.setData({look});
    }
  },
  inspectLookPiece(e){
    const {id,src}=e.currentTarget.dataset;
    if(this.data.studioItems.some(i=>i.id===id))return this.studioItem(e);
    if(src)wx.previewImage({urls:[src]});
  },
  switchLookView(e) {
    const showLookFitting = e.currentTarget.dataset.view === 'fitting' && Boolean(this.data.look.tryOnId);
    if (showLookFitting !== this.data.showLookFitting) this.setData({ showLookFitting });
  },
  formatLookDate(timestamp) {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  },
  deleteLook() {
    wx.showModal({
      title: "删除这套搭配？",
      content: "这套搭配及关联的行程将一并删除。",
      confirmText: "删除",
      confirmColor: "#c43d36",
      success: (r) => {
        if (
          r.confirm &&
          this.persist((s) => {
            s.looks = s.looks.filter((l) => l.id !== this.data.look.id);
            s.calendar = s.calendar.filter(
              (e) => e.lookId !== this.data.look.id,
            );
          })
        ) {
          this.back();
        }
      },
    });
  },
  inspirationTabChange(e) {
    this.setData({ inspirationTab: e.currentTarget.dataset.name });
  },
  previewInspiration(e) {
    const photo = this.data.state.inspirations.find(item => item.id === e.currentTarget.dataset.id);
    if (photo) this.setData({ photo, sheet: "inspiration-preview" });
  },
  deleteInspiration() {
    const id = this.data.photo.id;
    wx.showModal({
      title: "删除这张灵感？",
      content: "删除后无法恢复。",
      success: (r) => {
        if (
          r.confirm &&
          this.persist(
            (s) =>
              (s.inspirations = s.inspirations.filter(
                (i) => i.id !== id,
              )),
          )
        )
          this.closeSheet();
      },
    });
  },
  addAlbum() {
    this.setData({
      sheet: "rename",
      renameKind: this.data.inspirationTab === '收藏' ? 'favorite-album' : 'album',
      renameTitle: this.data.inspirationTab === '收藏' ? '新增搭配分类' : '新增灵感分类',
      renameValue: "",
    });
  },
  manageAlbums() { this.go('albums', this.data.inspirationTab === '收藏' ? '搭配分类管理' : '灵感管理'); },
  albumMenu(e) {
    const {id, dataset} = e.currentTarget;
    this.openRowMenu(id, 180, {sheet: 'album-menu', menuAlbum: dataset.name});
  },
  openRowMenu(id, heightRpx, fields) {
    wx.createSelectorQuery().select('#' + id).boundingClientRect(rect => {
      if (!rect) return;
      const {windowWidth, windowHeight} = wx.getWindowInfo();
      const above = windowHeight - rect.bottom < heightRpx * windowWidth / 750 && rect.top > windowHeight - rect.bottom;
      this.setData({
        ...fields, menuAbove: above,
        menuTop: above ? rect.top : rect.bottom, menuRight: windowWidth - rect.right,
      });
    }).exec();
  },
  renameAlbum() { this.setData({ sheet: 'rename', renameKind: 'album-edit', renameTitle: '修改分类', renameValue: this.data.menuAlbum }); },
  deleteAlbum() {
    if (this.data.menuAlbum === '默认分类') return this.toast('默认分类不能删除');
    const favorite = this.data.inspirationTab === '收藏', name = this.data.menuAlbum;
    wx.showModal({ title: '删除这个分类？', content: '分类中的内容会移入默认分类。', success: result => {
      if (result.confirm && this.persist(s => {
        const key = favorite ? 'outfitAlbums' : 'albums';
        s[key] = s[key].filter(album => album !== name);
        (favorite ? s.looks : s.inspirations).forEach(item => { if (item.album === name) item.album = '默认分类'; });
      })) this.closeSheet();
    } });
  },
  openYearCalendar(period){
    this.initCalendar();
    const shared = typeof period === 'string' && /^(19\d{2}|20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(period);
    const year = shared ? Number(period.slice(0,4)) : this.data.year;
    const month = shared ? Number(period.slice(5)) : this.data.month;
    this.setData({studioSheet:'yearCalendar',calendarScrollTop:0,calendarToday:this.data.selectedDate,selectedDate:'',year,month});
    this.renderCalendarYear(month);
  },
  shiftCalendarYear(e){
    const year=this.data.year+Number(e.currentTarget.dataset.delta);
    if(year<1900 || year>2100)return;
    this.setData({year,selectedDate:''});this.renderCalendarYear(1);
  },
  inspectCalendarDay(e){
    const date=e.currentTarget.dataset.date;if(!date)return;
    this.setData({selectedDate:date,month:Number(date.slice(5,7))});this.renderCalendarYear();
  },
  renderCalendarYear(anchor){
    const {state,year,selectedDate}=this.data, worn=new Map(), plans=new Map();
    for(const item of state.items)for(const date of new Set(item.wornDates || [])){if(!worn.has(date))worn.set(date,[]);worn.get(date).push(item);}
    const looks=new Map(state.looks.map(l=>[l.id,l]));
    for(const row of state.calendar){const look=looks.get(row.lookId);if(!look)continue;if(!plans.has(row.date))plans.set(row.date,[]);plans.get(row.date).push(look);}
    const labels = calendarLabels(year);
    const months=Array.from({length:12},(_,i)=>{
      const dates=store.monthDays(year,i+1,[],1).map(day=>{
        if(!day.date)return day;
        const image=worn.get(day.date)?.[0]?.image || plans.get(day.date)?.[0]?.layers?.[0]?.image || '';
        return {...day,image,...labels(i+1,day.day),recorded:worn.has(day.date) || plans.has(day.date)};
      });
      return {month:i+1,dates,marked:dates.filter(d=>d.recorded).length,lookCount:dates.reduce((sum,d)=>sum+(plans.get(d.date)?.length || 0),0),expanded:Boolean(selectedDate && Number(selectedDate.slice(0,4))===year && Number(selectedDate.slice(5,7))===i+1)};
    });
    const selected=months.flatMap(m=>m.dates).find(d=>selectedDate && d.date===selectedDate);
    let calendarDayLabel='';
    if(selected){
      const month=Number(selectedDate.slice(5,7)), date=new Date(year,month-1,selected.day);
      calendarDayLabel=month+'月'+selected.day+'日 · 周'+'日一二三四五六'[date.getDay()]+(selected.lunarLabel?' · '+selected.lunarLabel:'');
    }
    this.setData({calendarDayLabel,calendarMonths:months,dayWorn:worn.get(selectedDate)||[],dayLooks:plans.get(selectedDate)||[]},()=>{
      if (!anchor) return;
      wx.nextTick(() => {
        const query = wx.createSelectorQuery().in(this);
        query.select('.year-months').boundingClientRect();
        query.select('.year-months').scrollOffset();
        query.select('#cal-'+anchor).boundingClientRect();
        query.exec(([viewport, offset, card]) => {
          if (!viewport || !offset || !card || this.data.year !== year || this.data.studioSheet !== 'yearCalendar') return;
          const top = offset.scrollTop + card.top - viewport.top;
          const bottom = offset.scrollTop + card.bottom - viewport.bottom;
          const target = anchor === 1 ? 0 : Math.max(0, Math.min(top, bottom));
          if (Math.abs(offset.scrollTop - target) < 1) return;
          // Synchronize after a manual scroll so repeated target values also take effect.
          this.setData({calendarScrollTop:offset.scrollTop}, () => this.setData({calendarScrollTop:target}));
        });
      });
    });
  },
  openCalendarGarment(e){this.closeStudio();this.studioItem(e);},
  openCalendarLook(e){this.closeStudio();this.openLook(e);},
  initCalendar() {
    const now = new Date();
    this.setData({
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      selectedDate: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
    });
    this.renderCalendar();
  },
  renderCalendar() {
    const { year, month, selectedDate, state } = this.data;
    const entries = state.calendar
      .filter((e) => this.data.calendarList || e.date === selectedDate)
      .filter(e => !this.data.calendarList || ((!this.data.calendarFrom || e.date >= this.data.calendarFrom) && (!this.data.calendarTo || e.date <= this.data.calendarTo)))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => ({ ...e, look: state.looks.find((l) => l.id === e.lookId) }))
      .filter((e) => e.look);
    this.setData({
      days: store.monthDays(year, month, state.calendar).map(day => {
        const entry = state.calendar.find(e => e.date === day.date);
        return { ...day, look: entry && state.looks.find(l => l.id === entry.lookId) };
      }),
      calendarGarments:state.items.filter(i=>(i.wornDates || []).includes(selectedDate)),
      calendarEntries: entries,
    });
  },
  pickMonth(e) {
    const parts = e.detail.value.split("-").map(Number);
    this.setData({year: parts[0], month: parts[1]});
    this.renderCalendar();
  },
  monthChange(e) {
    const d = new Date(
      this.data.year,
      this.data.month - 1 + Number(e.currentTarget.dataset.delta),
      1,
    );
    this.setData({ year: d.getFullYear(), month: d.getMonth() + 1 });
    this.renderCalendar();
  },
  selectDate(e) {
    if (!e.currentTarget.dataset.date) return;
    this.setData({ selectedDate: e.currentTarget.dataset.date });
    this.renderCalendar();
  },
  toggleCalendar() {
    this.setData({ calendarList: !this.data.calendarList, calendarEditing: false });
    this.renderCalendar();
  },
  editCalendar() { this.setData({ calendarEditing: !this.data.calendarEditing, sheet: '' }); },
  pickCalendarRange(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }); },
  filterCalendarRange() {
    if (this.data.calendarFrom && this.data.calendarTo && this.data.calendarFrom > this.data.calendarTo) return this.toast('开始日期不能晚于结束日期');
    this.renderCalendar(); this.closeSheet();
  },
  clearCalendarRange() { this.setData({ calendarFrom: '', calendarTo: '' }); this.renderCalendar(); this.closeSheet(); },
  scheduleLook() {
    const now = new Date();
    this.setData({
      scheduleDate: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
      sheet: "schedule",
      scheduleYear: now.getFullYear(),
      scheduleMonth: now.getMonth() + 1,
      scheduleMonthKey: now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0'),
      scheduleDays: store.monthDays(now.getFullYear(), now.getMonth() + 1, [],1),
    });
  },
  scheduleMonthChange(e) {
    const date = new Date(this.data.scheduleYear, this.data.scheduleMonth - 1 + Number(e.currentTarget.dataset.delta), 1);
    this.showScheduleMonth(date.getFullYear(),date.getMonth()+1);
  },
  jumpScheduleMonth(e){
    const [year,month]=e.detail.value.split('-').map(Number);
    this.showScheduleMonth(year,month);
  },
  showScheduleMonth(year,month){
    const key=year+'-'+String(month).padStart(2,'0');
    this.setData({scheduleYear:year,scheduleMonth:month,scheduleMonthKey:key,scheduleDays:store.monthDays(year,month,[],1),
      scheduleDate:this.data.scheduleDate?.startsWith(key+'-')?this.data.scheduleDate:''});
  },
  pickScheduleDate(e) { if (e.currentTarget.dataset.date) this.setData({ scheduleDate: e.currentTarget.dataset.date }); },
  confirmSchedule() {
    if(!this.data.scheduleDate)return this.toast('请选择穿搭日期');
    try {
      store.schedule(this.data.scheduleDate, this.data.look.id);
      this.refresh();
      this.closeSheet();
      this.toast("已加入穿搭日历");
    } catch (e) {
      this.toast(e.message);
    }
  },
  calendarAdd() {
    if (!this.data.state.looks.length) return this.openPicker({currentTarget:{dataset:{mode:'editor'}}});
    this.setData({ sheet: "calendar-looks" });
  },
  addCalendarLook(e) {
    try {
      store.schedule(this.data.selectedDate, e.currentTarget.dataset.id);
      this.refresh();
      this.closeSheet();
    } catch (err) {
      this.toast(err.message);
    }
  },
  removeCalendarEntry(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: "移除这条穿搭记录？",
      content: "已保存的搭配仍会保留。",
      success: (r) => {
        if (r.confirm)
          this.persist(
            (s) => (s.calendar = s.calendar.filter((e) => e.id !== id)),
          );
      },
    });
  },
};
