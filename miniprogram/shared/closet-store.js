const documents = require('./account-document');
const KEY = "yanchuang.wardrobe.v1";
const groups = [
  ["外套", "大衣", "风衣", "西装", "羽绒服", "开衫", "夹克"],
  ["内搭", "T恤", "衬衫", "卫衣", "毛衣", "内衣", "吊带", "袜子", "连衣裙", "其它"],
  ["下装", "短裤", "西装裤", "牛仔裤", "休闲裤", "运动裤", "长裤", "半裙", "背带裤"],
  ["鞋子", "休闲鞋", "运动鞋", "凉/拖鞋", "皮鞋", "高跟鞋", "靴子", "其它"],
  ["包包", "钱包", "单肩包", "手拎包", "背包", "其它包"],
  ["配饰", "帽子", "头饰", "胸针", "耳饰", "戒指", "项链", "墨镜", "围/丝巾/领带", "腰带", "手链", "手表", "手套"],
  ["彩妆", "底妆", "眉笔", "眼影", "腮红", "口红/唇膏", "睫毛膏", "化妆工具"],
];
const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function defaultChildren(category) {
  if (category.defaultChildren) return category.defaultChildren;
  const original = groups[Number(category.id.replace(/^category-/, ''))];
  return original ? category.children.filter(name => original.slice(1).includes(name)) : [];
}
function isDefaultCategory(category, child) {
  return /^category-\d+$/.test(category.id) && (!child || defaultChildren(category).includes(child));
}
function visibleChildren(category) {
  return category ? category.children.filter(name => !category.hiddenChildren?.includes(name)) : [];
}
function empty() {
  return {
    version: 1,
    profile: { name: "温凉", avatar: "" },
    settings: {
      name: "我的衣橱",
      skin: "minimal",
      city: "东莞",
      season: "四季",
    },
    categories: groups.map((g, i) => ({
      id: "category-" + i,
      name: g[0],
      children: g.slice(1),
    })),
    items: [],
    nextGarmentNumber: 1,
    looks: [],
    inspirations: [],
    albums: ["默认分类"],
    outfitAlbums: ["默认分类", "自建搭配"],
    calendar: [],
    feedback: [],
  };
}
function read(raw = documents.read('wardrobe')) {
  if (!raw || raw.version !== 1) return empty();
  const state = Object.assign(empty(), raw);
  if (Array.isArray(state.stylistChats)) {
    state.stylistChats = state.stylistChats.map(chat => {
      if (!Array.isArray(chat?.messages)) return chat;
      const messages = chat.messages.map(message =>
        message?.role === 'assistant' && typeof message.content === 'string'
          ? {...message, content: message.content.replace(/小素/g, '小奇')}
          : message);
      return {...chat, messages};
    });
  }
  if (!Array.isArray(raw.outfitAlbums)) {
    // Older versions displayed every unstarred look under 自建搭配 regardless of its stored album.
    state.outfitAlbums = [...new Set(["默认分类", ...(raw.favoriteAlbums || []), "自建搭配"])];
    state.looks = state.looks.map(look => ({
      ...look,
      album: look.favorite ? (state.outfitAlbums.includes(look.album) ? look.album : "默认分类") : "自建搭配",
    }));
    delete state.favoriteAlbums;
  }
  // Number older garments in their original insertion order, including during offline reads.
  let nextNumber = state.items.reduce((next, item) => Math.max(next, (Number(item.number) || 0) + 1), state.nextGarmentNumber || 1);
  state.items = state.items.slice().reverse().map(item => item.number ? item : {...item, number:nextNumber++}).reverse();
  state.nextGarmentNumber = nextNumber;
  return state;
}
function memberProfile(communityProfile = {}, saved = documents.read('wardrobe')?.profile || {}) {
  const legacyAvatar = (communityProfile.avatar || '').startsWith('/packages/') ? '' : communityProfile.avatar;
  return {name: saved.name || communityProfile.name || '温凉', avatar: saved.avatar || legacyAvatar || ''};
}
function write(state) {
  try {
    documents.write('wardrobe', state);
  } catch (error) {
    if (error.name === 'QuotaExceededError' || /quota|exceed|storage.*limit/i.test(error.message || error.errMsg || '')) {
      throw Error('衣橱保存失败：可用存储空间不足，当前编辑内容仍保留，请释放设备空间后重试');
    }
    throw error;
  }
  return state;
}
function update(fn) {
  const state = read();
  fn(state);
  return write(state);
}
function addItem(draft) {
  return addItems([draft]);
}
function addItems(drafts) {
  const items = drafts.map(draft => {
    if (!draft.image) throw Error("请先选择服饰照片");
    if (!String(draft.name || "").trim()) throw Error("请填写服饰名称");
    return {...draft, name:draft.name.trim(), id:uid(), createdAt:Date.now()};
  });
  return update(state => {
    for (const item of items) item.number = state.nextGarmentNumber++;
    state.items.unshift(...items);
  });
}
function removeItems(ids) {
  return update((s) => {
    s.items = s.items.filter((i) => !ids.includes(i.id));
  });
}
function filterItems(
  items,
  {
    category = "全部",
    season = "四季",
    color = "",
    query = "",
    sort = "最新上传",
  } = {},
) {
  const filtered = items.filter(
    (i) =>
      (category === "全部" || i.category === category) &&
      (season === "四季" || i.season === "四季" || i.season === season || (i.seasons || []).includes(season)) &&
      (!color || i.color === color) &&
      (!query ||
        [i.name, i.category, i.subcategory, i.brand, i.notes, i.tags, i.location]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase())),
  );
  return filtered
    .slice()
    .sort((a, b) =>
      sort === "最早上传"
        ? a.createdAt - b.createdAt
        : sort === "名称排序"
          ? a.name.localeCompare(b.name, "zh")
          : b.createdAt - a.createdAt,
    );
}
function categoryCover(name) {
  const covers = { '内搭':'inside', '下装':'bottoms', '鞋子':'shoes', '包包':'bags', '配饰':'accessories', '彩妆':'makeup' };
  const photo = Object.prototype.hasOwnProperty.call(covers, name) ? covers[name] : 'all';
  // The category-specific photos already include their centered bilingual titles.
  return {
    image: '/assets/closet-covers/category-' + photo + '.webp',
    title: photo === 'all' ? name || '全部' : '',
    subtitle: name === '外套' ? 'Outerwear' : 'My wardrobe'
  };
}
function saveLook(draft, album, remakeLookId) {
  if (!draft.layers.length) throw Error("请先添加搭配单品");
  let look;
  update(s => {
    if (album && !s.outfitAlbums.includes(album)) throw Error("搭配分类已更改，请重新选择");
    if (remakeLookId) {
      const index = s.looks.findIndex(saved => saved.id === remakeLookId);
      if (index < 0) throw Error("原搭配已删除");
      const original = s.looks[index];
      look = {...original, ...draft, album: album || original.album, favorite: Boolean(album) || original.favorite};
      s.looks[index] = look;
    } else {
      look = {...draft, id: uid(), createdAt: Date.now(), favorite: Boolean(album),
        album: album || (s.outfitAlbums.includes("自建搭配") ? "自建搭配" : "默认分类")};
      s.looks.unshift(look);
    }
  });
  return look;
}
function schedule(date, lookId, replacedIds = []) {
  const parsed = new Date(date + "T12:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  )
    throw Error("请选择有效日期");
  return update((s) => {
    if (!s.looks.some((l) => l.id === lookId)) throw Error("搭配不存在");
    s.calendar = s.calendar.filter(
      (e) => !(e.date === date && (e.lookId === lookId || replacedIds.includes(e.id))),
    );
    s.calendar.push({ date, lookId, id: uid() });
  });
}
function monthDays(year, month, calendar, weekStart = 0) {
  const first = (new Date(year, month - 1, 1).getDay() - weekStart + 7) % 7,
    count = new Date(year, month, 0).getDate(),
    days = Array.from({ length: first }, (_, i) => ({
      key: "blank-" + i,
      day: "",
      date: "",
    }));
  for (let d = 1; d <= count; d++) {
    const date = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    days.push({
      key: date,
      date,
      day: d,
      count: calendar.filter((e) => e.date === date).length,
    });
  }
  return days;
}
function stats(state) {
  const total = state.items.length;
  return state.categories
    .map((c) => ({
      name: c.name,
      count: state.items.filter((i) => i.category === c.name).length,
    }))
    .map((c) => ({
      ...c,
      percent: total ? Math.round((c.count / total) * 100) : 0,
    }));
}
module.exports = {
  MAX_OUTFIT_ITEMS: 8,
  defaultChildren,
  isDefaultCategory,
  visibleChildren,
  categoryCover,
  KEY,
  uid,
  empty,
  memberProfile,
  read,
  write,
  update,
  addItem,
  addItems,
  removeItems,
  filterItems,
  saveLook,
  schedule,
  monthDays,
  stats,
};
