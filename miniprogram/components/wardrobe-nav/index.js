const { tabs } = require('../../shared/wardrobe-navigation');
Component({
  properties: { active: String, inFlow: Boolean, night: Boolean },
  data: { tabs },
  methods: {
    select(e) {
      const tab = e.currentTarget.dataset.tab;
      if (tab !== this.data.active) this.triggerEvent('select', { tab });
    }
  }
});
