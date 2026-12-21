/*
 * 古典诗词 · 搜索页脚本（/search/）
 *  - 默认在精选文库（13,344 首）中搜索：索引分 20 片（data/sc/0..19.json），并发加载、边下边搜、渐进出结果
 *  - 可切换为「全库搜索」：流式加载 390 个数据包（389,355 首），边加载边匹配并显示进度与已找到的结果
 *  - 提速：同源优先 + jsDelivr 镜像错峰竞速（慢网络自动切镜像），下载过的分片存入 IndexedDB，二次搜索秒开
 */
(function () {
    'use strict';

    var PAGE_SIZE = 30;
    var CORE_SHARDS = 20;      // 精选索引分片数（与 build_data.py 的 CORE_SHARD=700 对应）
    var CORE_CONCURRENCY = 4;

    // 数据版本：数据文件更新后修改此值，使镜像/本地缓存失效
    var DATA_VERSION = '20261221';
    // 镜像源（GitHub 仓库经 jsDelivr CDN）；同源始终作为第一优先，其余按错峰时间依次启动、谁先返回用谁
    var MIRROR_BASES = [
        'https://fastly.jsdelivr.net/gh/hbtom123/vcvk.github.io@main',
        'https://gcore.jsdelivr.net/gh/hbtom123/vcvk.github.io@main'
    ];
    var MIRROR_DELAYS = [2500, 3000];   // 第 1 个镜像在 2.5s 后启动，第 2 个再等 3s
    var MIRROR_TIMEOUT = 20000;         // 单个源超过 20s 未完成则放弃该源

    var SC = window.SCPoetry;
    var output = document.getElementById('search-output');
    var form = document.querySelector('.search-form');
    var input = form ? form.querySelector('input[name="q"]') : null;

    var coreCache = {};        // q -> 完整结果
    var coreCacheKeys = [];
    var coreInflight = {};     // q -> job
    var allPromise = null;     // 全库搜索结果缓存（同一关键词不重复扫描）
    var allKey = '';
    var converter = null;
    var runToken = 0;

    // ---------------- 分片加载：IndexedDB 缓存 + 镜像竞速 ----------------
    var idbPromise = null;
    var shardInflight = {};
    var pCacheFailures = 0;

    function openDb() {
        if (idbPromise) return idbPromise;
        idbPromise = new Promise(function (resolve, reject) {
            if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
            var req;
            try { req = indexedDB.open('vcvk-poetry-cache', 1); } catch (e) { reject(e); return; }
            req.onupgradeneeded = function () {
                var db = req.result;
                if (!db.objectStoreNames.contains('shards')) db.createObjectStore('shards');
            };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error || new Error('idb error')); };
            req.onblocked = function () { reject(new Error('idb blocked')); };
        });
        return idbPromise;
    }

    function cacheGet(key) {
        return openDb().then(function (db) {
            return new Promise(function (resolve) {
                try {
                    var req = db.transaction('shards', 'readonly').objectStore('shards').get(key);
                    req.onsuccess = function () { resolve(req.result || null); };
                    req.onerror = function () { resolve(null); };
                } catch (e) { resolve(null); }
            });
        }).catch(function () { return null; });
    }

    function cachePut(key, value) {
        return openDb().then(function (db) {
            return new Promise(function (resolve) {
                try {
                    var tx = db.transaction('shards', 'readwrite');
                    tx.objectStore('shards').put(value, key);
                    tx.oncomplete = function () { resolve(true); };
                    tx.onerror = function () { resolve(false); };
                    tx.onabort = function () { resolve(false); };
                } catch (e) { resolve(false); }
            });
        }).catch(function () { return false; });
    }

    function raceFetch(path) {
        var sources = [path + '?v=' + DATA_VERSION];
        for (var i = 0; i < MIRROR_BASES.length; i++) {
            sources.push(MIRROR_BASES[i] + path + '?v=' + DATA_VERSION);
        }
        return new Promise(function (resolve, reject) {
            var settled = false;
            var started = 0;
            var finished = 0;
            var lastErr = null;
            var controllers = [];
            var timers = [];

            function done(fn, val) {
                if (settled) return;
                settled = true;
                for (var t = 0; t < timers.length; t++) clearTimeout(timers[t]);
                for (var c = 0; c < controllers.length; c++) {
                    try { controllers[c].abort(); } catch (e) { /* ignore */ }
                }
                fn(val);
            }

            function start(idx) {
                if (settled || idx >= sources.length) return;
                started++;
                var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
                if (ctrl) controllers.push(ctrl);
                var timeoutId = setTimeout(function () {
                    if (ctrl) { try { ctrl.abort(); } catch (e) { /* ignore */ } }
                }, MIRROR_TIMEOUT);
                timers.push(timeoutId);

                fetch(sources[idx], {
                    headers: { 'Accept': 'application/json' },
                    signal: ctrl ? ctrl.signal : undefined
                }).then(function (res) {
                    if (res.status === 404) return null;   // 分片数少于预期：当作空片
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    return res.json();
                }).then(function (arr) {
                    clearTimeout(timeoutId);
                    done(resolve, arr || null);
                }, function (err) {
                    clearTimeout(timeoutId);
                    lastErr = err;
                    finished++;
                    if (settled) return;
                    if (idx + 1 < sources.length && started === idx + 1) start(idx + 1);
                    if (finished >= started && started >= sources.length) {
                        done(reject, lastErr || new Error('加载失败'));
                    }
                });
            }

            function scheduleNext() {
                if (settled || started >= sources.length) return;
                start(started);
                if (started < sources.length) {
                    var delay = MIRROR_DELAYS[Math.min(started - 1, MIRROR_DELAYS.length - 1)];
                    timers.push(setTimeout(scheduleNext, delay));
                }
            }

            scheduleNext();
        });
    }

    // 加载一个分片：先查 IndexedDB，未命中则竞速拉取并写回缓存；返回 { data, fromCache }
    function loadShard(kind, k) {
        var key = kind + ':' + k;
        if (shardInflight[key]) return shardInflight[key];

        var cacheKey = 'v1:' + DATA_VERSION + ':' + kind + ':' + k;
        var path = (kind === 'sc' ? '/data/sc/' : '/data/p/') + k + '.json';
        var promise = cacheGet(cacheKey).then(function (cached) {
            if (cached) return { data: cached, fromCache: true };
            return raceFetch(path).then(function (data) {
                if (data && !(kind === 'p' && pCacheFailures >= 2)) {
                    cachePut(cacheKey, data).then(function (ok) {
                        if (!ok && kind === 'p') pCacheFailures++;
                    });
                }
                return { data: data, fromCache: false };
            });
        });
        promise.then(function () { delete shardInflight[key]; }, function () { delete shardInflight[key]; });
        shardInflight[key] = promise;
        return promise;
    }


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

    function byId(a, b) { return a.id - b.id; }

    // ---------------- 精选文库搜索（分片渐进） ----------------
    function searchCore(q, onProgress) {
        if (coreCache[q]) return Promise.resolve(coreCache[q]);
        var job = coreInflight[q];
        if (!job) {
            job = coreInflight[q] = { listeners: [], hits: [], done: 0, failed: 0, scanned: 0, promise: null };
            job.promise = new Promise(function (resolve, reject) {
                var settled = false;
                var next = 0;
                var needle = q.toLowerCase();

                function emit() {
                    for (var i = 0; i < job.listeners.length; i++) {
                        try { job.listeners[i](job); } catch (e) { /* ignore */ }
                    }
                }

                function finish() {
                    if (settled) return;
                    settled = true;
                    job.hits.sort(byId);
                    var result = { scope: 'core', total: job.hits.length, hits: job.hits, complete: true };
                    coreCache[q] = result;
                    coreCacheKeys.push(q);
                    while (coreCacheKeys.length > 30) { delete coreCache[coreCacheKeys.shift()]; }
                    delete coreInflight[q];
                    resolve(result);
                }

                function launch() {
                    while (!settled && next < CORE_SHARDS && (next - job.done - job.failed) < CORE_CONCURRENCY) {
                        (function (k) {
                            loadShard('sc', k)
                                .then(function (res) { return res.data; })
                                .then(function (arr) {
                                    if (settled) return;
                                    if (arr) {
                                        for (var i = 0; i < arr.length; i++) {
                                            job.scanned++;
                                            if (matches(arr[i], needle)) job.hits.push(hitOf(arr[i]));
                                        }
                                    }
                                    job.done++;
                                    emit();
                                    if (job.done + job.failed === CORE_SHARDS) finish();
                                    else launch();
                                }, function (err) {
                                    if (settled) return;
                                    job.failed++;
                                    if (job.failed > 6) {
                                        settled = true;
                                        delete coreInflight[q];
                                        reject(err);
                                        return;
                                    }
                                    emit();
                                    if (job.done + job.failed === CORE_SHARDS) finish();
                                    else launch();
                                });
                        })(next++);
                    }
                }

                launch();
            });
        }
        if (onProgress) job.listeners.push(onProgress);
        return job.promise;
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
                    hits.sort(byId);
                    resolve({ scope: 'all', total: hits.length, hits: hits, scanned: scanned, complete: true });
                }

                function launch() {
                    while (!settled && next < ks.length && (next - done - failed) < CONCURRENCY) {
                        (function (k) {
                            loadShard('p', k)
                                .then(function (res) { return res.data; })
                                .then(function (arr) {
                                    if (settled) return;
                                    for (var i = 0; i < arr.length; i++) {
                                        scanned++;
                                        if (matches(arr[i], needle)) {
                                            hits.push(hitOf(arr[i]));
                                        }
                                    }
                                    done++;
                                    if (onProgress) onProgress(done, ks.length, scanned, hits);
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
                                    if (onProgress) onProgress(done, ks.length, scanned, hits);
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
        var complete = result.complete !== false;
        var progress = result.progress || null;
        var hits = result.hits;
        var total = result.total;
        var html = '';

        if (complete) {
            html += '<p class="sr-summary">“' + SC.escapeHtml(q) + '” · 共 ' + total + ' 条</p>';
            if (state.scope === 'core') {
                html += '<p class="sr-note">精选文库（13,344 首）内的结果 · <a href="' + buildUrl(q, 1, 'all') + '" data-action="full">在全部 389,355 首中搜索 →</a></p>';
            } else {
                html += '<p class="sr-note">已搜索全部 389,355 首（含全唐诗、全宋诗、全宋词、御定全唐詩）</p>';
            }
        } else {
            var pct = progress && progress.total ? Math.floor(progress.done * 100 / progress.total) : 0;
            html += '<p class="sr-summary">“' + SC.escapeHtml(q) + '” · 已找到 ' + total + ' 条' +
                (progress ? '（搜索中 ' + progress.done + ' / ' + progress.total + '）' : '（搜索中…）') + '</p>';
            html += '<div class="sr-progress-bar"><span style="width:' + pct + '%"></span></div>';
            if (state.scope === 'core') {
                html += '<p class="sr-note">正在加载精选文库（13,344 首）并搜索，结果会随加载逐步补全…</p>';
            } else {
                html += '<p class="sr-note">正在加载全库数据并搜索（共约 90 MB，网络较慢时需要几分钟），结果会随加载逐步补全…</p>';
            }
        }

        if (complete && total === 0) {
            html += '<p class="sr-empty">没有找到相关诗文，换个词试试。</p>';
        }

        var pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
        var page = complete ? Math.min(Math.max(1, state.page), pageCount) : 1;
        var start = (page - 1) * PAGE_SIZE;
        var slice = hits.slice(start, start + PAGE_SIZE);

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

        if (complete && pageCount > 1) {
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
            var p = (allKey === key && allPromise) ? allPromise : (allKey = key, allPromise = searchAll(state.q, function (done, total, scanned, hits) {
                if (token !== runToken) return;
                // 进度条每次更新；结果列表每 10 包刷新一次，避免频繁重绘
                if (done === total || done % 10 === 0) {
                    renderResult(state, {
                        scope: 'all', total: hits.length, hits: hits.slice().sort(byId),
                        complete: false, progress: { done: done, total: total }
                    });
                }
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
        searchCore(state.q, function (job) {
            if (token !== runToken) return;
            renderResult(state, {
                scope: 'core', total: job.hits.length, hits: job.hits.slice().sort(byId),
                complete: false, progress: { done: job.done + job.failed, total: CORE_SHARDS }
            });
        }).then(function (result) {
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
