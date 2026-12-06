const previews = require('../../shared/try-on-preview');

Component({
  properties:{
    fittingId:{type:String,value:'',observer:'loadImage'},
    framed:{type:Boolean,value:false},
    cover:{type:Boolean,value:false}
  },
  data:{image:'',error:''},
  methods:{
    async loadImage() {
      const id=this.properties.fittingId;
      this.setData({image:'',error:''});
      if (!id) return;
      try {
        const image=await previews.load(id);
        if (this.properties.fittingId===id) this.setData({image});
      } catch(error) {
        if (this.properties.fittingId===id) this.setData({error:error.message || '试穿图加载失败'});
      }
    }
  }
});
