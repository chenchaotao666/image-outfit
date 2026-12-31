# 穿搭照片分析

## Codex 对话分析

直接在 Codex 里说「用对话分析第 2 页接下来的 5 张」。只从 `images/musinsa/page-数字/` 读取图片，结果保存到 `images/musinsa-data/outfits.json`，续跑也读取这个文件。由 Codex 逐张查看原图，脚本仅在本地选图和写入，不调用 DeepSeek。一次只运行一个写入流程，避免与筛选或其他分析同时进行。

1. 用 `node scripts/分析图片信息/analyze-outfits-chat.cjs next --page 2 --limit 5` 取待处理路径和 SHA-256。省略页码会跨页，默认取 5 张。跳过所有来源中版本和哈希匹配的成功记录。
2. 用 `node scripts/分析图片信息/analyze-outfits-chat.cjs options` 查看候选值。逐张看原图，只记录主体清楚可见的上装、外套、下装和裙装，内搭与外套分开。无适用单品时填空数组，打不开的图片跳过。
3. 将每条原始路径和哈希连同 `items` 写入临时 UTF-8 JSON 数组。每件填写 name、category、subcategory、color，可补充 shade、seasons、fabric、pattern、fit、length、sleeve、thickness、temperature、style、occasion、tags。seasons、fabric、style、occasion、tags 为数组，temperature 为估计摄氏整数范围如 [12,22]。未知省略。
4. 用 `node scripts/分析图片信息/analyze-outfits-chat.cjs record 临时文件.json` 校验并保存整批，再清理临时文件。来源标记为 codex-chat。重复执行 next 可续跑。DeepSeek 脚本和原筛选脚本仍使用 `images/no-logo/outfits.json`，两个结果文件独立更新。
