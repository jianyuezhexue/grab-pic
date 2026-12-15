# 号码牌找图

需要 API 的 Flyway V8 迁移。相册主可在上传页或照片管理页开启。所有相册默认关闭，只有开启的相册会入队和领取任务。每次补扫最多入队 500 张，按 ingest_seq 继续，包括负序号的历史照片。开关关闭后，已领取的单张允许完成，已存结果保留。再次开启会补齐缺失的任务并重试失败任务。正在处理的任务租约为 5 分钟，单图超时为 180 秒，最多尝试 3 次。

相册主点开照片可编辑、添加或删除号码。手工修改过的整张照片由管理员维护，避免补扫恢复曾删除的误识别项。其他照片可以单独重新识别。号码保留前导零，大小写不敏感，最长 24 位，至少含一个数字。输入完整号码时精确匹配，输入纯数字时忽略开头的字母，例如 1776 可匹配 A1776 和 C1776，同一照片只返回一次。游客必须通过现有搜索限流及已配置的人机验证，仅能查当前相册中的公开照片，每页 50 张。关闭后停止签发新结果，已经签发的对象存储链接按原有效期过期。

## 运行

在仓库根目录按 [本地部署说明](../deploy/local/README.md) 准备 Python 3.12、数据库、对象存储和 API。单独构建镜像可运行 `docker build -t grabpic-bib:local ai-bib-worker`。构建期间 prepare.py 按固定 Git blob 下载并校验 [RunnerBibTagger 的 YOLO11s 权重](https://github.com/chbornman/RunnerBibTagger/blob/main/models/bib_detector.onnx)，生成 320 和 448 静态 ONNX 图。原始文件 SHA-256 固定在脚本中。模型元数据标记 AGPL-3.0，商业部署前需核实模型授权。仓库不提交权重。

运行时复用 DB_HOST、DB_PORT、DB_NAME、DB_USER、DB_PASSWORD 和 AWS_BUCKET_NAME、AWS_REGION、AWS_ACCESS_KEY_ID、AWS_SECRET_ACCESS_KEY。阿里云使用 OSS_ENDPOINT，本地 MinIO 使用 AWS_ENDPOINT_URL_S3。无需 HTTP 服务。调度进程仅在有任务时创建一个子进程。推理限制为单线程 CPU，先定位号码牌，再从校正方向的原图裁剪，识别最大有效文字框。只有整张未返回有效号码才运行 448 补扫，多人图存在局部漏检的可能。空闲 BIB_IDLE_SECONDS 秒后退出子进程，默认 300 秒，检查间隔最多 5 秒。生产容器限制 1 核、1 GiB。

## 验证

单元测试需先执行 prepare.py。在仓库根目录运行：

```sh
(cd ai-bib-worker && .venv/bin/python -m unittest -v)
```

集成测试仅用于隔离的本地空库，按本地部署说明初始化存储、启动 API。用以下命令替换本地 issuer 启动命令来生成测试凭证。先不要启动 bib 调度器，避免抢占集成测试任务。

```sh
OWNER_TOKEN=/tmp/grabpic-bib-test.jwt ISSUER_PORT=19556 WEB=http://127.0.0.1:13003 node ai-garment-worker/tests/local-issuer.cjs
```

另开终端，传入号码为 C1776 的杭州越野赛测试图。脚本只访问本地服务，自动清理自建相册和对象。测试覆盖手动纠错、租约、关闭恢复、历史负序号、513 张补扫、公开权限、51 条结果分页和空闲释放。

```sh
ai-bib-worker/.venv/bin/python ai-bib-worker/integration.py /tmp/grabpic-bib-test.jwt "$SAMPLE"
```

浏览器测试使用本地 Playwright 模块及 Chrome，需启动 web 和 bib。传入仅含 9 张杭州样图的目录，第一张排序最早的照片公开，其他照片受保护。测试会修改此专用测试相册。与其他测试共享同一 IP 的搜索限额。

```sh
export ALBUM=$(ai-bib-worker/.venv/bin/python ai-garment-worker/tests/seed.py "$SAMPLES" /tmp/grabpic-bib-test.jwt /tmp/bibmanifest.json --api http://127.0.0.1:18083)
node ai-bib-worker/browser.cjs
```
