// 默认验证全部 10 张头像，可在命令末尾追加样本编号。
const { runPortraitTests } = require('../头像回归.live.cjs');

runPortraitTests(['dynamics'], '造型动静');
