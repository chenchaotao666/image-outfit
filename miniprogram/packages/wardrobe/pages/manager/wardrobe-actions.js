const store = require("../../utils/closet-store");
const photo = require('../../utils/closet-photo');
async function saveDraftPhotos(drafts, files) {
  const items = [];
  for (const draft of drafts) {
    const item = {...draft, name:draft.name || draft.subcategory || draft.category};
    // Restore uses the source while editing. The wardrobe only needs the final picture.
    delete item.originalImage;
    const path = item.image;
    if (files.has(path) || path?.startsWith('data:image/')) {
      if (!files.get(path)) files.set(path, await photo.save(path));
      item.image = files.get(path);
    }
    items.push(item);
  }
  return items;
}
function newGarment(image) {
  return { image, name:'', category:'', subcategory:'', color:'', season:'', seasons:[],
    brand:'', price:'', notes:'', rating:3 };
}
function garmentError(draft, manualEntry) {
  if (!manualEntry) {
    if (!draft.category) return '请选择分类';
    if (!draft.color) return '请选择颜色';
    if (!draft.season) return '请选择季节';
  }
  if (draft.price && (!Number.isFinite(Number(draft.price)) || Number(draft.price) < 0)) return '请填写有效价格';
  return '';
}
module.exports = {
  chooseCategory(e) {
    this.setData({ category: e.currentTarget.dataset.name, query: "" });
    this.refresh();
  },
  search(e) {
    this.setData({ query: e.detail.value });
    this.refresh();
  },
  chooseFilter(e) {
    this.setData({
      [e.currentTarget.dataset.field]: e.currentTarget.dataset.value,
    });
  },
  applyFilter() {
    this.closeSheet();
    this.refresh();
  },
  applyCategoryFilter(e) {
    this.setData({ category: e.currentTarget.dataset.value, query: '' });
    this.applyFilter();
  },
  resetFilter() {
    this.setData({ season: "四季", color: "", sort: "最新上传", query: "" });
    this.refresh();
  },
  showCatalog() {
    this.go("catalog", "全部单品");
    this.setData({ category: "全部" });
    this.refresh();
  },
  toggleSelect() {
    this.setData({ selecting: !this.data.selecting, selected: [] });
    this.refresh();
  },
  selectItem(e) {
    const id = e.currentTarget.dataset.id;
    if (this.data.selecting) {
      const ids = this.data.selected,
        selected = ids.includes(id)
          ? ids.filter((x) => x !== id)
          : ids.concat(id);
      this.setData({
        selected,
        outfitSelection: this.data.state.items.filter((item) => selected.includes(item.id)),
        visibleItems: this.data.visibleItems.map((i) => ({
          ...i,
          selected: selected.includes(i.id),
        })),
      });
    } else {
      this.setData({ detail: this.data.state.items.find((i) => i.id === id) });
      this.go("item", "服饰详情");
    }
  },
  removeSelected() {
    if (!this.data.selected.length) return this.toast("请先选择单品");
    wx.showModal({
      title: "删除所选服饰？",
      content: "删除后无法恢复；已保存搭配中的照片会保留。",
      confirmColor: "#333333",
      success: (r) => {
        if (r.confirm) {
          try {
            store.removeItems(this.data.selected);
            this.setData({ selected: [], selecting: false });
            this.refresh();
          } catch (e) {
            this.toast("删除失败，请重试");
          }
        }
      },
    });
  },
  tutorialChange(event) {
    this.setData({ tutorialStep: event.detail.current });
  },
  upload() {
    this.setData({ uploadType: "item", sheet: "upload" });
  },
  uploadInspiration(e) {
    this.setData({
      uploadType: "inspiration",
      uploadAlbum: e.currentTarget.dataset.album || "默认分类",
      sheet: "upload",
    });
  },
  choosePhoto(e) {
    const recognize = this.recognizeOnPick;
    this.recognizeOnPick = false;
    const manualEntry = Boolean(e.currentTarget.dataset.manual);
    const source = e.currentTarget.dataset.source || "album";
    const type = this.data.uploadType || 'item';
    this.closeSheet();
    wx.chooseMedia({
      count: source === "album" && type === "item" ? 9 : 1,
      mediaType: ["image"],
      sourceType: [source],
      success: async (r) => {
        this.setData({ busy: true });
        try {
          const files = r.tempFiles?.length ? r.tempFiles : r.tempFilePaths || [];
          const paths = files.map(file => typeof file === 'string' ? file : file?.tempFilePath || file?.path);
          if (!paths.length || paths.some(path => !path)) return this.toast('未能读取所选照片，请重新选择');
          if (type === 'item') {
            this.uploadPhotoFiles = new Map();
            this.recognizedDraftValues=new Map();
            this.autoRecognizeBatch=Boolean(recognize);
            const drafts = paths.map(path => newGarment(this.stageUploadPhoto(path)));
            this.setData({manualEntry,recognitionPreview:Boolean(recognize),showRecognitionDetails:false,showPhotoTools:false,uploadDrafts:source === 'album' ? drafts : [], uploadIndex:0,
              draft:drafts[0], editingId:'', uploadMore:false});
            this.go('upload',recognize ? 'AI 识别结果' : '添加衣物');
            this.refreshUpload();
            if(recognize && type==='item'){this.setData({busy:false});await this.analyzeUploadPhoto();}
            return;
          }
          if (type === 'replacement') {
            this.cancelPhotoEditor();
            this.retryCutout = null;
            const draft = {...this.data.draft,image:this.stageUploadPhoto(paths[0]),originalImage:''};
            this.clearRecognizedValues(draft,this.data.draft.originalImage || this.data.draft.image);
            draft.recognized=false;
            this.setData({draft});
            this.refreshUpload();
            return;
          }
          const image = await photo.save(paths[0]);
          if (type === "avatar") {
            this.persist((s) => { s.profile = { ...this.data.state.profile, avatar: image }; });
            this.setData({sheet: "profile"});
            return;
          }
          if (type === "feedback") {
            this.setData({feedbackImages: (this.data.feedbackImages || []).concat(image).slice(0, 4)});
            return;
          }
          if (type === "inspiration") {
            this.persist((s) =>
              s.inspirations.unshift({
                id: store.uid(),
                image,
                album: this.data.uploadAlbum,
                createdAt: Date.now(),
              }),
            );
            this.toast("灵感已保存");
          }
        } catch (err) {
          console.warn('衣橱选图失败', err?.errMsg || err?.message);
          this.toast(err?.message || "照片读取失败，请重新选择");
        } finally {
          this.setData({ busy: false });
        }
      },
      fail: (e) => {
        if (!/cancel/.test(e.errMsg || ""))
          this.toast("无法读取照片，请检查相册或相机权限");
      },
    });
  },
  editItem() {
    this.uploadPhotoFiles = new Map();
    this.setData({
      draft: { ...this.data.detail },
      uploadDrafts: [], uploadIndex: 0,
      editingId: this.data.detail.id,
      uploadMore: false,
    });
    this.go("upload", "编辑服饰");
    this.refreshUpload();
  },
  draftChoice(e) {
    this.setData({
      ["draft." + e.currentTarget.dataset.field]: e.currentTarget.dataset.value,
    });
    if (e.currentTarget.dataset.field === "category")
      this.setData({ "draft.subcategory": "" });
  },
  async saveItem() {
    if (this.data.screen !== 'upload' || this.data.busy || this.data.analysisStatus) return;
    if (this.data.editingPhoto && !(await this.confirmPhoto())) return;
    try {
      const { manualEntry } = this.data;
      const draft = this.data.draft;
      const current = manualEntry ? {...draft, name:draft.name?.trim() || draft.subcategory || draft.category || '未命名衣物'} : draft;
      const drafts = !manualEntry && !this.data.recognitionPreview && this.data.uploadDrafts.length ? this.data.uploadDrafts : [current];
      for (const [index,draft] of drafts.entries()) {
        const error = garmentError(draft, manualEntry);
        if (error) {
          if (drafts.length === 1) return this.toast(error);
          this.selectBatchDraft(index);
          wx.pageScrollTo({scrollTop:0,duration:0});
          return this.toast('第' + (index+1) + '件：' + error);
        }
      }
      this.setData({busy:true});
      const files = this.uploadPhotoFiles || (this.uploadPhotoFiles = new Map());
      const items = await saveDraftPhotos(drafts, files);
      if (this.data.editingId) {
        store.update((s) => {
          const at = s.items.findIndex((i) => i.id === this.data.editingId);
          if (at >= 0) s.items[at] = items[0];
        });
        this.setData({ detail: items[0] });
      } else store.addItems(items);
      if ((this.data.manualEntry || this.data.recognitionPreview) && this.data.uploadIndex + 1 < this.data.uploadDrafts.length) {
        this.setData({busy:false});
        return this.nextRecognitionDraft();
      }
      this.endBatchUpload();
      this.refresh();
      this.toast("服饰已保存");
      const outfitReturn = (this.stack || []).findIndex((entry) => entry.screen === "outfit-select");
      if (outfitReturn >= 0) {
        const previous = this.stack[outfitReturn];
        this.stack = this.stack.slice(0, outfitReturn);
        this.setData({ ...previous, sheet: "", selecting: true });
        this.refresh();
        wx.pageScrollTo({ scrollTop: 0, duration: 0 });
        return;
      }
      this.stack = [];
      this.setData({ screen: "", tab: "closet", category: "全部" });
      this.refresh();
      wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    } catch (e) {
      this.toast(e.message || "保存失败，请重试");
    } finally {
      if (this.data.busy) this.setData({busy:false});
    }
  },
  deleteItem() {
    wx.showModal({
      title: "删除这件服饰？",
      content: "删除后无法恢复。",
      success: (r) => {
        if (r.confirm) {
          try {
            store.removeItems([this.data.detail.id]);
            this.back();
            this.refresh();
          } catch (e) {
            this.toast("删除失败");
          }
        }
      },
    });
  },
  expandCategory(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({
      expandedCategory: this.data.expandedCategory === id ? "" : id,
    });
  },
  addCategory() {
    this.setData({
      sheet: "rename",
      renameKind: "category",
      renameValue: "",
      renameTitle: "新增分类",
    });
  },
  categoryMenu(e) {
    const {id, child = ''} = e.currentTarget.dataset;
    const category = this.data.categories.find(c => c.id === id);
    if (!category) return;
    const custom = !store.isDefaultCategory(category, child);
    const rows = (child ? 2 : 3) + (custom ? 2 : 0);
    this.openRowMenu(e.currentTarget.id, 24 + 80 * rows, {
      sheet: 'category-menu', menuCategory: id, menuChild: child, menuCustomCategory: custom,
      menuHidden: child ? Boolean(category.hiddenChildren?.includes(child)) : Boolean(category.hidden),
    });
  },
  renameCategory() {
    const c = this.data.categories.find((c) => c.id === this.data.menuCategory);
    if (!c) return;
    if (store.isDefaultCategory(c, this.data.menuChild)) return this.toast('默认分类不能修改');
    this.setData({
      sheet: "rename",
      renameKind: this.data.menuChild ? 'subcategory-edit' : 'category-edit',
      renameTitle: this.data.menuChild ? '修改子分类' : '修改分类',
      renameValue: this.data.menuChild || c.name,
    });
  },
  deleteCategory() {
    const c = this.data.categories.find((c) => c.id === this.data.menuCategory);
    if (!c) return;
    if (store.isDefaultCategory(c, this.data.menuChild)) return this.toast('默认分类不能删除，可以隐藏');
    if (this.data.menuChild) {
      const child = this.data.menuChild;
      if (this.data.state.items.some(i => i.category === c.name && i.subcategory === child)) return this.toast('请先移出此子分类的服饰');
      if (this.persist(s => {
        const group = s.categories.find(g => g.id === c.id);
        group.children = group.children.filter(name => name !== child);
        if (group.hiddenChildren) group.hiddenChildren = group.hiddenChildren.filter(name => name !== child);
      })) this.closeSheet();
      return;
    }
    if (this.data.state.items.some((i) => i.category === c.name))
      return this.toast("请先将此分类的服饰移至其他分类");
    if (this.data.categories.length === 1)
      return this.toast("至少保留一个分类");
    if (
      this.persist(
        (s) => (s.categories = s.categories.filter((g) => g.id !== c.id)),
      )
    )
      this.closeSheet();
  },
  addSubcategory() {
    this.setData({
      sheet: "rename",
      renameKind: "subcategory",
      renameValue: "",
      renameTitle: "新增子分类",
    });
  },
  moveCategory(e) {
    const delta = Number(e.currentTarget.dataset.delta);
    this.persist((s) => {
      const i = s.categories.findIndex((c) => c.id === this.data.menuCategory),
        j = i + delta;
      if (j >= 0 && j < s.categories.length)
        [s.categories[i], s.categories[j]] = [s.categories[j], s.categories[i]];
    });
  },
  subcategoryFilter(e) {
    this.setData({ query: this.data.query === e.detail.name ? '' : e.detail.name });
    this.refresh();
  },
  sortCategories() { this.go('category-sort', '排序'); },
  reorderCategory(e) {
    const { id, child, delta } = e.currentTarget.dataset;
    this.persist(s => {
      const list = child ? s.categories.find(c => c.id === id).children : s.categories;
      const index = child ? list.indexOf(child) : list.findIndex(c => c.id === id);
      const target = index + Number(delta);
      if (index >= 0 && target >= 0 && target < list.length) [list[index], list[target]] = [list[target], list[index]];
    });
  },
  toggleCategoryVisibility() {
    const child = this.data.menuChild;
    if (this.persist(s => {
      const c = s.categories.find(c => c.id === this.data.menuCategory);
      if (!child) c.hidden = !c.hidden;
      else {
        const hidden = c.hiddenChildren || [];
        c.hiddenChildren = hidden.includes(child) ? hidden.filter(name => name !== child) : [...hidden, child];
      }
    })) this.closeSheet();
  },
  categoryHelp() { this.setData({ sheet: 'category-help' }); },
};
