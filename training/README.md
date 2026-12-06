# 矿种识别模型训练

本目录是 `backend/` 所用矿种识别模型的训练流程：在 Minet v2 数据集上微调 DenseNet-201，得到 7 类矿物图片分类模型。Hugging Face 上发布的 [`DenseNet_201-minerals-0.93-inference.h5`](https://huggingface.co/pxyyyppp/chuyan-densenet201-minet-v2) 由本流程的一次训练导出，指标记录见 [`runs/densenet201-minet-v2-0.93/`](runs/densenet201-minet-v2-0.93/)。

## 目录内容

| 文件 | 用途 |
| --- | --- |
| `train_minet_v2.py` | 训练脚本，Kaggle 与本地通用 |
| `minet_v2_retrain.ipynb` | 内容与训练脚本相同的 Kaggle Notebook，由 `tools/build_notebook.py` 生成 |
| `kernel-metadata.json` | `kaggle kernels push` 用的元数据（notebook 模式） |
| `kernel-metadata-script.json` | 同上，script 模式 |
| `export_inference_model.py` | 去掉优化器状态，导出部署用权重 |
| `tools/spotcheck_7classes.py` | 每类取一张数据集原图，对训练好的模型做抽查 |
| `tools/build_notebook.py` | 从 `train_minet_v2.py` 重新生成 notebook |
| `requirements.txt` | 本地运行的依赖 |
| `runs/` | 已有训练的指标记录，不含权重 |

## 前置条件

- 数据集：[`youcefattallah97/minerals-identification-classification`](https://www.kaggle.com/datasets/youcefattallah97/minerals-identification-classification)（CC BY 4.0，5,640 张、7 类），图片按 `Minet 5640 Images/<class>/` 存放。在 Kaggle 上脚本会自动定位，本地运行时用 `--data-dir` 指定该目录。
- GPU：正式训练需要 GPU，Kaggle 的 T4 或 P100 即可。Kaggle 账号需先完成手机验证才能使用 GPU。
- 版本：训练环境的 Keras 必须与 `backend/requirements-model.txt` 固定的版本一致（`keras==3.13.2`），本地运行的 `requirements.txt` 同时把 TensorFlow 固定为后端使用的 2.20.0。用更新的 Keras 保存的权重后端无法加载，详见[导出部署用权重](#导出部署用权重)。

## 方式 A：Kaggle 网页

1. 登录 Kaggle，在 Settings 中完成 Phone Verification。
2. 点击 Create → Notebook，再用 File → Import Notebook 导入 `minet_v2_retrain.ipynb`。也可以新建 notebook，把 `train_minet_v2.py` 的全部内容粘贴进一个 cell。
3. 在右侧点击 + Add Input → Datasets，搜索 `youcefattallah97` 或 `Minet v2`，添加 `minerals-identification-classification`。
4. 在 Session options 中把 Accelerator 设为 `GPU T4 x2`（或 P100），并打开 Internet，以下载 ImageNet 预训练权重。
5. 点击 Run All。日志会打印 TensorFlow/Keras 版本、每个 epoch 的 loss、准确率和学习率，以及最终的测试集准确率。
6. 训练结束后在 Output 面板下载模型与指标文件。

Kaggle 镜像自带的 Keras 版本会随时间变化。脚本开头会打印 Keras 版本；若高于 3.13.2，在 notebook 第一个 cell 执行 `%pip install keras==3.13.2`，重启 session 后再 Run All。

## 方式 B：Kaggle CLI

```bash
pip install kaggle
# 把自己账号的 kaggle.json 放到 ~/.kaggle/kaggle.json

# 1) 把 training/kernel-metadata.json 里的 id 改为 你的用户名/minet-v2-densenet201-retrain
# 2) 推送并运行
kaggle kernels push -p training

# 3) 查看状态
kaggle kernels status 你的用户名/minet-v2-densenet201-retrain

# 4) 下载输出
kaggle kernels output 你的用户名/minet-v2-densenet201-retrain -p training/output
```

`kernel-metadata.json` 默认是 notebook 模式（`code_file` 为 `minet_v2_retrain.ipynb`）。改用 script 模式时，把 `kernel-metadata-script.json` 复制为 `kernel-metadata.json`，再修改 `id`。

## 方式 C：本地运行

```bash
pip install -r training/requirements.txt
python training/train_minet_v2.py --data-dir "路径/Minet 5640 Images" --out-dir training/output
```

先用 `--smoke` 做一轮冒烟测试（每类 2 张训练、1 张验证、1 张测试，共 1 个 epoch）：

```bash
python training/train_minet_v2.py --data-dir "路径/Minet 5640 Images" --out-dir training/output --smoke --no-pretrained
```

- `--no-pretrained` 不加载 ImageNet 预训练权重，只用于离线冒烟。正式训练不要加，否则精度会差很多。
- 原生 Windows 上 TensorFlow 自 2.11 起不再支持 GPU，会退回 CPU。冒烟测试一轮在 CPU 上约半分钟，完整的 30 个 epoch 不要用纯 CPU 跑。

## 输出文件

| 文件 | 内容 |
| --- | --- |
| `DenseNet_201-minerals-<准确率>.h5` | 训练好的模型（`.h5` 保存失败时改为 `.keras`） |
| `class_dict.csv` | 推理用类别表：`class_index,class,height,width,scale by,Offset`，0–6 按字母序 |
| `classification_report.txt` | 测试集每类的 precision、recall、F1 |
| `confusion_matrix.csv` | 7×7 混淆矩阵 |
| `history.csv` | 训练历史 |
| `training_log.csv` | 逐 epoch 记录，内容与 `history.csv` 相同 |
| `metrics.json` | 测试准确率、类别映射、模型文件名 |

不要拿数据集里的 `Minerals_5640.csv` 当推理映射表：它是分号分隔、类名大写、没有索引，只是统计表。

## 导出部署用权重

训练保存的 `.h5` 带有 Adamax 优化器状态，约 226 MB。`export_inference_model.py` 去掉优化器状态另存为 `<名称>-inference.h5`，约 77 MB，权重逐张量不变；与模型同目录的 `class_dict.csv` 会一并复制。

```bash
python training/export_inference_model.py --model training/output/DenseNet_201-minerals-0.93.h5
```

用该脚本处理 `runs/densenet201-minet-v2-0.93/` 对应的训练产物，得到的文件与 Hugging Face 上发布的权重逐字节一致（SHA-256 以 `40a1f23d` 开头，与 `backend/download_model.py` 中的校验值相同）。

**版本约束**：`.h5` 的序列化格式随 Keras 版本变化。导出和后端加载用的都是 `backend/requirements-model.txt` 固定的 Keras 3.13.2，它读不了更新的 Keras 保存的文件：实测用 Keras 3.15.1 训练出的模型会报 `GlorotUniform.__init__() got an unexpected keyword argument 'input_axes'`。训练时请固定 `keras==3.13.2`。该格式也不能被 TF 2.15 / Keras 2 加载。

后端默认从 Hugging Face 按固定提交下载并校验 SHA-256。换用新训练的权重时，重新发布后更新 `backend/download_model.py` 中的 `MODEL_REVISION`、文件名和 SHA-256；本地自测可用 `CHUYAN_MODEL_PATH` 直接指向导出的文件。

## 抽查

`tools/spotcheck_7classes.py` 通过 Kaggle 公开 API 每类下载一张数据集原图，对训练好的模型做抽查，并把结果写到 `--out-dir` 下的 `spotcheck_report.json`（默认为当前目录下的 `spotcheck`）。

```bash
python training/tools/spotcheck_7classes.py --model training/output/DenseNet_201-minerals-0.93-inference.h5
```

## 训练记录：`runs/densenet201-minet-v2-0.93/`

这是 Hugging Face 上已发布模型对应的记录，在 Kaggle 上训练，权重由 Keras 3.13.2 保存。

- 测试集 1,129 张，准确率 93.53%（73 张错误），宏平均 F1 为 0.9097。
- 最多 30 个 epoch，在第 23 个 epoch 后由 `EarlyStopping` 结束。验证集准确率在第 15 个 epoch 最高（93.62%），最终权重复制自该 epoch。
- 数据集原 notebook 报告的测试集准确率为 83.53%（测试集同为 1,129 张，186 张错误），宏平均 F1 为 0.7750。

| 类别 | precision | recall | F1 | 测试张数 |
| --- | --- | --- | --- | --- |
| biotite（黑云母） | 0.9412 | 0.9720 | 0.9563 | 214 |
| bornite（斑铜矿） | 0.9275 | 0.7619 | 0.8366 | 84 |
| chrysocolla（硅孔雀石） | 0.8509 | 0.8981 | 0.8739 | 108 |
| malachite（孔雀石） | 0.9550 | 0.9550 | 0.9550 | 200 |
| muscovite（白云母） | 0.8689 | 0.7681 | 0.8154 | 69 |
| pyrite（黄铁矿） | 0.9515 | 0.9954 | 0.9730 | 217 |
| quartz（石英） | 0.9578 | 0.9578 | 0.9578 | 237 |

这些指标来自 Minet v2 的测试集划分，再次训练会随随机性有所波动，也不代表现场图片上的识别效果。

## 训练配置

`train_minet_v2.py` 是数据集原 notebook `densenet-201-first-contribution` 的 Keras 3 / tf.data 移植版，保留了原架构、数据划分、增强方式和优化器：

- 数据：扫描 `Minet 5640 Images/<class>/*`，按 60/20/20 分层划分，`random_state=123`。训练前逐张解码，无法读取的图片会被剔除并打印路径。
- 增强：训练集随机水平翻转 + 随机垂直翻转。
- 输入：模型接收 0–255 的原始像素，内部先 `Rescaling(1/255)`，再做 ImageNet mean/std 归一化（等价于 DenseNet 的 `preprocess_input`），因此 `class_dict.csv` 的 `scale by=1, Offset=0` 不变。
- 模型：`DenseNet201(include_top=False, weights='imagenet', pooling='max')` → BatchNorm → Dense(256, kernel L2=0.016) → Dropout(0.45) → Dense(7, softmax)。
- 优化器：Adamax。前 3 个 epoch 冻结 backbone、只训分类头，lr=1e-3；之后解冻 backbone 微调，lr=1e-4。共 30 个 epoch，batch 32。
- 回调：`ReduceLROnPlateau`（监控 `val_accuracy`，patience=2，factor=0.5）+ `EarlyStopping`（监控 `val_accuracy`，patience=8，`restore_best_weights`）。
- 保存：`model.save(...h5)`，失败时改存 `.keras`，同时生成 `class_dict.csv` 和评估文件。

### 版本演进

v1、v2 的结果都已弃用，当前脚本为 v3：

- **v1**：原样移植原 notebook 的 LRA 回调。epoch 2 的训练准确率从 24.3% 回落到 21.1% 时立刻回滚权重并降低学习率，连续 3 次后在 epoch 4 早停，保存的是 epoch 1 的 24% 模型。
- **v2**：把 `Rescaling + Normalization` 放进模型，换成标准回调，但仍是全量 backbone + lr=1e-3。训练准确率停在 21% 左右（多数类 quartz 约占 21%），val_loss 在 epoch 1 异常达到 227，基本塌到多数类。
- **v3（当前）**：去掉 `activity_regularizer` 和 `bias_regularizer`，只保留 kernel L2；前 3 个 epoch 冻结 backbone 只训分类头，解冻后用 lr=1e-4 微调；监控 `val_accuracy`。

## 修改 notebook

`minet_v2_retrain.ipynb` 由 `train_minet_v2.py` 生成。改动训练脚本后重新生成：

```bash
python training/tools/build_notebook.py
```

## 许可证与引用

- 数据集：CC BY 4.0，作者 Youcef Attallah。
- 原 notebook：Apache 2.0，基于 gpiosenka 的 Kaggle notebook “Minerals F1 Score 90”。
- 论文：*Densely connected convolutional networks for mineral identification using an improved dataset Minet v2*，Next Research (2026)，DOI `10.1016/j.nexres.2026.102296`。
