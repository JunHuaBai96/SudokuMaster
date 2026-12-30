'use strict';

/**
 * electron-builder afterPack 钩子：
 * 在未启用内置代码签名时，用 rcedit 为打包后的 exe 写入图标、版本号与文件信息，
 * 让资源管理器、任务管理器和快捷方式都能显示正确的应用身份。
 */
const path = require('path');

module.exports = async function afterPack(context) {
    if (context.electronPlatformName !== 'win32') return;
    const rcedit = require('rcedit');
    const root = path.join(__dirname, '..');
    const exe = path.join(context.appOutDir, 'SudokuMaster.exe');
    const icon = path.join(root, 'build', 'icon.ico');
    const version = context.packager.appInfo.version;

    await rcedit(exe, {
        icon,
        'file-version': version,
        'product-version': version,
        'version-string': {
            FileDescription: 'SudokuMaster 数独大师',
            ProductName: 'SudokuMaster',
            CompanyName: 'JunHuaBai',
            LegalCopyright: 'Copyright © 2026 JunHuaBai',
            OriginalFilename: 'SudokuMaster.exe',
            InternalName: 'SudokuMaster'
        }
    });
    console.log('  • rcedit           embedded icon & version info into', path.basename(exe), 'v' + version);
};
