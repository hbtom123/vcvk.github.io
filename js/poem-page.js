/*
 * 古典诗词 · 单篇书法页脚本（/poem.html?id=<id>）
 * 静态版：按 id 定位数据包，取到诗词后写入 #poem-data，再按简繁偏好加载 OpenCC 与 /js/calligraphy.js 渲染。
 * 额外功能：复制诗文、分享链接、同作者列表、所属文集与上下首。
 */
(function () {
    'use strict';

    var SC = window.SCPoetry;
    var paper = document.getElementById('paper');
    var poemEl = document.getElementById('poem');
    var panel = document.getElementById('poem-panel');
    var panelTitle = document.getElementById('poem-panel-title');
    var panelBody = document.getElementById('poem-panel-body');
    var actions = document.getElementById('poem-actions');
    var current = null;
    var toastEl = null;
    var toastTimer = 0;

    var variant = 's';
    try {
        var savedVariant = localStorage.getItem('sc_variant');
        if (savedVariant === 's' || savedVariant === 't' || savedVariant === 'original') variant = savedVariant;
    } catch (e) { /* ignore */ }

    // 已生成静态分享页（/poem/<id>/）的诗词 id 列表：后台预取，分享时优先用静态地址
    var curatedIds = null;
    fetch('/data/curated.json', { headers: { 'Accept': 'application/json' } })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (ids) { if (Array.isArray(ids)) curatedIds = ids; })
        .catch(function () { /* ignore */ });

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

    function showToast(text) {
        if (!toastEl) {
            toastEl = document.createElement('div');
            toastEl.className = 'poem-toast';
            toastEl.setAttribute('role', 'status');
            toastEl.setAttribute('aria-live', 'polite');
            toastEl.style.cssText = 'position:fixed;left:50%;bottom:136px;transform:translateX(-50%);z-index:60;'
                + 'padding:6px 16px;border-radius:999px;font-family:var(--kai,serif);font-size:.82rem;'
                + 'letter-spacing:.08em;color:var(--ink,#203028);pointer-events:none;opacity:0;'
                + 'background:color-mix(in srgb,var(--paper,#fff) 88%,transparent);'
                + 'border:1px solid color-mix(in srgb,var(--ink,#203028) 12%,transparent);'
                + 'box-shadow:0 6px 20px rgba(0,0,0,.08);transition:opacity .25s ease;white-space:nowrap;';
            document.body.appendChild(toastEl);
        }
        toastEl.textContent = text;
        toastEl.style.opacity = '0.95';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { toastEl.style.opacity = '0'; }, 1800);
    }

    function getConverter() {
        if (variant === 'original' || !window.OpenCC || typeof window.OpenCC.Converter !== 'function') return null;
        try {
            return variant === 't'
                ? window.OpenCC.Converter({ from: 'cn', to: 't' })
                : window.OpenCC.Converter({ from: 't', to: 'cn' });
        } catch (e) {
            return null;
        }
    }

    function cv(text) {
        var c = getConverter();
        if (!c) return String(text == null ? '' : text);
        try { return c(String(text)); } catch (e) { return String(text == null ? '' : text); }
    }

    function loadScript(src) {
        return new Promise(function (resolve) {
            var script = document.createElement('script');
            script.src = src;
            script.onload = resolve;
            script.onerror = resolve;
            document.body.appendChild(script);
        });
    }

    function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
        }
        return Promise.resolve(legacyCopy(text));
    }

    function legacyCopy(text) {
        try {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            var ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return ok;
        } catch (e) {
            return false;
        }
    }

    function openPanel(title, html) {
        if (!panel) return;
        panelTitle.textContent = title;
        panelBody.innerHTML = html;
        panel.hidden = false;
    }

    function closePanel() {
        if (panel) panel.hidden = true;
    }

    function esc(value) {
        return SC.escapeHtml(value);
    }

    // ---------------- 同作者 ----------------
    function authorBucket(name) {
        var h = 5381;
        for (var i = 0; i < name.length; i++) {
            h = (Math.imul(h, 33) + name.charCodeAt(i)) >>> 0;
        }
        return h % 256;
    }

    function loadItemsByIds(data, ids) {
        var size = data.chunk || 1000;
        var byChunk = {};
        ids.forEach(function (id) {
            var k = Math.floor((id - 1) / size);
            if (!byChunk[k]) byChunk[k] = [];
            byChunk[k].push(id);
        });
        var keys = Object.keys(byChunk);
        return Promise.all(keys.map(function (k) { return SC.loadChunk(parseInt(k, 10)); })).then(function (arrays) {
            var map = {};
            arrays.forEach(function (arr) {
                for (var i = 0; i < arr.length; i++) map[arr[i][0]] = arr[i];
            });
            return ids.map(function (id) { return map[id]; }).filter(Boolean);
        });
    }

    function showSameAuthor() {
        if (!current) return;
        var author = current.author || '';
        if (!author) {
            showToast('这首诗没有作者信息');
            return;
        }
        openPanel('同作者 · ' + cv(author), '<p class="poem-panel-note">正在加载…</p>');
        Promise.all([SC.getCollections(), SC.fetchJSON('/data/a/' + authorBucket(author) + '.json')]).then(function (res) {
            var data = res[0];
            var map = res[1] || {};
            var ids = (map[author] || []).filter(function (id) { return id !== current.id; });
            if (!ids.length) {
                panelBody.innerHTML = '<p class="poem-panel-note">没有找到同一作者的其他作品。</p>';
                return null;
            }
            var total = ids.length;
            ids.sort(function (a, b) { return Math.abs(a - current.id) - Math.abs(b - current.id); });
            var picked = ids.slice(0, 60).sort(function (a, b) { return a - b; });
            return loadItemsByIds(data, picked).then(function (items) {
                var html = '<ul class="poem-panel-list">';
                items.forEach(function (it) {
                    html += '<li><a href="/poem.html?id=' + it[0] + '">' +
                        '<span>' + esc(cv(it[1] || '无题')) + '</span>' +
                        '<span class="meta">#' + it[0] + '</span></a></li>';
                });
                html += '</ul>';
                if (total > picked.length) {
                    html += '<p class="poem-panel-note">共 ' + total + ' 首，这里列出邻近的 ' + picked.length + ' 首；' +
                        '<a href="/search/?q=' + encodeURIComponent(cv(author)) + '">搜索该作者全部作品 →</a></p>';
                }
                panelBody.innerHTML = html;
            });
        }).catch(function () {
            panelBody.innerHTML = '<p class="poem-panel-note">加载失败，请稍后重试。</p>';
        });
    }

    // ---------------- 所属文集 / 上下首 ----------------
    function showCollection() {
        if (!current) return;
        openPanel('所属文集', '<p class="poem-panel-note">正在加载…</p>');
        SC.getCollections().then(function (data) {
            var loc = SC.locatePoem(data, current.id);
            if (!loc) {
                panelBody.innerHTML = '<p class="poem-panel-note">没有找到所属文集。</p>';
                return;
            }
            var c = loc.collection;
            var hasPicker = !c.merged && c.volumes.length > 1;
            var start = (c.merged || c.volumes.length <= 1) ? c.start : (loc.volume ? loc.volume.start : c.start);
            var page = Math.floor((current.id - start) / 50) + 1;
            var href = '/collections/' + c.id + '/';
            var qs = [];
            if (hasPicker && loc.volume) qs.push('volume=' + loc.volume.i);
            if (page > 1) qs.push('page=' + page);
            if (qs.length) href += '?' + qs.join('&');

            var prevId = current.id > c.start ? current.id - 1 : 0;
            var nextId = current.id < c.end ? current.id + 1 : 0;
            var html = '<ul class="poem-panel-list">' +
                '<li><a href="' + href + '"><span>' + esc(cv(c.name)) + (loc.volume ? ' · ' + esc(cv(loc.volume.label)) : '') + '</span>' +
                '<span class="meta">第 ' + page + ' 页</span></a></li>';
            if (prevId) {
                html += '<li><a href="/poem.html?id=' + prevId + '"><span>上一首</span><span class="meta">#' + prevId + '</span></a></li>';
            }
            if (nextId) {
                html += '<li><a href="/poem.html?id=' + nextId + '"><span>下一首</span><span class="meta">#' + nextId + '</span></a></li>';
            }
            html += '</ul><p class="poem-panel-note">该文集共 ' + c.totalCount + ' ' + esc(c.unit) + '。</p>';
            panelBody.innerHTML = html;
        }).catch(function () {
            panelBody.innerHTML = '<p class="poem-panel-note">加载失败，请稍后重试。</p>';
        });
    }

    // ---------------- 复制 / 分享 ----------------
    function copyPoem() {
        if (!current) return;
        var text = cv(current.title) + '\n' + cv(current.author) + '\n' + cv(current.content);
        copyText(text).then(function (ok) {
            showToast(ok ? '已复制诗文' : '复制失败，请手动选择');
        });
    }

    function sharePoem() {
        if (!current) return;
        var title = cv(current.title) + ' · ' + cv(current.author);
        var isCurated = curatedIds && curatedIds.indexOf(current.id) !== -1;
        var url = isCurated ? ('https://vcvk.com/poem/' + current.id + '/') : window.location.href;
        if (navigator.share) {
            navigator.share({ title: title, text: cv(current.title) + ' — ' + cv(current.author), url: url })
                .then(function () { showToast('已分享'); }, function () { /* 用户取消 */ });
            return;
        }
        copyText(url).then(function (ok) {
            showToast(ok ? '链接已复制，可粘贴分享' : '分享失败');
        });
    }

    if (actions) {
        actions.addEventListener('click', function (event) {
            var btn = event.target.closest ? event.target.closest('button[data-action]') : null;
            if (!btn) return;
            event.stopPropagation();
            var action = btn.getAttribute('data-action');
            if (action === 'copy') copyPoem();
            else if (action === 'share') sharePoem();
            else if (action === 'author') showSameAuthor();
            else if (action === 'collection') showCollection();
        });
    }

    if (panel) {
        panel.addEventListener('click', function (event) {
            if (event.target === panel) closePanel();
            var closer = event.target.closest ? event.target.closest('[data-action="close"]') : null;
            if (closer) closePanel();
        });
    }

    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && panel && !panel.hidden) closePanel();
    });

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

        current = { id: poemId, title: title, author: author, content: content, lines: lines };

        var maxLen = 7;
        for (var i = 0; i < lines.length; i++) {
            if (lines[i].length > maxLen) maxLen = lines[i].length;
        }

        if (paper) {
            paper.style.setProperty('--max-chars', maxLen);
            paper.style.setProperty('--author-chars', Math.max(2, author.replace(/\s+/g, '').length));
        }

        var dataEl = document.createElement('script');
        dataEl.type = 'application/json';
        dataEl.id = 'poem-data';
        dataEl.textContent = JSON.stringify({ id: poemId, title: title, author: author, lines: lines });
        document.body.appendChild(dataEl);

        function applyTitle() {
            var display = cv(title);
            var authorDisplay = cv(author);
            var suffix = cv('古典诗词');
            document.title = display ? (display + ' · ' + suffix) : suffix;
            document.documentElement.lang = variant === 't' ? 'zh-TW' : 'zh-CN';
            try {
                var ogTitle = document.querySelector('meta[property="og:title"]');
                var ogDesc = document.querySelector('meta[property="og:description"]');
                var ogUrl = document.querySelector('meta[property="og:url"]');
                var canonical = document.querySelector('link[rel="canonical"]');
                var shareUrl = 'https://vcvk.com/poem.html?id=' + poemId;
                if (ogTitle) ogTitle.setAttribute('content', display + ' · ' + authorDisplay + ' · ' + suffix);
                if (ogDesc) ogDesc.setAttribute('content', authorDisplay + '《' + display + '》：' + cv(content).slice(0, 80));
                if (ogUrl) ogUrl.setAttribute('content', shareUrl);
                if (canonical) canonical.setAttribute('href', shareUrl);
            } catch (e) { /* ignore */ }
        }

        var chain = Promise.resolve();
        if (variant === 's') chain = chain.then(function () { return loadScript('/lib/opencc/t2cn.js'); });
        else if (variant === 't') chain = chain.then(function () { return loadScript('/lib/opencc/cn2t.js'); });
        chain.then(function () {
            applyTitle();
            return loadScript('/js/calligraphy.js?v=3');
        });
    }
})();
