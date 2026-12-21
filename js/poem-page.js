/*
 * 古典诗词 · 单篇书法页脚本（/poem.html?id=<id>）
 * 静态版：按 id 定位数据包，取到诗词后写入 #poem-data，再加载 /js/calligraphy.js 渲染。
 */
(function () {
    'use strict';

    var SC = window.SCPoetry;
    var paper = document.getElementById('paper');
    var poemEl = document.getElementById('poem');

    function fail(message) {
        document.title = '古典诗词';
        if (poemEl) {
            poemEl.innerHTML = '';
            var p = document.createElement('p');
            p.className = 'poem-message';
            p.textContent = message;
            poemEl.appendChild(p);
        }
    }

    var params = new URLSearchParams(window.location.search);
    var id = parseInt(params.get('id'), 10);
    if (!id || id < 1) {
        fail('缺少诗词编号');
        return;
    }

    SC.getCollections().then(function (data) {
        var loc = SC.locatePoem(data, id);
        if (!loc) {
            fail('没有找到这首诗');
            return null;
        }
        return SC.loadRange(data, id, id).then(function (items) {
            if (!items.length) {
                fail('没有找到这首诗');
                return;
            }
            render(items[0]);
        });
    }).catch(function () {
        fail('加载失败，请稍后重试');
    });

    function render(item) {
        var poemId = item[0];
        var title = item[1] || '';
        var author = item[2] || '';
        var content = item[3] || '';
        var lines = SC.splitIntoColumns(content);
        if (!lines.length) {
            lines = ['此中有真意', '欲辨已忘言'];
        }

        var maxLen = 7;
        for (var i = 0; i < lines.length; i++) {
            if (lines[i].length > maxLen) maxLen = lines[i].length;
        }

        document.title = (title || '古典诗词') + ' · 古典诗词';
        if (paper) {
            paper.style.setProperty('--max-chars', maxLen);
            paper.style.setProperty('--author-chars', Math.max(2, author.replace(/\s+/g, '').length));
        }

        var dataEl = document.createElement('script');
        dataEl.type = 'application/json';
        dataEl.id = 'poem-data';
        dataEl.textContent = JSON.stringify({ id: poemId, title: title, author: author, lines: lines });
        document.body.appendChild(dataEl);

        var script = document.createElement('script');
        script.src = '/js/calligraphy.js';
        script.onerror = function () { fail('脚本加载失败，请刷新重试'); };
        document.body.appendChild(script);
    }
})();
