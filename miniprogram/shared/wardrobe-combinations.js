const pairFamilies=['上装','下装'];

function wardrobeCombinations(items,recent=[]){
  const [tops,bottoms]=pairFamilies.map(family=>items.filter(item=>item?.id && item.family===family));
  const total=tops.length*bottoms.length;
  const start=Math.floor(Math.random()*total);
  const cards=[];
  for(let i=0;i<Math.min(total,80);i++){
    const index=(start+i)%total;
    const pieces=[tops[index%tops.length],bottoms[Math.floor(index/tops.length)]];
    const ids=pieces.map(item=>item.id);
    const key=JSON.stringify([...ids].sort());
    cards.push({key,ids,title:pieces.map(item=>item.subcategory||item.family).join(' × '),photos:[],score:0,rank:Math.random()});
  }
  const seen=new Set(recent);
  return cards.sort((a,b)=>Number(seen.has(a.key))-Number(seen.has(b.key))||b.rank-a.rank);
}
module.exports={wardrobeCombinations,pairFamilies};
