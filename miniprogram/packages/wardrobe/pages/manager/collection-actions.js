function collectionSource(state, photos) {
  return photos
    ? {albums: state.albums, items: state.inspirations}
    : {albums: state.outfitAlbums, items: state.looks};
}

module.exports = {
  openCollection() {
    const photos = this.data.inspirationTab === '灵感';
    const {albums, items} = collectionSource(this.data.state, photos);
    const populated = new Set(items.map(item => item.album));
    this.setData({
      collectionPhotos: photos, collectionAlbum: albums.find(name => populated.has(name)) || albums[0],
      collectionOccasion: '', collectionSelecting: false, collectionChecked: {}, collectionCount: 0,
    });
    this.go('outfit-collection', photos ? '收藏灵感' : '收藏');
    this.refreshCollection();
  },
  refreshCollection() {
    const { state, collectionPhotos, collectionOccasion, collectionChecked } = this.data;
    const {albums, items} = collectionSource(state, collectionPhotos);
    const album = albums.includes(this.data.collectionAlbum) ? this.data.collectionAlbum : albums[0];
    const cards = items.filter(item => item.album === album && (collectionPhotos || !collectionOccasion || item.occasion === collectionOccasion));
    const checked = Object.fromEntries(cards.filter(item => collectionChecked[item.id]).map(item => [item.id, true]));
    this.setData({collectionAlbums: albums, collectionAlbum: album, collectionCards: cards, collectionChecked: checked, collectionCount: Object.keys(checked).length});
  },
  chooseCollectionAlbum(e) {
    this.setData({collectionAlbum: e.currentTarget.dataset.name, sheet: ''});
    this.refreshCollection();
  },
  openCollectionOccasions() {
    this.setData({sheet: 'collection-occasion', draftCollectionOccasion: this.data.collectionOccasion});
  },
  applyCollectionOccasion() {
    this.setData({collectionOccasion: this.data.draftCollectionOccasion, sheet: ''});
    this.refreshCollection();
  },
  toggleCollectionSelection() {
    this.setData({collectionSelecting: !this.data.collectionSelecting, collectionChecked: {}, collectionCount: 0, sheet: ''});
  },
  tapCollectionItem(e) {
    if (!this.data.collectionSelecting) {
      return this.data.collectionPhotos ? this.previewInspiration(e) : this.openLook(e);
    }
    const id = e.currentTarget.dataset.id;
    const checked = {...this.data.collectionChecked};
    if (checked[id]) delete checked[id];
    else checked[id] = true;
    this.setData({collectionChecked: checked, collectionCount: Object.keys(checked).length});
  },
  moveCollectionItems(e) {
    const album = e.currentTarget.dataset.name;
    const {collectionChecked, collectionCount} = this.data;
    if (!collectionCount) return;
    if (this.persist(state => {
      const {albums, items} = collectionSource(state, this.data.collectionPhotos);
      if (!albums.includes(album)) throw Error('分类已更改');
      for (const item of items) if (collectionChecked[item.id]) item.album = album;
    })) {
      this.toggleCollectionSelection();
      this.toast('已移到' + album);
    }
  },
  deleteCollectionItems() {
    const {collectionChecked, collectionCount, collectionPhotos} = this.data;
    if (!collectionCount) return;
    wx.showModal({
      title: '删除这' + collectionCount + (collectionPhotos ? '张灵感图片？' : '套搭配？'),
      content: collectionPhotos ? '所选图片将从收藏灵感中删除。' : '所选搭配及关联的行程将一并删除。',
      confirmText: '删除', confirmColor: '#c43d36',
      success: result => {
        if (result.confirm && this.persist(state => {
          if (collectionPhotos) {
            state.inspirations = state.inspirations.filter(photo => !collectionChecked[photo.id]);
            return;
          }
          state.looks = state.looks.filter(look => !collectionChecked[look.id]);
          state.calendar = state.calendar.filter(entry => !collectionChecked[entry.lookId]);
        })) this.toggleCollectionSelection();
      },
    });
  },
};
