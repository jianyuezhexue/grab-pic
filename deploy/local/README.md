# 本地开发环境

在仓库根目录运行。需要 Docker Compose、Node 22、Java 21、Python 3.11（人脸）及 3.12（上装和号码牌）。本地入口是 http://127.0.0.1:13003 。当前用于杭州越野赛演示的 13002 是另一套已有数据的实例。

```sh
docker compose -p grabpic-local -f deploy/local/compose.yaml up -d
python3.11 -m venv ai-face-worker/.venv
ai-face-worker/.venv/bin/pip install -r ai-face-worker/requirements.txt
python3.12 -m venv ai-garment-worker/.venv
ai-garment-worker/.venv/bin/pip install torch torchvision -r ai-garment-worker/requirements.txt
python3.12 -m venv ai-bib-worker/.venv
ai-bib-worker/.venv/bin/pip install -r ai-bib-worker/requirements.txt onnx==1.23.2
(cd ai-bib-worker && .venv/bin/python prepare.py)
npm ci --prefix grab-pic-web
python3 deploy/local/run.py init
```

如果本机已经构建了兼容的 MinIO 镜像，可通过 `LOCAL_MINIO_IMAGE` 指定它。

分别在终端运行下列服务，先启动 API 并等待 Flyway 完成。Python 服务可用 `--python /绝对路径/bin/python` 复用已有模型环境。模型首次启动需要下载权重。

```sh
python3 deploy/local/run.py issuer
python3 deploy/local/run.py api
python3 deploy/local/run.py face
python3 deploy/local/run.py worker
python3 deploy/local/run.py upper
python3 deploy/local/run.py bib
python3 deploy/local/run.py web
```

浏览器始终请求同源的 `/api/ai/search`。本地 Web 代理到 15000 的人脸服务；Java API 使用 15012 的服饰服务。用 `curl -f http://127.0.0.1:13003/api/ai/openapi.json` 检查人脸代理和模型启动。若要让人脸搜索命中，需上传样片并等待人脸 worker 完成索引。

启动器使用固定的本地登录签发方、数据库、Redis、MinIO 桶和 ElasticMQ 队列。它只继承工具链路径和用户目录等运行条件。所有服务入口都绑定回环地址。停止应用终端后执行 `docker compose -p grabpic-local -f deploy/local/compose.yaml down` 可停用基础设施并保留照片和数据库。

[号码牌识别测试和配置](../../ai-bib-worker/README.md)
