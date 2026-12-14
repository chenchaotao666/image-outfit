# 风格 DNA 正脸样本

编号 female-face 和 male-face 保留项目已有照片。后缀 -2 到 -5 为 AI 生成的虚构成人，女、男各四张。编号只用于定位样本，不预设量感、曲直感或动静档位。

## 离线验证

npm test 不调用真实模型。风格 DNA 的两个正脸测试目录只包含显式运行的真实头像测试。

## 真实模型验证

以下命令会发送所选照片并产生 API 费用。npm 命令省略编号时使用全部十张。测试通过只表示接口和档位校验正常。

### GPT 正脸三项

正式方案 D2 使用 OPENAI_API_KEY 和 OPENAI_VISION_MODEL。按档案性别从 [服务端参照图目录](../../config/llm-prompt/风格DNA/D2参照图) 读取量感、曲直感、动静三张图，最后放待测正脸。每人一次请求。此测试不调用 Face++ 或 DeepSeek。自动化测试用 SHA-256 校验参照图内容及发送顺序。参见 [D2 逐张对照](GPT-D2对照.md)。

下列命令使用正式请求体校验已保存的 20 条结果。记录缺失时会付费补跑，哈希不匹配时停止。

    node tests/风格DNA/视觉参照-OpenAI.live.cjs --d2 tests/头像/GPT-D2.jsonl

直接发起新请求可使用以下命令。

    npm run test:face-vision:live -- female-face-2 male-face-3
    npm run test:face-vision:live

### DeepSeek 历史方案对照

下面的命令单独调用 DeepSeek，沿用完整报告分析和失败修复流程。

    npm run test:face-vision:deepseek -- female-face-2 male-face-3
    node tests/风格DNA/造型动静/正脸照片-DeepSeek.live.cjs female-face-2
    node tests/风格DNA/面部量感与曲直感/正脸照片-DeepSeek.live.cjs male-face-3
