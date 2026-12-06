const {gridGuides} = require('../../utils/outfit-templates');
const workspace = require('./workspace');
const documents = require('../../../../shared/account-document');
const { data, onShow, onUnload, ...actions } = workspace;

Component({
  properties: { destination: Object, night: Boolean },
  data,
  observers: {
    'layout, canvasItems, showTemplate'(layout, pieces, visible) {
      if(!visible || (layout !== 0 && layout !== 1))return;
      this.setData({guideCells:gridGuides(layout,pieces || [])});
    },
    destination(entry) {
      if (this.mounted && entry) this.activate(entry);
    },
    'accountReady, view, tab, sheet, selectMode'(ready, view, tab, sheet, selecting) {
      if (!this.mounted || !this.data.destination) return;
      this.triggerEvent('menustate', { visible: !ready || (view === 'main' && tab !== 'mine' && !sheet && !selecting) });
    }
  },
  lifetimes: {
    attached() {
      this.mounted = true;
      if (this.data.destination) this.activate(this.data.destination);
    },
    detached() { this.mounted = false; onUnload.call(this); }
  },
  pageLifetimes: {
    show() { if (this.data.destination) onShow.call(this); }
  },
  methods: {
    ...actions,
    activate(entry) {
      this.entry = entry;
      if (!this.data.accountReady) { this.loadAccount(); return; }
      const recordsChanged = this.profileVersion !== documents.version('bangda') ||
        this.wardrobeVersion !== documents.version('wardrobe');
      if (recordsChanged) this.readProfile();
      if (entry.action || entry.look) {
        this.history = [];
        this.setData({ view:'main', sheet:'', selectMode:false });
        this.enterWorkspace();
      } else {
        const tab = entry.tab === 'shop' && this.data.tab === 'products' ? 'products' : entry.tab;
        if (this.data.view === 'main' && this.data.tab === tab && !this.data.sheet && !this.data.selectMode && !this.deepEntry) {
          if (recordsChanged) this.refresh();
          return;
        }
        this.setTab({ currentTarget:{ dataset:{ tab } } });
      }
    }
  }
});
