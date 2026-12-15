# GrabPic 生产部署

在 Devtron 应用 grabpic 的 prod 环境使用 Deployment 4.22.0 模板。完整可复制的部署配置见 [prod-values.yaml](prod-values.yaml)。发布后 prod 命名空间中应有 1 个 Deployment、1 个 Pod，包含 api、web、search、worker、garment、bib 六个容器。Service 的 80 端口指向 Pod 内的 3000。Next.js 将同源 API 请求代理到 127.0.0.1:8080 和 127.0.0.1:5000。Ingress 使用 Traefik 和 letsencrypt-prod。

## 容器与访问地址

| 容器 | 职责 | Pod 内端口 |
|---|---|---|
| web | 相册页面、同源请求代理 | 3000 |
| api | 相册管理、上装查询及结果检索 | 8080 |
| search | 人脸查询 | 5000 |
| worker | 消费 SMQ，建立人脸索引 | 后台任务 |
| garment | 建立上装索引、编码查询图片 | 5012 |
| bib | 按相册异步索引号码牌，空闲 300 秒释放模型 | 后台任务 |

生产 API 使用 `UPPER_ENCODER_URL=http://127.0.0.1:5012`。这个回环地址属于生产 Pod，六个容器共享其网络。访客通过生产域名访问网页。开发环境的启动方式见[本地部署文档](../local/README.md)。

## 镜像

生产节点为 linux/amd64。完整发布需要五个镜像。Devtron 的主构建使用 api/Dockerfile 和 api 上下文生成 API 镜像。Web 从 grab-pic-web 构建，search 和 worker 共用从 ai-face-worker 构建的 Face 镜像。上装和号码牌服务分别从 ai-garment-worker 和 ai-bib-worker 构建独立镜像。prod-values.yaml 中的 image 字段只指定 Kubernetes 拉取的目标。

在 grabpic 的 Workflow Editor 中编辑 Build Pipeline，在 Post-Build stage 添加 Execute custom task，选择 Shell。让任务使用本次提交的仓库根目录、带 Buildx 的 Docker 和对 Harbor 的 devtron 项目有推送权限的构建凭据。在仓库根目录执行：

```sh
docker buildx bake -f deploy/devtron/docker-bake.hcl --push
```

上装服务清单与容量要求见下文。将此任务的失败视为 CI 失败，成功后才进入自动部署。Web 和 Face 固定推送到各自的 latest，五个附属容器启动时都会重新拉取。每次发布请选择本次新构建的 API 制品，让 Devtron 滚动替换 Pod。只推送镜像不会更新运行中的 Pod。按顺序构建和发布，避免并行构建覆盖 latest。回退整套应用时，从目标提交重新构建并发布。

号码牌权重在构建时从 GitHub 下载并校验，运行时只访问 PostgreSQL 和对象存储。发布前核实 [YOLO11s 模型许可和验证方式](../../ai-bib-worker/README.md)。所有相册初始关闭，启用后，公开照片才可按号码搜索。用 `kubectl -n prod logs deploy/grabpic-prod -c bib --tail=80` 查看加载与释放记录。

## 生产依赖

下表为 Devtron 中的配置名称。对 grabpic（应用 ID 5），Chart 会给托管 Secret 的 Kubernetes 资源名加上 `-5`。例如配置 `grabpic-db` 对应 Pod 引用的 `grabpic-db-5`。凭据只填在目标环境的 Secret 中。

| Secret | 键 |
|---|---|
| grabpic-db | DB_HOST、DB_PORT、DB_NAME、DB_USER、DB_PASSWORD |
| grabpic-storage | OSS_ENDPOINT、AWS_REGION、AWS_BUCKET_NAME、AWS_ACCESS_KEY_ID、AWS_SECRET_ACCESS_KEY |
| grabpic-smq | SMQ_ENDPOINT、SMQ_QUEUE_NAME、SMQ_ACCESS_KEY_ID、SMQ_ACCESS_KEY_SECRET |
| grabpic-redis | REDIS_URL |
| grabpic-turnstile（启用时） | TURNSTILE_SECRET |

Java 和 Python 共用 DB_HOST、DB_PORT 和 DB_NAME，Java 从这三个字段生成 JDBC URL。目标库需安装 pgvector；Flyway 账号需建表权限，vector 扩展可由 DBA 预先启用。REDIS_URL 可以包含认证信息。如使用 TLS，同时按 Redis 服务要求设置 REDIS_SSL。OSS_ENDPOINT 使用 Bucket 所在地域的 S3 兼容公网地址，例如 https://s3.oss-cn-hangzhou.aliyuncs.com，AWS_REGION 对应 cn-hangzhou。地址不含 Bucket 名和路径。浏览器直接上传照片，Web 图片代理使用同一地域的 Bucket 域名。Bucket 的 CORS 规则需允许生产站点执行 PUT 和 GET。

在阿里云 SMQ 创建普通队列。SMQ_ENDPOINT 填控制台提供的 HTTPS 服务接入点（不含队列路径），SMQ_QUEUE_NAME 填队列名。SMQ_ACCESS_KEY_ID 和 SMQ_ACCESS_KEY_SECRET 使用对该队列具备 mns:SendMessage、mns:ReceiveMessage、mns:DeleteMessage 权限的 RAM 凭据。队列可见性超时建议先设为 600 秒，覆盖照片下载、最长 300 秒的人脸推理和数据库写入。若旧队列已有任务，切换前先暂停上传并等待旧 worker 消费完。

开启 Turnstile 时，Web 镜像构建需传 --build-arg NEXT_PUBLIC_TURNSTILE_SITE_KEY=站点公钥。将 grabpic-turnstile 的 TURNSTILE_SECRET 同时绑定到 Java API 的环境变量，模板里的 search 已引用此 Secret。先在 Turnstile 控制台登记 grabpic.buildingblock.top。

## 身份认证

Casdoor 应用属于积木组织，Client ID 为 90488213630e9deb8417，Issuer 为 https://user.buildingblock.top。回调为 https://grabpic.buildingblock.top/auth/callback。前端使用授权码和 PKCE，Java 校验 RS256 签名、Issuer、有效期和 Audience；前端构建和 API 已内置这组公开值。数据库用令牌的 sub 标识相册主办方。有旧相册时，需核对原 host_id 与 Casdoor 用户的对应关系。

## 号码牌版本的数据库升级

先备份生产库，检查 API 没有设置 `SPRING_FLYWAY_ENABLED=false`，数据库账号可修改 shared_albums、创建表、索引、函数和触发器。保留 `DDL_AUTO=validate`。新 API 启动时 Flyway 自动执行尚未应用的迁移。从 V7 升级将依次执行 V8 和 V9，从 V8 升级只执行 V9。不要手动导入 SQL。若生产库曾手动改表或缺少历史记录，发布前先核对实际结构与迁移历史。

发布前后可在目标库执行以下只读查询。升级后应看到 V8、V9 均为成功。

```sql
SELECT version, description, success
FROM flyway_schema_history
ORDER BY installed_rank DESC LIMIT 5;
```

首次升级时新旧相册的号码牌开关均为关闭。验收时只开启一个测试相册，用带 C1776 的公开照片分别查询 C1776 和 1776。关闭开关后确认访客入口消失。空闲时 bib 进程仍轮询数据库，模型子进程按 BIB_IDLE_SECONDS 释放。

## 在 Devtron 发布

1. 确认生产数据库已备份，Flyway 可执行 V7 上装索引、V8 号码牌迁移和 V9 数字检索索引，所需 Secret 已在 prod 命名空间就位。
2. 确认本次提交的 API 构建和 Post-Build 均成功。检查 Harbor 中的 `grabpic-web:latest`、`grabpic-face:latest`、`grabpic-garment:moda-v1` 和 `grabpic-bib:v1` 均可由生产节点拉取。
3. 在 prod 的部署模板编辑器打开最终生效的 Values，与仓库的 [完整生产 YAML](prod-values.yaml) 对齐。已有环境专属 Secret 绑定（例如 Turnstile）需一并保留。保存后核对最终渲染的 Deployment：主容器是 `api`，附加容器列表依次包含 `web`、`search`、`worker`、`garment`、`bib`；API 的编码地址为 `http://127.0.0.1:5012`。注意环境级覆盖可能还保存着旧的容器列表。
4. 选择本次构建的 API 制品，发布到 prod。此步骤会以新 Pod 替换现有 Pod。

发布前确认域名解析到生产入口。发布后检查六个容器 Ready 和 TLS 证书状态，再从生产域名验证登录、上传一张照片、后台处理完成、访客自拍查询和退出。照片处理期间管理页每 5 秒取一次状态。主应用只运行一个副本。更新时先停止旧 Pod，替换 Pod 就绪前，网站和查询接口会短暂中断。


## 发布验收和故障定位

有生产集群只读访问权限时，可用以下命令核对实际部署。也可以在 Devtron 的部署详情查看同一组容器、事件和日志。

```sh
kubectl -n prod rollout status deploy/grabpic-prod --timeout=10m
kubectl -n prod get deploy grabpic-prod -o jsonpath='{.spec.template.spec.containers[*].name}{"\n"}'
kubectl -n prod get pods -o wide
kubectl -n prod logs deploy/grabpic-prod -c api --tail=150
kubectl -n prod logs deploy/grabpic-prod -c bib --tail=80
kubectl -n prod logs deploy/grabpic-prod -c garment --tail=80
kubectl -n prod exec deploy/grabpic-prod -c garment -- python -c 'import urllib.request; print(urllib.request.urlopen("http://127.0.0.1:5012/ready", timeout=6).read().decode())'
```

新 Pod 应显示 `6/6 Running`，就绪接口应返回 `{"ready":true}`。该接口检查上装任务表可访问。业务验收还需在生产测试相册中上传含清晰人脸和上装的照片，开启上装找图，等待索引完成，再分别用人脸和上装查询，核对返回照片属于该相册且与参考图匹配。

| 现象 | 检查位置 |
|---|---|
| Deployment 缺少附属容器 | 检查 prod 最终 Values 中的 `containers` 列表和本次发布记录。同步完整列表后重新发布。 |
| Deployment 有六个容器，新 Pod 报 ImagePullBackOff | 从 Pod Events 确认拉取失败的镜像、标签及 Harbor 拉取权限。 |
| Pod Pending，事件提示资源不足 | 对照下方资源请求检查节点可分配余量。 |
| garment 的 /ready 返回 503 | 检查数据库 Secret、数据库连接及 API 的 Flyway V7 迁移日志。 |
| 已就绪但上装查询失败或长期排队 | 核对 API 编码地址、相册开关、garment 日志和 OSS 读权限，再用已入索引的照片复测。 |

回退时从上一个可用提交重新构建全部镜像，恢复与该版本匹配的 prod Values，选择对应 API 制品重新发布，并重复业务验收。附加镜像使用可覆盖标签，单独选择历史 API 制品无法保证它们一同回退。数据库迁移需单独评估兼容性。

## MODA 与环境隔离

上装解析和参考图编码共用 Pod 内的 garment 容器。Java 的 UPPER_ENCODER_URL 使用 http://127.0.0.1:5012。人脸 API 继续使用同一 Pod 内的 5000 端口。浏览器只访问当前站点的 /api，生产镜像从各服务目录构建，测试登录器、主机环境文件和本地模型缓存不进入镜像。

先构建并推送镜像，确认目标库备份与 Flyway V8、V9 迁移条件，再发布整个 Pod。待迁移完成、六个容器就绪，并验证 OSS 读取后，为测试相册开启上装检索。上装模型在镜像构建期间下载，运行时从镜像读取。开启 Turnstile 时，在 Bake 的构建环境设置 NEXT_PUBLIC_TURNSTILE_SITE_KEY，并在 Devtron 为 API 与人脸 search 同时绑定对应 Secret。

生产节点按 8 核、16 GiB 规划。单个 Pod 合计请求 2.2 核和 6976 MiB，容器内存上限合计 13.5 GiB。当前使用 maxSurge=0、maxUnavailable=1。发布前应按节点 Allocatable 扣除其他工作负载的 requests 核对可用容量。实际峰值与吞吐尚未在生产机器测量。

生产构建默认通过 https://hf-mirror.com 下载三个固定版本的 Hugging Face 文件，并校验 SHA-256。可在 Post-Build 的 Bake 命令前设置 HF_ENDPOINT=https://huggingface.co 或其他兼容镜像。PyTorch 权重仍使用 download.pytorch.org。构建节点可直接下载这些文件，也可使用预置模型目录。后者按 `ai-garment-worker/model-checksums.sha256` 的相对路径放置四个文件，在原有 Bake 命令中添加 `--set garment.contexts.pretrained=/path/to/model-bundle`。两条路径都校验相同的 SHA-256，并只将清单内的四个模型文件放进生产镜像。

服饰镜像的 Debian 和 PyPI 默认使用阿里云，PyTorch CPU wheel 使用南京大学镜像。Bake 从 Harbor 的 moda-v1 镜像导入层缓存。已有内部 Python 基础镜像时，可给 Bake 增加 `--set garment.args.PYTHON_IMAGE=仓库地址:标签`，选用含 Debian debian.sources 的 python:3.12-slim 兼容镜像。
