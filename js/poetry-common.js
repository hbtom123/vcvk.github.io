/*
 * 古典诗词 · 静态版公共脚本
 * 数据布局：
 *   /data/collections.json  文集 / 分卷元数据（含每卷 id 区间）
 *   /data/p/<k>.json        按全局 id 每 1000 首一包：[[id,title,author,content],...]
 *   /data/search-core.json  精选集（13,344 首）
 */
(function (global) {
    'use strict';

    var collectionsPromise = null;
    var chunkCache = {};
    var chunkPromises = {};

    function fetchJSON(url) {
        return fetch(url, { headers: { 'Accept': 'application/json' } }).then(function (res) {
            if (!res.ok) {
                throw new Error('HTTP ' + res.status + ' ' + url);
            }
            return res.json();
        });
    }

    function getCollections() {
        if (!collectionsPromise) {
            collectionsPromise = fetchJSON('/data/collections.json').catch(function (err) {
                collectionsPromise = null;
                throw err;
            });
        }
        return collectionsPromise;
    }

    function chunkIndex(id, chunkSize) {
        return Math.floor((id - 1) / (chunkSize || 1000));
    }

    // 读取一个数据包（带内存缓存，供文集页 / 单篇页使用）
    function loadChunk(k) {
        if (chunkCache[k]) {
            return Promise.resolve(chunkCache[k]);
        }
        if (!chunkPromises[k]) {
            chunkPromises[k] = fetchJSON('/data/p/' + k + '.json').then(function (data) {
                chunkCache[k] = data;
                delete chunkPromises[k];
                return data;
            }, function (err) {
                delete chunkPromises[k];
                throw err;
            });
        }
        return chunkPromises[k];
    }

    function findCollection(data, id) {
        for (var i = 0; i < data.collections.length; i++) {
            if (data.collections[i].id === id) {
                return data.collections[i];
            }
        }
        return null;
    }

    // 定位某首诗：返回 { collection, volumeIndex, volume }
    function locatePoem(data, id) {
        for (var i = 0; i < data.collections.length; i++) {
            var c = data.collections[i];
            if (id < c.start || id > c.end) {
                continue;
            }
            if (c.merged || c.volumes.length <= 1) {
                return { collection: c, volumeIndex: c.volumes.length ? c.volumes[0].i : 0, volume: c.volumes[0] || null };
            }
            for (var j = 0; j < c.volumes.length; j++) {
                var v = c.volumes[j];
                if (id >= v.start && id <= v.end) {
                    return { collection: c, volumeIndex: v.i, volume: v };
                }
            }
            return { collection: c, volumeIndex: c.volumes[0].i, volume: c.volumes[0] };
        }
        return null;
    }

    // 读取 id 区间 [startId, endId] 内的全部诗词（自动按需加载所需的数据包）
    function loadRange(data, startId, endId) {
        var size = data.chunk || 1000;
        var k0 = chunkIndex(startId, size);
        var k1 = chunkIndex(endId, size);
        var ks = [];
        for (var k = k0; k <= k1; k++) {
            ks.push(k);
        }
        return Promise.all(ks.map(loadChunk)).then(function (arrays) {
            var items = [];
            for (var a = 0; a < arrays.length; a++) {
                var arr = arrays[a];
                for (var i = 0; i < arr.length; i++) {
                    var item = arr[i];
                    if (item[0] >= startId && item[0] <= endId) {
                        items.push(item);
                    }
                }
            }
            return items;
        });
    }

    // 把整首诗按标点 / 换行切成书法列（与 ScApp.Services.CalligraphyText.SplitIntoColumns 一致）
    function isPunctuation(ch) {
        try {
            return /^\p{P}$/u.test(ch);
        } catch (e) {
            return false;
        }
    }

    function splitIntoColumns(content) {
        var columns = [];
        var current = '';

        function flush() {
            var value = current.trim();
            current = '';
            if (!value) {
                return;
            }
            if (value.length <= 18) {
                columns.push(value);
                return;
            }
            var parts = Math.ceil(value.length / 12);
            var size = Math.ceil(value.length / parts);
            for (var offset = 0; offset < value.length; offset += size) {
                columns.push(value.slice(offset, offset + size));
            }
        }

        var chars = Array.from(String(content || ''));
        for (var i = 0; i < chars.length; i++) {
            var ch = chars[i];
            if (ch === '\r' || ch === '\n' || ch === ' ' || ch === '\u3000' || isPunctuation(ch)) {
                flush();
                continue;
            }
            current += ch;
        }
        flush();
        return columns;
    }

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // ---------------- 简繁转换（与 /js/variant.js 的偏好一致） ----------------
    function currentVariant() {
        try {
            return localStorage.getItem('sc_variant') === 't' ? 't' : 's';
        } catch (e) {
            return 's';
        }
    }

    // 等待 variant.js 动态加载的 OpenCC 就绪，返回转换函数或 null（原文模式）
    function converterReady() {
        var mode = currentVariant();
        if (mode !== 's' && mode !== 't') {
            return Promise.resolve(null);
        }
        return new Promise(function (resolve) {
            var started = Date.now();
            (function check() {
                if (global.OpenCC && typeof global.OpenCC.Converter === 'function') {
                    try {
                        resolve(mode === 's'
                            ? global.OpenCC.Converter({ from: 't', to: 'cn' })
                            : global.OpenCC.Converter({ from: 'cn', to: 't' }));
                        return;
                    } catch (e) {
                        // 继续重试
                    }
                }
                if (Date.now() - started > 3000) {
                    resolve(null);
                    return;
                }
                setTimeout(check, 50);
            })();
        });
    }

    global.SCPoetry = {
        fetchJSON: fetchJSON,
        getCollections: getCollections,
        loadChunk: loadChunk,
        loadRange: loadRange,
        findCollection: findCollection,
        locatePoem: locatePoem,
        splitIntoColumns: splitIntoColumns,
        escapeHtml: escapeHtml,
        currentVariant: currentVariant,
        converterReady: converterReady
    };
})(window);
