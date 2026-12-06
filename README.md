# 雏雁矿种识别

`backend/` 提供图片导入、识别接口和历史查询，`frontend/` 提供矿样批量导入、识别档案库与批次核验前端界面。

## 从零启动识别应用

在 Windows / Python 3.13 环境完成了以下复现验证。前端需要 Node.js 20 或以上版本。

在第一个 PowerShell 终端克隆项目、安装依赖、从 Hugging Face 下载模型并启动后端。

```powershell
git clone https://github.com/chiekoschamburek-dev/chuyan.git
cd chuyan
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-model.txt
.\.venv\Scripts\python.exe -m backend.download_model
.\.venv\Scripts\python.exe -m uvicorn backend.main:app
```

在第二个终端从仓库根目录启动前端。

```powershell
cd frontend
npm ci
npm run dev
```

打开 [本机前端](http://127.0.0.1:5173) 即可导入样图。Vite 开发服务器将 `/api` 转发到 `http://127.0.0.1:8000`。后端提供 [交互式 API 文档](http://127.0.0.1:8000/docs) 和 [OpenAPI](http://127.0.0.1:8000/openapi.json)。默认数据库为 `backend/data/records.sqlite3`。可用 `CHUYAN_DATA_DIR` 指定数据目录。通过其他源直连时，可用 `CHUYAN_CORS_ORIGINS` 指定前端源，多个源用逗号分隔。

## 导入与查询

在 `POST /imports` 的 multipart 表单中使用 `manifest` 上传 UTF-8 CSV，使用重复的 `files` 字段上传图片。如果整批没有图片，可省略 `files`，有效的 CSV 条目会逐条标记为 `missing_image`。

```csv
filename,declarant,plate_number,captured_at
ore-01.png,示例申报人,京A12345,2026-11-29T10:00:00+08:00
```

每批最多 20 张图片和 20 条 CSV 记录。整个请求体（含 CSV 和 multipart 编码）上限为 201 MiB，超出时返回 HTTP 413。文件名按大小写匹配且不得重复。采集时间需带时区，系统统一存为 UTC。支持直接上传 JPG/JPEG、PNG、WebP 和 BMP 静态图片。单图上限为 32 MiB 和 4800 万像素。后端纠正 EXIF 方向并将长边缩至最多 2048 像素，再以 RGB JPEG 保存、预览和推理。

| 接口 | 用途 |
| --- | --- |
| `GET /health` | 检查后端是否启动 |
| `POST /imports` | 导入一批图片，返回批次 ID 和逐条结果 |
| `GET /imports/{import_id}` | 查询指定批次 |
| `GET /records` | 查历史记录。支持 `plate_number`、`captured_from`、`captured_to`、`status`、`limit`、`offset`。`offset` 范围为 0 到 2⁶³ − 1 |
| `GET /records/{record_id}/image` | 读取处理后的图片。使用记录中的 `image_url` |

`POST /imports` 同步返回。模型未接入时，有效图片为 `pending_model`，`prediction` 为 `null`。识别成功为 `recognized`，结果包含 `mineral`、`score` 和 `model_version`。坏图、缺少图片或缺少元数据等条目为 `failed`，具体原因见 `error_code`，同批其他条目继续处理。CSV 格式不合法、某行字段多于表头、文件名重复，或本批既没有 CSV 数据行也没有图片时，整批返回 HTTP 422，不写入记录。

## 模型版本与离线使用

下载脚本从公开模型仓库的固定提交下载权重和类别表，逐个校验 SHA-256，保存到 `backend/models/`。后端启动时校验文件并加载一次模型，后续可离线推理。重复运行下载命令会复用校验通过的文件。[Hugging Face 模型](https://huggingface.co/pxyyyppp/chuyan-densenet201-minet-v2/tree/9543b7f57a24756211d40355c63f05eca4b8ad3b)

模型对 `224 × 224` RGB 图像内部归一化。后端负责双线性缩放，识别结果记录类别、分数和模型版本。此前已入库的 `pending_model` 记录保持录入时的状态。

使用自备权重时，可通过 `CHUYAN_MODEL_PATH` 指定模型文件，类别表默认取模型同目录的 `class_dict.csv`，也可用 `CHUYAN_MODEL_CLASS_DICT` 显式指定。开发待模型流程时，可只安装 `backend/requirements.txt`，跳过下载步骤并使用全新的检出目录。

## 训练流程

`training/` 保存矿种识别模型的训练流程：`train_minet_v2.py` 在 Minet v2 数据集上微调 DenseNet-201，可在 Kaggle 或本地运行。Hugging Face 上的 `DenseNet_201-minerals-0.93-inference.h5` 由该流程的一次训练经 `export_inference_model.py` 导出，指标记录在 `training/runs/densenet201-minet-v2-0.93/`。运行方式与训练配置见 [training/README.md](training/README.md)。

## 测试

```powershell
.\.venv\Scripts\python.exe -m pip install httpx==0.28.1
.\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v
```

```powershell
cd frontend
npm test
npm run build
```

test_data下有一些数据可以直接在前端界面放入，进行功能性测试