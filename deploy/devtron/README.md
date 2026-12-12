# GrabPic 生产部署

在 Devtron 应用 grabpic 的 Deployment 4.22.0 模板中使用 prod-values.yaml。发布后 prod 命名空间中应有 1 个 Deployment、2 个 Pod，每个 Pod 的容器为 api、web、search、worker。Service 的 80 端口指向 Pod 内的 3000。Next.js 将同源 API 请求代理到 127.0.0.1:8080 和 127.0.0.1:5000。Ingress 使用 Traefik 和 letsencrypt-prod。

## 镜像

生产节点为 linux/amd64。一次发布需要三个镜像。Devtron 的主构建使用 api/Dockerfile 和 api 上下文生成 API 镜像。Web 从 grab-pic-web 构建，search 和 worker 共用从 ai-face-worker 构建的 Face 镜像。prod-values.yaml 中的 image 字段只指定 Kubernetes 拉取的目标。

在 grabpic 的 Workflow Editor 中编辑 Build Pipeline，在 Post-Build stage 添加 Execute custom task，选择 Shell。让任务使用本次提交的仓库根目录、带 Buildx 的 Docker 和对 Harbor 的 devtron 项目有推送权限的构建凭据。在仓库根目录执行：

```sh
docker buildx bake -f deploy/devtron/docker-bake.hcl --push
```

将此任务的失败视为 CI 失败，成功后才进入自动部署。Web 和 Face 固定推送到各自的 latest，三个附属容器启动时都会重新拉取。每次发布请选择本次新构建的 API 制品，让 Devtron 滚动替换 Pod。只推送镜像不会更新运行中的 Pod。按顺序构建和发布，避免并行构建覆盖 latest。回退整套应用时，从目标提交重新构建并发布。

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

## 身份认证与验收

Casdoor 应用属于积木组织，Client ID 为 90488213630e9deb8417，Issuer 为 https://user.buildingblock.top。回调为 https://grabpic.buildingblock.top/auth/callback。前端使用授权码和 PKCE，Java 校验 RS256 签名、Issuer、有效期和 Audience；前端构建和 API 已内置这组公开值。数据库用令牌的 sub 标识相册主办方。有旧相册时，需核对原 host_id 与 Casdoor 用户的对应关系。

发布前确认域名解析到生产入口。发布后检查四个容器 Ready 和 TLS 证书状态，再从生产域名验证登录、上传一张照片、后台处理完成、访客自拍查询和退出。照片处理期间管理页每 5 秒取一次状态。滚动更新期间会临时多运行一个 Pod，待新 Pod 就绪后再替换旧 Pod。
