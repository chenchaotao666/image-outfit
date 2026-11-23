const test = require("node:test"),
  assert = require("node:assert/strict");
const model = require("../miniprogram/packages/wardrobe/utils/closet-store");
const statistics = require("../miniprogram/packages/wardrobe/utils/closet-statistics");

test("closet statistics distinguish garment distribution from outfit occasions", () => {
  const summary = statistics.summarize({items:[{category:"内搭",color:"白色",season:"夏季"},{category:"内搭",color:"黑色",season:"冬季"}],looks:[{occasion:"都市休闲"},{occasion:"商务职场"}]});
  assert.equal(summary.itemLegend[0].percent, 100);
  assert.equal(summary.occasionLegend.length, 2);
  assert.equal(summary.occasionLegend[0].percent, 50);
  assert.equal(summary.subcategoryRanking[0].name, "未分类");
  assert.deepEqual(statistics.summarize({items:[],looks:[]}).colorRanking, []);
});
test("wardrobe conditional expressions use native WXML binding syntax", () => {
  const fs = require("node:fs"), path = require("node:path");
  const directory = "miniprogram/packages/wardrobe/pages/manager/views";
  for (const file of fs.readdirSync(directory)) {
    const source = fs.readFileSync(path.join(directory, file), "utf8");
    for (const match of source.matchAll(/wx:if="([^"]+)"/g)) assert.ok(match[1].startsWith("{{") && match[1].endsWith("}}"), file);
    for (const match of source.matchAll(/{{([\s\S]*?)}}/g)) assert.ok(!match[1].includes("\n"), "Keep WXML string expressions intact: " + file);
  }
});
function reset() {
  const values = new Map();
  global.wx = {
    getStorageSync: (k) => structuredClone(values.get(k)),
    setStorageSync: (k, v) => values.set(k, structuredClone(v)),
  };
  return values;
}
test("default wardrobe categories can be hidden but only custom categories can be renamed or deleted", () => {
  reset();
  const page = {
    ...require("../miniprogram/packages/wardrobe/pages/manager/wardrobe-actions"),
    ...require("../miniprogram/packages/wardrobe/pages/manager/settings-actions"),
    data: {menuCategory: "category-0", menuChild: ""},
    setData(values) { Object.assign(this.data, values); },
    refresh() { this.data.state = model.read(); this.data.categories = this.data.state.categories; },
    persist(change) { model.update(change); this.refresh(); return true; },
    closeSheet() { this.data.sheet = ""; },
    toast(message) { this.notice = message; }
  };
  page.refresh();
  for (const child of ["", "风衣"]) {
    page.data.menuChild = child;
    page.renameCategory();
    assert.match(page.notice, /不能修改/);
    page.setData({renameKind: child ? "subcategory-edit" : "category-edit", renameValue: "尝试改名"});
    page.saveRename();
    assert.match(page.notice, /不能修改/);
    page.deleteCategory();
    assert.match(page.notice, /不能删除/);
  }
  assert.equal(page.data.categories[0].name, "外套");
  assert.ok(page.data.categories[0].children.includes("风衣"));
  page.toggleCategoryVisibility();
  assert.ok(!model.visibleChildren(page.data.categories[0]).includes("风衣"));
  page.toggleCategoryVisibility();
  assert.ok(model.visibleChildren(page.data.categories[0]).includes("风衣"));
  page.addSubcategory();
  page.data.renameValue = "自建外套";
  page.saveRename();
  page.data.menuChild = "自建外套";
  page.renameCategory();
  page.data.renameValue = "通勤外套";
  page.saveRename();
  assert.ok(page.data.categories[0].children.includes("通勤外套"));
  page.data.menuChild = "通勤外套";
  page.deleteCategory();
  assert.ok(!page.data.categories[0].children.includes("通勤外套"));
});
test("wardrobe persists independently and filters category, season and search together", () => {
  const values = reset();
  values.set("yanchuang.reports.v1", [{ id: "report" }]);
  model.addItem({
    image: "photo.jpg",
    name: "  白衬衫  ",
    category: "内搭",
    season: "四季",
    color: "白色",
    brand: "品牌",
  });
  model.addItem({
    image: "coat.jpg",
    name: "冬季大衣",
    category: "外套",
    season: "冬季",
    color: "黑色",
  });
  const state = model.read();
  assert.equal(state.items.length, 2);
  assert.equal(
    model.filterItems(state.items, {
      category: "内搭",
      season: "夏季",
      query: "品牌",
    })[0].name,
    "白衬衫",
  );
  assert.equal(
    model.filterItems(state.items, { category: "内搭", color: "黑色" }).length,
    0,
  );
  model.removeItems([state.items[0].id]);
  assert.equal(model.read().items.length, 1);
  assert.deepEqual(values.get("yanchuang.reports.v1"), [{ id: "report" }]);
});
test("legacy outfit groups retain their members as selectable albums", () => {
  const storage = reset();
  const looks = Array.from({length: 6}, (_, id) => ({id, album: "默认分类", favorite: id < 2}));
  storage.set("yanchuang.wardrobe.v1", {version: 1, favoriteAlbums: ["默认分类", "通勤"], looks});
  const state = model.read();
  assert.deepEqual(state.outfitAlbums, ["默认分类", "通勤", "自建搭配"]);
  assert.deepEqual(state.looks.map(look => look.album), ["默认分类", "默认分类", ...Array(4).fill("自建搭配")]);
  const saved = model.saveLook({layers: [{image: "shirt.jpg"}]}, "自建搭配");
  assert.equal(saved.album, "自建搭配");
  model.update(s => {
    s.outfitAlbums = s.outfitAlbums.map(name => name === "自建搭配" ? "周末" : name);
    for (const look of s.looks) if (look.album === "自建搭配") look.album = "周末";
  });
  assert.equal(model.read().looks.filter(look => look.album === "周末").length, 5);
  assert.ok(!model.read().outfitAlbums.includes("自建搭配"));
});
test("saved layouts survive source garment removal and calendar scheduling is idempotent", () => {
  reset();
  model.addItem({ image: "photo.jpg", name: "衬衫", category: "内搭" });
  const item = model.read().items[0],
    look = model.saveLook({
      layers: [{ itemId: item.id, image: item.image, x: 10, y: 20, width: 40 }],
      name: "通勤",
    });
  model.removeItems([item.id]);
  model.schedule("2026-11-18", look.id);
  model.schedule("2026-11-18", look.id);
  assert.equal(model.read().looks[0].layers[0].image, "photo.jpg");
  assert.equal(model.read().calendar.length, 1);
  assert.throws(() => model.schedule("2026-11-18", "missing"));
});
test("calendar aligns Sunday-first and handles leap years", () => {
  const days = model.monthDays(2024, 2, []);
  assert.equal(days.filter((d) => d.day).length, 29);
  assert.equal(days[4].day, 1);
  assert.equal(model.monthDays(2026, 11, [])[0].day, 1);
  assert.equal(
    model
      .monthDays(2026, 11, [{ date: "2026-11-18" }])
      .find((d) => d.day === 18).count,
    1,
  );
});
