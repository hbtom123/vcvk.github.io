/*
 * 古典诗词 · 简繁切换浮层（书法页：首页 / 单篇页）
 * 与文集页 /js/variant.js 共用偏好键 sc_variant：s=简体 / t=繁体 / original=原文
 * 点击后保存偏好并刷新页面，由页面脚本按偏好加载对应的 OpenCC 字典。
 */
(function () {
    'use strict';

    var root = document.getElementById('variant-dock');
    if (!root) return;

    var buttons = Array.prototype.slice.call(root.querySelectorAll('[data-variant]'));
    var current = 's';
    try {
        var saved = localStorage.getItem('sc_variant');
        if (saved === 's' || saved === 't' || saved === 'original') current = saved;
    } catch (e) { /* ignore */ }

    function paint() {
        buttons.forEach(function (button) {
            var active = button.getAttribute('data-variant') === current;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    buttons.forEach(function (button) {
        button.addEventListener('click', function (event) {
            event.stopPropagation();
            var next = button.getAttribute('data-variant');
            if (!next || next === current) return;
            try { localStorage.setItem('sc_variant', next); } catch (e) { /* ignore */ }
            window.location.reload();
        });
    });

    paint();
})();
