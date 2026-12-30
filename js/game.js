/* SudokuMaster - 启动入口 */
(function () {
    'use strict';

    var APP_VERSION = '1.0.0';

    function boot() {
        var versionEl = document.getElementById('versionLabel');
        if (versionEl) versionEl.textContent = 'v' + APP_VERSION;
        window.SudokuMasterApp = { version: APP_VERSION };

        // 首局先用标准 / 中等占位，UI 构造时会按用户上次的偏好重新生成
        var game = new SudokuGame('standard', 'medium');
        var audio = window.MusicEngine ? new window.MusicEngine() : null;
        var ui = new SudokuUI(game, { audio: audio });

        window.game = ui.game;
        window.ui = ui;
        window.audioEngine = audio;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
