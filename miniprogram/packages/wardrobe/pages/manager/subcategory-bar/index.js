Component({
  properties: { category: String, names: Array, selected: String },
  data: { visibleCount: -1, open: false },
  observers: {
    category() { if (this.data.open) this.setData({ open: false }); },
    'names, selected'() { this.measure(); }
  },
  lifetimes: {
    ready() { this.barReady = true; this.measure(); },
    detached() { this.barReady = false; }
  },
  pageLifetimes: {
    resize() { this.measure(); }
  },
  methods: {
    measure() {
      if (!this.barReady) return;
      const revision = this.measureRevision = (this.measureRevision || 0) + 1;
      wx.nextTick(() => {
        if (!this.barReady || revision !== this.measureRevision) return;
        const query = this.createSelectorQuery();
        query.select('.labels').boundingClientRect();
        query.selectAll('.label').boundingClientRect();
        query.select('.more').boundingClientRect();
        query.exec(([row, labels, more]) => {
          if (!this.barReady || revision !== this.measureRevision || !row?.width || !labels?.length || !more) return;
          const overflows = labels[labels.length - 1].right > row.right;
          const visibleCount = overflows ? labels.filter(label => label.right <= more.left).length : labels.length;
          if (visibleCount !== this.data.visibleCount) this.setData({ visibleCount, open: false });
        });
      });
    },
    toggle() { this.setData({ open: !this.data.open }); },
    close() { this.setData({ open: false }); },
    choose(e) {
      if (this.data.open) this.setData({ open: false });
      this.triggerEvent('select', { name: e.currentTarget.dataset.name });
    }
  }
});
