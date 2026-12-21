/*
 * 古典诗词 · 搜索页脚本（/search/）
 *  - 默认在精选文库（13,344 首）中即时搜索
 *  - 可切换为「全库搜索」：流式加载 390 个数据包（389,355 首），边加载边匹配并显示进度
 */
(function () {
    'use strict';

    var PAGE_SIZE = 30;
    var SC = window.SCPoetry;
    var output = document.getElementById('search-output');
    var form = document.querySelector('.search-form');
    var input = form ? form.querySelector('input[name="q"]') : null;

    var corePromise = null;
    var allPromise = null;      // 全库搜索结果缓存（同一关键词不重复扫描）
    var allKey = '';
    var converter = null;
    var runToken = 0;

    function getConverter() {
        if (converter === null) {
            try {
                converter = (window.OpenCC && typeof window.OpenCC.Converter === 'function')
                    ? window.OpenCC.Converter({ from: 't', to: 'cn' })
                    : false;
            } catch (e) {
                converter = false;
            }
        }
        return converter || null;
    }

    function simp(text) {
        var c = getConverter();
        if (!c) return text;
        try {
            return c(String(text));
        } catch (e) {
            return text;
        }
    }

    function parseParams() {
        var params = new URLSearchParams(window.location.search);
        var q = (params.get('q') || '').trim();
        var page = parseInt(params.get('page'), 10);
        var scope = params.get('scope') === 'all' ? 'all' : 'core';
        return { q: q, page: (isNaN(page) || page < 1) ? 1 : page, scope: scope };
    }

    function buildUrl(q, page, scope) {
        var parts = [];
        if (q) parts.push('q=' + encodeURIComponent(q));
        if (scope === 'all') parts.push('scope=all');
        if (page > 1) parts.push('page=' + page);
        return '/search/' + (parts.length ? '?' + parts.join('&') : '');
    }

    function snippetOf(content) {
        var text = String(content || '');
        return text.length > 120 ? text.slice(0, 120) + '…' : text;
    }

    function matches(item, needle) {
        return String(item[1]).toLowerCase().indexOf(needle) !== -1
            || String(item[2]).toLowerCase().indexOf(needle) !== -1
            || String(item[3]).toLowerCase().indexOf(needle) !== -1;
    }

    function hitOf(item) {
        return { id: item[0], title: item[1], author: item[2], snippet: snippetOf(item[3]) };
    }

    // ---------------- 精选文库搜索 ----------------
    function searchCore(q) {
        if (!corePromise) {
            corePromise = SC.fetchJSON('/data/search-core.json');
        }
        return corePromise.then(function (items) {
            var needle = q.toLowerCase();
            var hits = [];
            for (var i = 0; i < items.length; i++) {
                if (matches(items[i], needle)) {
                    hits.push(hitOf(items[i]));
                }
            }
            return { scope: 'core', total: hits.length, hits: hits };
        });
    }

    // ---------------- 全库流式搜索 ----------------
    function searchAll(q, onProgress) {
        return SC.getCollections().then(function (data) {
            var size = data.chunk || 1000;
            var total = data.stats.poems;
            var last = Math.floor((total - 1) / size);
            var ks = [];
            for (var k = 0; k <= last; k++) {
                ks.push(k);
            }
            var needle = q.toLowerCase();
            var hits = [];
            var done = 0;
            var scanned = 0;
            var next = 0;
            var failed = 0;
            var CONCURRENCY = 4;

            return new Promise(function (resolve, reject) {
                var settled = false;

                function finish() {
                    if (settled) return;
                    settled = true;
                    hits.sort(function (a, b) { return a.id - b.id; });
                    resolve({ scope: 'all', total: hits.length, hits: hits, scanned: scanned });
                }

                function launch() {
                    while (!settled && next < ks.length && (next - done - failed) < CONCURRENCY) {
                        (function (k) {
                            fetch('/data/p/' + k + '.json', { headers: { 'Accept': 'application/json' } })
                                .then(function (res) {
                                    if (!res.ok) throw new Error('HTTP ' + res.status);
                                    return res.json();
                                })
                                .then(function (arr) {
                                    if (settled) return;
                                    for (var i = 0; i < arr.length; i++) {
                                        scanned++;
                                        if (matches(arr[i], needle)) {
                                            hits.push(hitOf(arr[i]));
                                        }
                                    }
                                    done++;
                                    if (onProgress) onProgress(done, ks.length, scanned);
                                    if (done + failed === ks.length) {
                                        finish();
                                    } else {
                                        launch();
                                    }
                                }, function (err) {
                                    if (settled) return;
                                    failed++;
                                    if (failed > 10) {
                                        settled = true;
                                        reject(err);
                                        return;
                                    }
                                    if (done + failed === ks.length) {
                                        finish();
                                    } else {
                                        launch();
                                    }
                                });
                        })(ks[next++]);
                    }
                }

                launch();
            });
        });
    }

    // ---------------- 渲染 ----------------
    function renderResult(state, result) {
        var q = state.q;
        var html = '';
        html += '<p class="sr-summary">“' + SC.escapeHtml(q) + '” · 共 ' + result.total + ' 条</p>';

        if (state.scope === 'core') {
            html += '<p class="sr-note">精选文库（13,344 首）内的结果 · <a href="' + buildUrl(q, 1, 'all') + '" data-action="full">在全部 389,355 首中搜索 →</a></p>';
        } else {
            html += '<p class="sr-note">已搜索全部 389,355 首（含全唐诗、全宋诗、全宋词、御定全唐詩）</p>';
        }

        if (result.total === 0) {
            html += '<p class="sr-empty">没有找到相关诗文，换个词试试。</p>';
        }

        var pageCount = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
        var page = Math.min(Math.max(1, state.page), pageCount);
        var start = (page - 1) * PAGE_SIZE;
        var slice = result.hits.slice(start, start + PAGE_SIZE);

        if (slice.length) {
            html += '<ol class="sr-list">';
            for (var i = 0; i < slice.length; i++) {
                var h = slice[i];
                html += '<li class="sr-item">' +
                    '<a class="sr-link" href="/poem.html?id=' + h.id + '">' +
                    '<span class="sr-title">' + SC.escapeHtml(simp(h.title)) + '</span>' +
                    '<span class="sr-author">' + SC.escapeHtml(simp(h.author)) + '</span>' +
                    '</a>' +
                    '<p class="sr-snippet">' + SC.escapeHtml(simp(h.snippet)) + '</p>' +
                    '</li>';
            }
            html += '</ol>';
        }

        if (pageCount > 1) {
            html += '<nav class="sr-pager">';
            html += page > 1
                ? '<a href="' + buildUrl(q, page - 1, state.scope) + '">上一页</a>'
                : '<span class="disabled">上一页</span>';
            html += '<span>' + page + ' / ' + pageCount + '</span>';
            html += page < pageCount
                ? '<a href="' + buildUrl(q, page + 1, state.scope) + '">下一页</a>'
                : '<span class="disabled">下一页</span>';
            html += '</nav>';
        }
        output.innerHTML = html;
    }

    function showProgress(done, total, scanned) {
        var percent = Math.floor(done * 100 / total);
        output.innerHTML = '<p class="sr-progress">正在加载全库数据并搜索… ' + percent + '%（' + done + ' / ' + total + ' 包，已匹配 ' + scanned + ' 首）</p>' +
            '<div class="sr-progress-bar"><span style="width:' + percent + '%"></span></div>';
    }

    // ---------------- 主流程 ----------------
    function run(state, push) {
        var token = ++runToken;
        if (input) input.value = state.q;
        document.body.classList.toggle('has-query', !!state.q);

        if (push) {
            var url = buildUrl(state.q, state.page, state.scope);
            if (url !== window.location.pathname + window.location.search) {
                window.history.pushState({ q: state.q, page: state.page, scope: state.scope }, '', url);
            }
        }

        if (!state.q) {
            output.innerHTML = '';
            return;
        }

        if (state.scope === 'all') {
            var key = state.q;
            var p = (allKey === key && allPromise) ? allPromise : (allKey = key, allPromise = searchAll(state.q, function (done, total, scanned) {
                if (token === runToken) showProgress(done, total, scanned);
            }));
            output.innerHTML = '<p class="sr-progress">正在准备全库搜索…</p>';
            p.then(function (result) {
                if (token !== runToken) return;
                renderResult(state, result);
            }).catch(function (err) {
                if (token !== runToken) return;
                output.innerHTML = '<p class="sr-empty">全库搜索失败：' + SC.escapeHtml(err.message || err) + '，请稍后重试。</p>';
            });
            return;
        }

        output.innerHTML = '<p class="sr-progress">搜索中…</p>';
        searchCore(state.q).then(function (result) {
            if (token !== runToken) return;
            renderResult(state, result);
        }).catch(function (err) {
            if (token !== runToken) return;
            output.innerHTML = '<p class="sr-empty">搜索失败：' + SC.escapeHtml(err.message || err) + '，请稍后重试。</p>';
        });
    }

    // 结果区内的翻页 / 全库搜索链接：不整页刷新
    output.addEventListener('click', function (e) {
        var link = e.target.closest ? e.target.closest('a') : null;
        if (!link || !output.contains(link)) return;
        var href = link.getAttribute('href') || '';
        if (href.indexOf('/search/') !== 0) return;
        e.preventDefault();
        var next = parseParamsFromUrl(href);
        run(next, true);
        output.scrollTop = 0;
    });

    function parseParamsFromUrl(url) {
        var qIndex = url.indexOf('?');
        var params = new URLSearchParams(qIndex >= 0 ? url.slice(qIndex + 1) : '');
        var q = (params.get('q') || '').trim();
        var page = parseInt(params.get('page'), 10);
        return {
            q: q,
            page: (isNaN(page) || page < 1) ? 1 : page,
            scope: params.get('scope') === 'all' ? 'all' : 'core'
        };
    }

    window.addEventListener('popstate', function () {
        run(parseParams(), false);
    });

    // 初始加载
    var initial = parseParams();
    run(initial, false);
})();
