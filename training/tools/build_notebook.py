import json
from pathlib import Path

root = Path(__file__).resolve().parent.parent
src = (root / "train_minet_v2.py").read_text(encoding="utf-8")

md = """# Minet V2 DenseNet-201 重训

在你的 Kaggle Notebook 里直接运行本 cell。

运行前确认：
1. 右侧 **Add Data** 添加 `youcefattallah97/minerals-identification-classification`；
2. **Settings → Accelerator** 选 `GPU T4 x2`；
3. **Settings → Internet** 打开（下载 ImageNet 预训练权重）。

产物会写到 `/kaggle/working`：`DenseNet_201-minerals-*.h5` + `class_dict.csv`。

如果只想冒烟测试，把本 cell 最后一行改成：

```python
import sys
sys.argv = ["train_minet_v2.py", "--smoke"]
main()
```
"""

nb = {
    "cells": [
        {"cell_type": "markdown", "metadata": {}, "source": md.splitlines(True)},
        {
            "cell_type": "code",
            "execution_count": None,
            "metadata": {},
            "outputs": [],
            "source": src.splitlines(True),
        },
    ],
    "metadata": {
        "kernelspec": {
            "display_name": "Python 3",
            "language": "python",
            "name": "python3",
        },
        "language_info": {"name": "python"},
        "kaggle": {
            "accelerator": "gpu",
            "isInternetEnabled": True,
            "language": "python",
            "sourceType": "notebook",
        },
    },
    "nbformat": 4,
    "nbformat_minor": 5,
}

out = root / "minet_v2_retrain.ipynb"
out.write_text(json.dumps(nb, ensure_ascii=False, indent=1), encoding="utf-8")
print("wrote", out)