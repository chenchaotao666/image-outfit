# 穿搭照片分析

[Codex 对话分析使用说明](./分析图片信息/README.md)

## DeepSeek 接口分析

在项目根目录运行。脚本读取项目的 `.env`，使用现有 DeepSeek 识别接口，每张未缓存的图片单独发送并按接口用量计费。只扫描 `images/no-logo/page-数字/` 直属的 JPG、JPEG 和 PNG。只写入 `images/no-logo/outfits.json`，不修改照片或数据库。

PowerShell 中推荐直接用 Node，避免 npm.ps1 吞掉参数名。也可用 npm.cmd run analyze:outfits -- --page 1 --limit 10。

```powershell
# 新分析最多 10 张
node scripts/analyze-outfits.cjs --limit 10
# 只处理 page-00001
node scripts/analyze-outfits.cjs --page 1
# 处理所有剩余图片，默认并发 3，可设置 1 到 10
node scripts/analyze-outfits.cjs --jobs 3
```

每完成一张就替换一次结果文件。按项目相对路径、实际文件 SHA-256 和模型名判断是否跳过，失败记录下次重试。同一时间只运行一个实例。按页续跑保留其他页面的数据，移走的文件也会保留记录，入库前需核对路径。修改识别规则后如需全量重算，可先把旧结果改名备份。

## 文件与推荐

新版识别结果带有 `analysisVersion: 2`。首次处理旧版记录时会重新调用接口并计费。单品属性沿用衣橱选项，季节用 `seasons` 数组，材质、风格和场景用 ` · ` 连接。单品 `tags` 为自由标签数组。适穿温度 `temperature` 为估计范围（如 `12°C ~ 22°C`），无法估计或不适用的属性省略。旧记录更新失败时保留原内容并标记错误。

JSON 数组中每张图一条记录。用 `imagePath` 定位原图，`snap_id`、`media_id`、`source_url` 来自同页下载清单，长 ID 按字符串保存。存在 `error` 的记录应跳过。

- `items` 沿用衣橱识别接口的单品字段。灵感检索可以按 `category` 和 `subcategory` 筛选，再用 `color`、`pattern`、`fit` 等排序。材质、季节等为模型估计。
- `slots` 对应图库的 `family`、`subcategory`、`color`。同一记录中 `上装` 与 `下装` 同时存在才有 `pairable: true`。外套、裙装保持独立分类。推荐时使用图库入库后的 id 关联照片。
- `title`、`slots`、`tags` 和 `published` 对应图库更新字段，默认不发布。后续调用图库 upload 时需从原图生成 JPEG 原图和缩略图，再用返回的 id 调用 update。现有图库只存标签，若需保留完整 items 和来源，需另行保存这些字段。
