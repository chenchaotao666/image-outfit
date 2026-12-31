# 筛选站立穿搭照

默认使用当前聊天看图。脚本只列出本地路径、记录判断和移动文件，不会调用模型、启动新会话或自动向聊天发送图片。请在能读取本项目的聊天里让助手逐批看图。无需提前运行衣物分析。

```powershell
# 列出第一页下一批图片，去掉 --page 1 即可跨页
node scripts/filter-outfits.cjs --page 1
# 助手看完后按顺序记录，每张一个字符，以下仅为四张示例
node scripts/filter-outfits.cjs --record LLLK
# 确认报告后移出第一页所有已标记 remove 的图片
node scripts/filter-outfits.cjs --page 1 --apply
# 恢复第一页
node scripts/filter-outfits.cjs --page 1 --restore
```

每批最多 24 张，可加 `--limit 10` 缩小批次。新批次会覆盖未记录的清单，请先记录上一批。K 保留，S 非站立或无主体，U 上身不全，L 下身不全，? 待复核。报告为 `images/no-logo/pose-filter-chat.json`。重复列出时跳过已记录且未变化的图片。应用范围由页码决定，包含所选页面全部已记录结果。

仅显式指定 `--provider deepseek` 才使用旧版付费接口及独立报告 `pose-filter.json`，应用和恢复也需指定相同方式。

保留 keep（站立且能看清肩到腰、腰胯到至少膝部，允许裁掉头脚和穿连衣裙）。移出 remove（半身、坐蹲躺等）。review 和 error 留在原处等待复核。若要保留误判图片，应用前将其 action 改成 review。

应用和恢复均不调模型。移出的图片和对应分析记录保存在 `images/no-logo/.filtered/`，保留报告以便恢复。操作期间请勿同时运行批量分析、去标或其他筛选进程。下载清单和原始 musinsa 目录保持原样。
