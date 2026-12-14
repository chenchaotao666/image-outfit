# 启动后端服务

## 服务器启动与更新

在使用 systemd 的 Ubuntu 22.04+ 或 Debian 12+ 服务器上，以 root 身份运行：

```bash
cd /opt/image-outfit && git pull --ff-only && bash start.sh
```

首次启动会复用或安装 Node.js，为图片处理安装 Python 依赖，并设置开机自启。抠图模型随 Git 代码一起下载。看到“服务已启动”表示 API 健康检查已通过。以后更新代码时运行同一条命令，已就绪的运行环境会复用。

脚本优先读取 `/etc/image-outfit.env`，其次读取项目根目录的 `.env`。首次缺少配置时会从 `.env.example` 创建 `.env`。SQLite 默认保存在 `server/data/image-outfit.sqlite`。API 默认监听 `127.0.0.1:4173`，供反向代理转发；真机上线需配置 HTTPS、生产模式和微信登录凭据。

查看状态和日志：

```bash
systemctl status image-outfit --no-pager
journalctl -u image-outfit -n 50 --no-pager
```



**首次使用**：在服务端 `.env` 设置 `OUTFIT_ADMIN_PASSWORD`，重启后打开[本地图库后台 (](http://127.0.0.1:4173/api/admin/outfits)[http://127.0.0.1:4173/api/admin/outfits)，用账号](http://127.0.0.1:4173/api/admin/outfits)，用账号) `admin` 和设置的密码登录。图库初始为空，发布第一张参考照片后即可用对应衣物验证推荐。



从第一页处理全部图片：

```
.\scripts\remove-musinsa-logos.cmd --start-page 1 --workers 4 --apply

```

从第 52 页开始：

```
.\scripts\remove-musinsa-logos.cmd --start-page page-00052 --workers 4 --apply

```

- `--apply`：备份后覆盖原图。
- `--workers 4`：同时处理 4 页。
- `--end-page 100`：可选，处理到第 100 页。
- 打印完成百分比、成功／跳过／失败数和预计剩余时间，同时保存日志。
- 重复执行同一命令会跳过已完成图片



每张图片的分析结果包含以下数据。


| 字段                   | 用途                         |
| -------------------- | -------------------------- |
| `imagePath`          | 原图路径                       |
| `items`              | 单品分类、颜色、材质、版型、袖长、季节、风格、场景等 |
| `slots`              | 与现有穿搭推荐接口一致的单品标签           |
| `pairable`           | 是否包含完整上下装                  |
| `tags`               | 穿搭检索标签                     |
| `snap_id`、`media_id` | 原始数据关联及后续入库                |


**两个功能的数据使用方式**

- **灵感**：根据用户衣物的分类、颜色、版型等属性，检索相似穿搭图片。
- **AI 搭配**：根据同一张穿搭图片中的上下装组合，匹配用户衣橱已有的单品。

**运行命令**

```
# 分析全部图片
npm run analyze:outfits

# 只分析 page-00001
npm run analyze:outfits -- --page 1

# 分析新增的 20 张图片
npm run analyze:outfits -- --limit 20

```

## 本地开发

安装 Node.js 22.13 或更高版本，在项目根目录运行 `npm start`。默认 API 地址为 `http://127.0.0.1:4173/api`。
