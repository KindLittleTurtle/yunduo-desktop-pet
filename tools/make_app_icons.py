#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""从 idle_00.png 生成多平台应用图标。"""
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, "pets", "yunduo", "assets", "idle_00.png")
OUT = os.path.join(ROOT, "pets", "yunduo", "build")


def main():
    os.makedirs(OUT, exist_ok=True)
    image = Image.open(SOURCE).convert("RGBA")
    box = image.getbbox() or (0, 0, image.width, image.height)
    image = image.crop(box)
    side = max(image.size)
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.alpha_composite(image, ((side - image.width) // 2, (side - image.height) // 2))
    icon_1024 = canvas.resize((1024, 1024), Image.Resampling.LANCZOS)
    icon_1024.save(os.path.join(OUT, "icon.png"))
    icon_1024.save(
        os.path.join(OUT, "icon.ico"),
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    icon_1024.save(os.path.join(OUT, "icon.icns"), format="ICNS")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
