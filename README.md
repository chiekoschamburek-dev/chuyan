# 雏雁矿种识别

`backend/` 提供图片导入、识别接口和历史查询，`frontend/` 提供矿样批量导入、识别档案库与批次核验前端界面。

## 启动后端

需要 Python 3.11 或以上版本。在仓库根目录运行以下 PowerShell 命令。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload
```

启动后打开 [交互式 API 文档](http://127.0.0.1:8000/docs) 或读取 [OpenAPI](http://127.0.0.1:8000/openapi.json)。默认数据库是 `backend/data/records.sqlite3`。可用 `CHUYAN_DATA_DIR` 指定数据目录。前端若通过其他源访问，可设置 `CHUYAN_CORS_ORIGINS`，例如 `http://localhost:5173`。多个源用逗号分隔。

## 启动前端

需要 Node.js 20 或以上版本。开发模式下 Vite 已内置 `/api` 代理转发至 `http://127.0.0.1:8000`（无需额外配置跨域；也支持在页面右上角设置中切换直连地址或通过 `VITE_API_BASE_URL` 指定）。

```bash
cd frontend
npm install
npm run dev
```

打开 [http://127.0.0.1:5173](http://127.0.0.1:5173) 即可使用。运行前端单测与生产构建：

```bash
cd frontend
npm test
npm run build
```

## 导入与查询

在 `POST /imports` 的 multipart 表单中使用 `manifest` 上传 UTF-8 CSV，使用重复的 `files` 字段上传图片。如果整批没有图片，可省略 `files`，有效的 CSV 条目会逐条标记为 `missing_image`。

```csv
filename,declarant,plate_number,captured_at
ore-01.png,示例申报人,京A12345,2026-11-29T10:00:00+08:00
```

每批最多 20 张图片和 20 条 CSV 记录。整个请求体（含 CSV 和 multipart 编码）上限为 201 MiB，超出时返回 HTTP 413。文件名按大小写匹配且不得重复。采集时间需带时区，系统统一存为 UTC。支持 JPEG、PNG、WebP 和 BMP 静态图片。单图上限为 10 MiB 和 1600 万像素。保存前会纠正 EXIF 方向、转为 RGB JPEG，并将最长边限制在 2048 像素以内。

| 接口 | 用途 |
| --- | --- |
| `GET /health` | 检查后端是否启动 |
| `POST /imports` | 导入一批图片，返回批次 ID 和逐条结果 |
| `GET /imports/{import_id}` | 查询指定批次 |
| `GET /records` | 查历史记录。支持 `plate_number`、`captured_from`、`captured_to`、`status`、`limit`、`offset`。`offset` 范围为 0 到 2⁶³ − 1 |
| `GET /records/{record_id}/image` | 读取处理后的图片。使用记录中的 `image_url` |

`POST /imports` 同步返回。模型未接入时，有效图片为 `pending_model`，`prediction` 为 `null`。识别成功为 `recognized`，结果包含 `mineral`、`score` 和 `model_version`。坏图、缺少图片或缺少元数据等条目为 `failed`，具体原因见 `error_code`，同批其他条目继续处理。CSV 格式不合法、某行字段多于表头、文件名重复，或本批既没有 CSV 数据行也没有图片时，整批返回 HTTP 422，不写入记录。

## 模型适配和测试

在 `backend/inference.py` 实现 `predict(image)`。输入为 JPEG 字节，输出为 `Prediction`。现有实现返回 `None`，方便在没有模型的情况下开发业务流程。

```powershell
.\.venv\Scripts\python.exe -m pip install httpx
.\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v
```
