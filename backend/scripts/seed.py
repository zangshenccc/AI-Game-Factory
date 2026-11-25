"""生成示例素材目录，演示真实目录结构与各类文件。

用法：python -m backend.scripts.seed
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.app import safe_paths as sp  # noqa: E402

BTC_MD = """# 比特币历史月价格

> 数据性质：AI 搜集整理的历史行情摘要，用于游戏数值参考。
> 价格为美元计价，标注为区间均价。

| 月份 | 均价 | 最低 | 最高 |
| --- | --- | --- | --- |
| 2023-01 | 16500 | 15500 | 17500 |
| 2023-02 | 23500 | 21500 | 25500 |
| 2023-03 | 28000 | 26500 | 29500 |
| 2023-04 | 28500 | 27000 | 30500 |
| 2023-05 | 27000 | 26000 | 29000 |

## 观察

- 波动区间在 15% 到 25% 之间
- 适合做「限时优惠」类玩法的价格锚点
"""

NVDA_MD = """# 英伟达历史月价格

> 数据性质：AI 搜集整理的历史行情摘要。

| 月份 | 均价 | 备注 |
| --- | --- | --- |
| 2023-01 | 220 | 财报前回调 |
| 2023-02 | 255 | AI 概念催化 |
| 2023-03 | 265 | 营收指引超预期 |
| 2023-04 | 275 | 延续强势 |

## 用途

可作为「合成公司」玩法的初始资产与成长曲线参考。
"""

GDD_MD = """# 游戏设计文档（GDD）

## 核心循环

1. 玩家进入关卡
2. 拖拽/点击完成操作
3. 结算奖励与道具
4. 解锁下一关

## 胜负条件

- 达成目标即胜利
- 步数耗尽或触发死局即失败

## 首发功能

- 核心玩法
- 关卡系统
- 存档
- 激励广告
"""

README_MD = """# GameAssets

本目录是 AI Game Factory 的真实素材与资料库。

Codex 可以直接访问本目录，读取、创建、修改 Markdown 文件，
以及存取图片、音频、视频等素材。

## 目录约定

- `历史资料/` — AI 搜集整理的资料
- `游戏素材/` — 图片、音频、视频等素材
- `设计文档/` — 策划与设计文档
"""

TXT = """素材素材规格说明
==================

图片：PNG，透明背景，512x512
音频：MP3，44.1kHz，单声道
视频：MP4，H.264，720p

命名规则：类别_用途_序号
"""


def _png_placeholder(path: Path, color: tuple[int, int, int]) -> None:
    """生成一张纯色 PNG 作为占位素材。"""
    try:
        from PIL import Image
    except ImportError:
        return
    img = Image.new("RGBA", (256, 256), color + (255,))
    img.save(path)


def _wav_placeholder(path: Path) -> None:
    """生成一段 1 秒的静音 WAV。"""
    import struct
    import wave

    with wave.open(str(path), "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(44100)
        wf.writeframes(struct.pack("<h", 0) * 44100)


def main() -> None:
    root = sp.ROOT
    files = {
        "历史资料/金融数据/比特币历史月价格.md": BTC_MD,
        "历史资料/金融数据/英伟达历史月价格.md": NVDA_MD,
        "设计文档/GDD.md": GDD_MD,
        "README.md": README_MD,
        "游戏素材/规格说明.txt": TXT,
    }

    for rel, content in files.items():
        target = root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
        print(f"写入 {rel}")

    png_dir = root / "游戏素材" / "图片"
    png_dir.mkdir(parents=True, exist_ok=True)
    _png_placeholder(png_dir / "货物_烤串_01.png", (216, 121, 74))
    _png_placeholder(png_dir / "货物_辣椒_01.png", (198, 62, 62))
    _png_placeholder(png_dir / "UI_按钮_主按钮.png", (47, 111, 237))
    print("写入 3 张占位 PNG")

    audio_dir = root / "游戏素材" / "音频"
    audio_dir.mkdir(parents=True, exist_ok=True)
    _wav_placeholder(audio_dir / "音效_点击.wav")
    print("写入 1 个占位 WAV")

    print(f"\n示例数据已生成于 {root}")


if __name__ == "__main__":
    main()
