# -*- coding: utf-8 -*-
"""把网页资源内联为 dist/SudokuMaster-<version>.html 单文件离线版。"""
import base64
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION = json.load(open(os.path.join(ROOT, 'package.json'), encoding='utf-8'))['version']


def data_uri(path, mime):
    with open(path, 'rb') as fh:
        return 'data:%s;base64,%s' % (mime, base64.b64encode(fh.read()).decode('ascii'))


def main():
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()

    # 单文件版本需要内联脚本与样式，放宽对应 CSP 指令
    html = html.replace(
        "script-src 'self'; style-src 'self' 'unsafe-inline'",
        "script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'"
    )

    def replace_css(match):
        rel = match.group(1)
        css = open(os.path.join(ROOT, rel), encoding='utf-8').read()
        return '<style>\n' + css + '\n</style>'

    def replace_js(match):
        rel = match.group(1)
        js = open(os.path.join(ROOT, rel), encoding='utf-8').read().replace('</script>', '<\\/script>')
        return '<script>\n' + js + '\n</script>'

    html = re.sub(r'<link rel="stylesheet" href="(css/[^"]+)">', replace_css, html)
    html = re.sub(r'<script src="(js/[^"]+)"></script>', replace_js, html)

    html = html.replace(
        'href="assets/icon.svg"',
        'href="' + data_uri(os.path.join(ROOT, 'assets', 'icon.svg'), 'image/svg+xml') + '"'
    )
    html = html.replace(
        'href="assets/icon-192.png"',
        'href="' + data_uri(os.path.join(ROOT, 'assets', 'icon-192.png'), 'image/png') + '"'
    )

    out = os.path.join(ROOT, 'dist', 'SudokuMaster-%s.html' % VERSION)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(html)
    print('wrote', out, os.path.getsize(out), 'bytes')


if __name__ == '__main__':
    main()
