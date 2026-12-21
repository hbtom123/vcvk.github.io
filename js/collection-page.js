/*
 * 古典诗词 · 文集页脚本（/collections/<id>/）
 * 静态版：分卷与分页都在浏览器端完成，按需加载对应的数据包。
 */
(function () {
    'use strict';

    var PAGE_SIZE = 50;
    var SC = window.SCPoetry;
    var listEl = document.getElementById('poem-list');
    var pagerEl = document.getElementById('pager');
    var volumeSelect = document.getElementById('volume');
    var state = {
        data: null,
        collection: null,
        volumeIndex: 0,
        page: 1,
        total: 0,
        pageCount: 1,
        converter: null
    };
    var navToken = 0;

    function parseParams() {
        var params = new URLSearchParams(window.location.search);
        var v = parseInt(params.get('volume'), 10);
        var p = parseInt(params.get('page'), 10);
        return { volume: isNaN(v) ? null : v, page: (isNaN(p) || p < 1) ? 1 : p };
    }

    function showPicker() {
        var c = state.collection;
        return !!c && !c.merged && c.volumes.length > 1;
    }

    function pageUrl(volumeIndex, page) {
        var parts = [];
        if (showPicker()) {
            parts.push('volume=' + volumeIndex);
        }
        if (page > 1) {
            parts.push('page=' + page);
        }
        return window.location.pathname + (parts.length ? '?' + parts.join('&') : '');
    }

    function volumeByIndex(volumeIndex) {
        var c = state.collection;
        if (!c) return null;
        for (var i = 0; i < c.volumes.length; i++) {
            if (c.volumes[i].i === volumeIndex) return c.volumes[i];
        }
        return null;
    }

    function renderPager() {
        if (!pagerEl) return;
        if (state.pageCount <= 1) {
            pagerEl.hidden = true;
            pagerEl.innerHTML = '';
            return;
        }
        pagerEl.hidden = false;
        var html = '';
        if (state.page > 1) {
            html += '<a href="' + pageUrl(state.volumeIndex, state.page - 1) + '">← 上一页</a>';
        } else {
            html += '<span class="disabled">← 上一页</span>';
        }
        html += '<span>第 ' + state.page + ' / ' + state.pageCount + ' 页</span>';
        if (state.page < state.pageCount) {
            html += '<a href="' + pageUrl(state.volumeIndex, state.page + 1) + '">下一页 →</a>';
        } else {
            html += '<span class="disabled">下一页 →</span>';
        }
        html += '<span class="pager-jump"><input type="number" min="1" max="' + state.pageCount +
            '" value="' + state.page + '" aria-label="跳转到页码" inputmode="numeric" />' +
            '<button type="button" data-jump>跳转</button></span>';
        pagerEl.innerHTML = html;
    }

    function jumpToPage(value) {
        var page = parseInt(value, 10);
        if (isNaN(page)) return;
        page = Math.max(1, Math.min(page, state.pageCount));
        navigate(state.volumeIndex, page, true);
    }

    if (pagerEl) {
        pagerEl.addEventListener('click', function (event) {
            var btn = event.target.closest ? event.target.closest('button[data-jump]') : null;
            if (!btn) return;
            var input = pagerEl.querySelector('.pager-jump input');
            if (input) jumpToPage(input.value);
        });
        pagerEl.addEventListener('keydown', function (event) {
            if (event.key !== 'Enter') return;
            var input = event.target.closest ? event.target.closest('.pager-jump input') : null;
            if (!input) return;
            event.preventDefault();
            jumpToPage(input.value);
        });
    }

    function renderItems(items) {
        var conv = state.converter;
        var html = '';
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            var title = conv ? conv(it[1]) : it[1];
            var author = conv ? conv(it[2]) : it[2];
            html += '<li><a href="/poem.html?id=' + it[0] + '">' +
                '<span class="poem-list-title">' + SC.escapeHtml(title) + '</span>' +
                '<span class="poem-list-author">' + SC.escapeHtml(author) + '</span></a></li>';
        }
        listEl.innerHTML = html;
    }

    function navigate(volumeIndex, page, push) {
        var c = state.collection;
        var vol = showPicker() ? volumeByIndex(volumeIndex) : null;
        var total = c.merged ? c.totalCount : (vol ? vol.count : c.totalCount);
        var startId = c.merged ? c.start : (vol ? vol.start : c.start);
        var pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
        page = Math.max(1, Math.min(page, pageCount));

        state.volumeIndex = showPicker() && vol ? vol.i : (c.volumes.length ? c.volumes[0].i : 0);
        state.total = total;
        state.pageCount = pageCount;
        state.page = page;

        if (volumeSelect) {
            volumeSelect.value = String(state.volumeIndex);
        }

        var token = ++navToken;
        if (push) {
            var url = pageUrl(state.volumeIndex, page);
            if (url !== window.location.pathname + window.location.search) {
                window.history.pushState({ volume: state.volumeIndex, page: page }, '', url);
            }
        }

        renderPager();

        var offset = (page - 1) * PAGE_SIZE;
        var count = Math.min(PAGE_SIZE, total - offset);
        listEl.innerHTML = '<li class="poem-list-status">加载中…</li>';
        return SC.loadRange(state.data, startId + offset, startId + offset + count - 1).then(function (items) {
            if (token !== navToken) return;
            renderItems(items);
            if (push) {
                var top = listEl.getBoundingClientRect().top + window.pageYOffset - 96;
                window.scrollTo(0, Math.max(0, top));
            }
        }).catch(function (err) {
            if (token !== navToken) return;
            listEl.innerHTML = '<li class="poem-list-status">加载失败：' + SC.escapeHtml(err.message || err) + '</li>';
        });
    }

    function init() {
        SC.getCollections().then(function (data) {
            state.data = data;
            var cid = document.body.getAttribute('data-collection');
            var collection = SC.findCollection(data, cid);
            if (!collection) {
                listEl.innerHTML = '<li class="poem-list-status">未找到该文集</li>';
                return;
            }
            state.collection = collection;
            var params = parseParams();

            if (volumeSelect) {
                volumeSelect.addEventListener('change', function () {
                    navigate(parseInt(volumeSelect.value, 10), 1, true);
                });
                if (volumeSelect.form) {
                    volumeSelect.form.addEventListener('submit', function (e) {
                        e.preventDefault();
                        navigate(parseInt(volumeSelect.value, 10), 1, true);
                    });
                }
            }

            window.addEventListener('popstate', function () {
                var p = parseParams();
                var vol = p.volume !== null ? volumeByIndex(p.volume) : null;
                navigate(vol ? vol.i : (collection.volumes[0] ? collection.volumes[0].i : 0), p.page, false);
            });

            return SC.converterReady().then(function (conv) {
                state.converter = conv;
                var initialVolume = 0;
                if (showPicker()) {
                    var wanted = params.volume !== null ? volumeByIndex(params.volume) : null;
                    initialVolume = wanted ? wanted.i : collection.volumes[0].i;
                }
                navigate(initialVolume, params.page, false);
            });
        }).catch(function (err) {
            listEl.innerHTML = '<li class="poem-list-status">加载失败：' + SC.escapeHtml(err.message || err) + '</li>';
        });
    }

    init();
})();
