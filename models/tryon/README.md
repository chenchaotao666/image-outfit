# 搭配试穿

小程序通过服务端调用 OpenAI 的 `POST /v1/images/edits`，提交整套搭配参考图。将 API 项目密钥填入项目根目录 `.env` 的 `OPENAI_API_KEY`，然后重启 Node 服务。`OPENAI_IMAGE_MODEL` 和 `OPENAI_IMAGE_QUALITY` 控制模型及质量，默认生成 1024×1536 的 JPEG。

## 历史本地 FASHN 实验环境

在项目根目录准备 Python 3.12 虚拟环境与模型。下面是 Windows 和 CUDA 12.8 的安装命令。Linux 使用对应虚拟环境的 `bin/python`。

```powershell
git clone https://github.com/fashn-AI/fashn-vton-1.5.git models/tryon/runtime/fashn
git -C models/tryon/runtime/fashn checkout 7c0f10af3f91ad4048fe9729c470a13ef905d25a
python -m venv models/tryon/runtime/venv
$py = 'models/tryon/runtime/venv/Scripts/python.exe'
& $py -m pip install torch==2.7.1 torchvision==0.22.1 --index-url https://download.pytorch.org/whl/cu128
& $py -m pip install models/tryon/runtime/fashn 'transformers<5'
& $py models/tryon/runtime/fashn/scripts/download_weights.py --weights-dir models/tryon/runtime/weights
```

独立实验脚本 `generate.py` 读取上述目录和 `config/mock/photos/{female,male}-full-body.jpg`。线上试穿入口使用 OpenAI 服务。

试穿预览临时保存在服务内存中。用户点击「附到这套搭配」后，效果图保存在账号的 SQLite 数据中，搭配只记录图片 ID。查看、附图和任务查询均需登录。
