# 相册上装检索

Python 服务负责离线解析与上传参考图编码。Spring Boot 负责相册鉴权、任务管理、结果凭证和 pgvector 排序。Next.js 的相册管理、上传和游客页面共用上装搜索组件。

日常开发使用[本地隔离环境](../deploy/local/README.md)，生产配置见 [Devtron 部署说明](../deploy/devtron/README.md)。

## 单独启动服务

1. 按项目 README 配置对象存储、Redis、JWT 签发方和 PostgreSQL/pgvector，启动 API。Flyway V7 自动建表，已有相册的功能开关默认关闭。API 配置 `UPPER_ENCODER_URL` 指向 Python 服务，默认 `http://127.0.0.1:5012`。
2. 准备 Python 3.12 环境，安装 CPU 版 PyTorch、torchvision 和本目录依赖。设置 `UPPER_DATABASE_URL` 为与 API 相同数据库的 PostgreSQL DSN；使用与 API 相同的 `AWS_REGION`、`AWS_BUCKET_NAME`、存储凭据和 endpoint。阿里云兼容端点支持 `OSS_ENDPOINT`，本地 MinIO 支持 `AWS_ENDPOINT_URL_S3`。
3. 从本目录启动一个进程。首次启动会下载固定版本的分割模型、视觉编码器和人体检测权重。可设置 `UPPER_SEGMENT_MODEL` 使用预下载的分割 ONNX 文件。将模型缓存挂载在持久目录以便重启复用。

```sh
python -m venv venv
. venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn service:app --host 127.0.0.1 --port 5012 --workers 1
```

4. 在 `grab-pic-web` 运行 `npm ci && npm run dev`。设置 `NEXT_PUBLIC_API_URL` 为 Spring Boot 地址。相册主在上传页或浏览页开启「上装找图」，既有照片补扫，新照片自动排队。游客以相册链接进入，可查询包含受保护照片的匹配结果。线上开启 Turnstile 时，前后端使用与现有人脸搜索相同的站点配置。

## 处理与存储

- v1 在 EXIF 校正后执行 SSDLite320 MobileNetV3 人体检测，并对整图和人体区域分别运行 SegFormer B2 clothes。选取 upper-clothes 类别的连通区域，合并重叠框，灰底合成后交给固定版本的 MODA Vision FP16 视觉权重。CPU 以浮点方式计算，每件上装存一个归一化框和一个 768 维单位向量。
- 查询参考图在浏览器裁剪，worker 选择裁剪区域内最大的上装分割结果，仅在内存中编码。点选已有上装直接使用入库向量。搜索限制为同相册、同版本，按余弦距离选择每张照片最佳框，排除种子照片，最多返回 20 张。阈值 `UPPER_MIN_COSINE` 默认 0.66，依据单人实拍种子实验中干扰项最高 0.488 和正例最低 0.834 的中点确定。
- 上传参考图（`/guest/upper/reference` 表单）和点选上装（`/guest/upper/search` JSON）均接受可选的 `match_threshold`，与人脸滑块共用 0.35–0.65 的刻度，数值越大越宽松。省略或传 0.55 时沿用原配置。最大余弦距离为 `1 - UPPER_MIN_COSINE + (match_threshold - 0.55)`，限制在 0–2 之间。默认配置下，滑块 0.35、0.55、0.65 对应距离上限 0.14、0.34、0.44。
- 每个任务有独占租约。一次事务替换全部实例并清除租约。下载或推理异常延迟重试，连续三次处理异常转入失败，管理端可重新排队。无上装是正常终态。删除照片由外键清理实例及任务。
- 相册开关控制搜索及新任务领取。游客的已匹配受保护照片可凭服务端创建的 10 分钟 Redis 凭证继续点衣搜索。图片使用现有对象存储签名，关闭搜索后先前签发的图片链接仍按原到期时间失效。

## 本地验收

在隔离数据库中跑完 API 迁移。测试身份服务只监听回环地址，可在单独终端执行下列命令。将 API 的 CASDOOR_ISSUER、CASDOOR_JWKS_URI、CASDOOR_CLIENT_ID 分别设为 http://127.0.0.1:19555、http://127.0.0.1:19555/keys、upper-local；Web 的 NEXT_PUBLIC_CASDOOR_ISSUER 和 NEXT_PUBLIC_CASDOOR_CLIENT_ID 使用对应值。用同一个 WEB 地址启动和访问前端。

```sh
WEB=http://127.0.0.1:13002 OWNER_TOKEN=/tmp/upper-owner.jwt node tests/local-issuer.cjs
```

启动 API、worker 和 Web 后，使用上述 JWT 文件和 JPEG 样本生成测试相册。脚本通过 API 申请上传地址，向存储 PUT 原图，重复确认同一批次以覆盖幂等性。

```sh
python tests/seed.py "$PHOTO_DIR" "$OWNER_TOKEN" /tmp/upper-album.json --api "$API" --distractors "$LAB_CROPS"
export ALBUM=$(jq -r .album /tmp/upper-album.json)
export WEB REFERENCE CROP ARTIFACTS
node tests/browser.cjs
```

`--distractors` 可省略。浏览器脚本使用已安装的 Chrome 及 Node 可解析的 `playwright`（本地测试环境可用 `npm install --prefix /tmp/upper-browser playwright` 并设置 `NODE_PATH=/tmp/upper-browser/node_modules`）。`WEB` 是站点根地址，`REFERENCE` 是参考原图路径，`CROP` 为归一化 `[x,y,w,h]` JSON，`ARTIFACTS` 是输出目录。设置 `MULTI_KEY` 为多人照片存储键的文件名可同时验证两个框产生不同结果。浏览器从登录页完成本地 OIDC 授权码与 PKCE 流程，Spring Boot 校验 JWT 签名。样本第一张应是单一上装的公开种子，其他样本设为受保护。

任务恢复测试在独立、已迁移且没有其他 worker 消费的测试库执行：

```sh
UPPER_JOB_TEST=1 UPPER_DATABASE_URL="$TEST_DATABASE_URL" python -m unittest discover -s tests
```

### 杭州越野赛本地结果

13 张入库照片包含 9 张同一跑者实拍，以及从实拍标注中提取的 4 个其他上装裁剪。共生成 21 条上装向量。参考图来自第一张公开照片，框选后返回 9 张实拍，其中包括参考原图对应的图库照片和 8 张其他机位或时刻的受保护照片。4 张干扰裁剪均未进入该查询结果。

以既有躯干参考框重叠度最高的上装作为每张实拍的种子，用入库结果逐张排除自身查询。按文件顺序，首次返回另一场景且命中目标上装的名次为 1、1、2、1、1、1、3、3、3。参考框与上装框 IoU 约 0.20–0.64。四个额外标注上装中有三个的标注中心落入候选框，远处的深色队服漏检。该结果用于本地功能回归，同队相同服装及新赛事的精度仍需独立数据评估。

Playwright 覆盖桌面点衣、多人选框、手机尺寸拖框搜索、大图与下载，以及受保护种子的有效、无效和跨相册凭证。测试使用本地签发身份、真实 CPU 模型、pgvector 和 MinIO。未进行生产性能测试。

