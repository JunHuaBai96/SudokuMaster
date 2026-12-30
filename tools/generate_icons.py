# -*- coding: utf-8 -*-
"""
SudokuMaster 图标生成脚本（仅依赖 Pillow）

生成：
  assets/icon-512.png / icon-192.png / icon-180.png   网页与 PWA 图标
  build/icon.ico, build/icon.png                      Windows / Electron 打包图标
  android/app/src/main/res/mipmap-*/ic_launcher*.png   Android 启动图标（含自适应前景）

用法： python tools/generate_icons.py
"""
import os
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 与 assets/icon.svg 对应的配色
TOP = (63, 106, 196)
MID = (47, 85, 164)
BOTTOM = (31, 58, 124)
GOLD_TOP = (255, 215, 122)
GOLD_BOTTOM = (227, 154, 43)
TILE = (255, 250, 240)


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def gradient(size):
    img = Image.new('RGB', (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            # 沿对角线插值，再叠加轻微左上高光
            t = (x / size * 0.45 + y / size * 0.55)
            if t < 0.55:
                c = lerp(TOP, MID, t / 0.55)
            else:
                c = lerp(MID, BOTTOM, (t - 0.55) / 0.45)
            d = ((x - size * 0.24) ** 2 + (y - size * 0.16) ** 2) ** 0.5 / (size * 0.62)
            glow = max(0.0, 1.0 - d) ** 2 * 0.30
            c = lerp(c, (255, 255, 255), glow)
            px[x, y] = c
    return img


def draw_tiles(draw, size, fg=False):
    """3x3 圆角方块阵列：四角与中心高亮，其余半透明。坐标基于 512 设计稿。"""
    s = size / 512.0
    if fg:
        # 自适应前景：图案整体缩到画布约 58%，留足安全区
        scale = 0.58 * 512 / 332.0
        off = (512 - 332 * scale) / 2.0
        def R(v):
            return (off + (v - 90) * scale) * s
        def S(v):
            return v * scale * s
    else:
        def R(v):
            return v * s
        def S(v):
            return v * s

    bright = [(90, 90), (326, 90), (90, 326), (326, 326)]
    dim = [(208, 90), (90, 208), (326, 208), (208, 326)]
    rad = S(24)
    for (x, y) in dim:
        draw.rounded_rectangle([R(x), R(y), R(x) + S(96), R(y) + S(96)], radius=rad, fill=TILE + (92,))
    for (x, y) in bright:
        draw.rounded_rectangle([R(x), R(y), R(x) + S(96), R(y) + S(96)], radius=rad, fill=TILE + (255,))
    # 中心金色块
    cx0, cy0, cx1, cy1 = R(208), R(208), R(208) + S(96), R(208) + S(96)
    draw.rounded_rectangle([cx0, cy0, cx1, cy1], radius=rad, fill=GOLD_TOP + (255,))
    # 金色块内做自上而下渐变
    grad = Image.new('RGB', (max(1, int(cx1 - cx0)), max(1, int(cy1 - cy0))))
    gp = grad.load()
    for j in range(grad.size[1]):
        c = lerp(GOLD_TOP, GOLD_BOTTOM, j / max(1, grad.size[1] - 1))
        for i in range(grad.size[0]):
            gp[i, j] = c
    mask = Image.new('L', grad.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, grad.size[0] - 1, grad.size[1] - 1], radius=rad, fill=255)
    return grad, (int(cx0), int(cy0)), mask


def render_icon(size, rounded=True):
    """完整图标：渐变底 + 3x3 方块 + 金色中心。"""
    ss = 2  # 超采样
    big = size * ss
    base = gradient(big).convert('RGBA')
    overlay = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    grad, pos, gmask = draw_tiles(d, big, fg=False)
    overlay.paste(grad, pos, gmask)
    base = Image.alpha_composite(base, overlay)
    if rounded:
        mask = Image.new('L', (big, big), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, big - 1, big - 1], radius=int(big * 112 / 512), fill=255)
        out = Image.new('RGBA', (big, big), (0, 0, 0, 0))
        out.paste(base, (0, 0), mask)
        base = out
    else:
        base = base.convert('RGBA')
    return base.resize((size, size), Image.LANCZOS)


def render_foreground(size):
    """Android 自适应图标前景：透明底 + 图形（图形占约 58%）。"""
    ss = 2
    big = size * ss
    overlay = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    grad, pos, gmask = draw_tiles(d, big, fg=True)
    # 前景方块使用纯白不透明，确保在深色背景上清晰
    overlay.paste(grad, pos, gmask)
    return overlay.resize((size, size), Image.LANCZOS)


def save_png(img, rel):
    path = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, 'PNG')
    print('  wrote', rel, img.size)


def main():
    print('Generating web / desktop icons ...')
    master = render_icon(1024)
    save_png(master.resize((512, 512), Image.LANCZOS), 'assets/icon-512.png')
    save_png(master.resize((192, 192), Image.LANCZOS), 'assets/icon-192.png')
    save_png(master.resize((180, 180), Image.LANCZOS), 'assets/icon-180.png')
    save_png(master.resize((256, 256), Image.LANCZOS), 'build/icon.png')
    ico_path = os.path.join(ROOT, 'build', 'icon.ico')
    os.makedirs(os.path.dirname(ico_path), exist_ok=True)
    master.resize((256, 256), Image.LANCZOS).save(
        ico_path, format='ICO',
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    )
    print('  wrote build/icon.ico')

    print('Generating Android mipmap icons ...')
    densities = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
    for name, k in densities.items():
        folder = 'android/app/src/main/res/mipmap-' + name
        legacy = int(48 * k)
        save_png(render_icon(legacy), folder + '/ic_launcher.png')
        save_png(render_icon(legacy, rounded=False).resize((legacy, legacy), Image.LANCZOS), folder + '/ic_launcher_square.png')
        save_png(render_foreground(int(108 * k)), folder + '/ic_launcher_foreground.png')
    print('Done.')


if __name__ == '__main__':
    main()
