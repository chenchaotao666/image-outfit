# 批量清理 MUSINSA 水印

## 整个 musinsa 目录：并行、实时进度、指定起始页

Windows 在项目根目录执行以下命令。`--apply` 会备份并覆盖原图片；不带它则只生成预览。

```powershell
# 从第一页开始，默认并行 4 页，每个任务使用 2 个 CPU 线程
.\scripts\remove-musinsa-logos.cmd --start-page page-00001 --apply

# 从第 52 页开始（包含第 52 页），后续所有页
.\scripts\remove-musinsa-logos.cmd --start-page page-00052 --workers 4 --apply

# 仅处理第 52 至 60 页（包含两端）
.\scripts\remove-musinsa-logos.cmd --start-page 52 --end-page 60 --workers 4 --threads 2 --apply

# 抽样预览两页，每页前两张
.\scripts\remove-musinsa-logos.cmd --start-page 1 --end-page 2 --limit-per-page 2
```

也可以直接执行：

```powershell
.video-tools/logo-venv/Scripts/python scripts/remove-musinsa-logos.py images/musinsa --start-page 52 --workers 4 --apply
```

按页号从小到大安排任务，最多同时运行 `--workers` 个页面；完成顺序可能不同。启动时扫描所选页的现有图片，运行期间新下载的图片留待下一次处理。每处理一张图片打印：

```text
[350/1000 35.0%] pages=1/6 ok=340 skip=8 fail=2 AI=20 elapsed=00:03:10 ETA=00:05:52 | page-00052 179/180 processed musinsa-xxx.jpg
```

`ok` 是本次成功处理数，`skip` 是已处理跳过数，`fail` 是失败数，`AI` 是本次去除 AI Used 标记的图片数。总进度包含跳过及失败，不代表全部修复成功；最终以 `SUMMARY` 为准。ETA 根据当前平均速度估算，复杂图片比例变化时会波动。即使单张处理较久，也会每 15 秒打印状态。可用 `--progress-every 10` 改为每 10 张打印一次，错误仍立即打印。

所有控制台输出同时保存到图片根目录 `.logo-batch-日期-进程号.log`。单张失败不会阻止其他图片继续处理；有失败时退出码为 1。Ctrl+C 停止后，重新执行同一命令可续跑；每页独立保存 `.logo-backup/report.json`。覆盖前原图仍保存在各页的 `.logo-backup/`，不要删除它。系统文件锁会阻止两个程序同时写同一页，进程退出或崩溃后自动释放。

默认 4 个任务适合当前电脑；内存占用较高时用 `--workers 2`。总 CPU 负载主要由 `workers × threads` 决定。命令包装器自动使用本项目 `.video-tools/logo-venv`，不需要手动激活虚拟环境。

## 安装及单页处理

适用本项目 1125×1350 图片：右侧固定位置的黑/白 MUSINSA，以及左下角固定位置的灰色“AI Used”和星星图标。只匹配这两种水印，不清理服装本身的文字，也不支持任意位置或韩文版本。无法确认匹配时保留原图并报错。

安装与运行（项目根目录）：

```powershell
python -m venv .video-tools/logo-venv
.video-tools/logo-venv/Scripts/python -m pip install -r scripts/requirements-logo.txt
.video-tools/logo-venv/Scripts/python scripts/setup-logo-model.py
.video-tools/logo-venv/Scripts/python scripts/remove-musinsa-logo.py images/no-logo/page-00001 --apply
```

省略 `--apply` 会写入目录内的 `.logo-preview`，不覆盖。可使用 `--limit 3` 抽样预览。
模型下载连接失败时，可给 `setup-logo-model.py` 添加 `--mirror`，从镜像下载并执行相同的 SHA-256 校验。

覆盖前，原文件按原始字节备份至目标目录内 `.logo-backup`。`report.json` 记录输入/输出校验值和 AI 标记处理结果。重复运行自动跳过同版本已完成文件；版本升级从原始备份重新处理，避免累积压缩。请勿同时运行多个实例。

恢复本批图片：

```powershell
Get-ChildItem images/no-logo/page-00001/.logo-backup -File |
  Where-Object Extension -in '.jpg', '.jpeg', '.png' |
  Copy-Item -Destination images/no-logo/page-00001 -Force
```

纯色背景通过周围颜色拟合修复；复杂背景的右侧水印使用本地 LaMa 模型，并仅将遮罩内的结果贴回原图。AI Used 优先使用颜色拟合，必要时使用局部插值。不会上传照片。JPEG 保存会重新编码，复杂纹理的恢复属于估计，不能保证还原被水印遮挡的真实细节。

模型来源：[Carve/LaMa-ONNX](https://huggingface.co/Carve/LaMa-ONNX)，模型页面声明 Apache-2.0。下载约 208 MB，校验 SHA-256 后安装到已被 Git 忽略的 `models/vision/`。
