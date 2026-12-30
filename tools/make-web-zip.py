# -*- coding: utf-8 -*-
"""把网页版资源打成 dist/SudokuMaster-<version>-web.zip（解压后双击 index.html 即可游玩）。"""
import json
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION = json.load(open(os.path.join(ROOT, 'package.json'), encoding='utf-8'))['version']

FILES = ['index.html']
for d in ('css', 'js', 'assets'):
    for base, _, names in os.walk(os.path.join(ROOT, d)):
        for n in sorted(names):
            FILES.append(os.path.relpath(os.path.join(base, n), ROOT).replace('\\', '/'))


def main():
    out = os.path.join(ROOT, 'dist', 'SudokuMaster-%s-web.zip' % VERSION)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    prefix = 'SudokuMaster-%s/' % VERSION
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for f in FILES:
            z.write(os.path.join(ROOT, f), prefix + f)
    print('wrote', out, os.path.getsize(out), 'bytes,', len(FILES), 'files')


if __name__ == '__main__':
    main()
