(function () {
    'use strict';

    var dataElement = document.getElementById('poem-data');
    var poem = { title: '', author: '', lines: [] };
    try {
        poem = JSON.parse(dataElement.textContent || '{}');
    } catch (error) {
        poem = { title: '', author: '', lines: [] };
    }

    // 静态版：遵循简繁偏好（localStorage sc_variant：s=简体 / t=繁体 / original=原文），默认简体
    var variantMode = 's';
    try {
        var savedVariant = localStorage.getItem('sc_variant');
        if (savedVariant === 's' || savedVariant === 't' || savedVariant === 'original') {
            variantMode = savedVariant;
        }
    } catch (error) {
        variantMode = 's';
    }

    var converter = null;
    try {
        if (variantMode !== 'original' && window.OpenCC && typeof window.OpenCC.Converter === 'function') {
            converter = variantMode === 't'
                ? window.OpenCC.Converter({ from: 'cn', to: 't' })
                : window.OpenCC.Converter({ from: 't', to: 'cn' });
        }
    } catch (error) {
        converter = null;
    }

    function simplify(value) {
        if (!converter || typeof value !== 'string') return value;
        try {
            return converter(value);
        } catch (error) {
            return value;
        }
    }

    function normalizePoem(raw) {
        return {
            id: raw.id || 0,
            title: simplify(raw.title || ''),
            author: simplify(raw.author || ''),
            lines: (raw.lines || [])
                .map(simplify)
                .map(function (line) { return String(line).trim(); })
                .filter(function (line) { return line.length > 0; })
        };
    }

    poem = normalizePoem(poem);

    if (poem.lines.length === 0) {
        poem.lines = ['此中有真意', '欲辨已忘言'];
    }

    function getPageSize() {
        var width = window.innerWidth;
        if (width >= 1000) return 8;
        if (width >= 760) return 5;
        return 4;
    }

    var pageSize = getPageSize();
    var paper = document.getElementById('paper');
    var poemEl = document.getElementById('poem');
    var sideEl = document.querySelector('.side');
    var titleEl = document.getElementById('title');
    var authorEl = document.getElementById('author');
    var prevButton = document.getElementById('prev-page');
    var nextButton = document.getElementById('next-page');
    var pageStatus = document.getElementById('page-status');
    var paperInner = document.querySelector('.paper-inner');

    var currentPage = 0;
    var pageCount = 1;

    function characterSlot(character, columnIndex, charIndex) {
        var slot = document.createElement('span');
        slot.className = 'char-slot';
        slot.style.setProperty('--delay', '-' + ((columnIndex * 0.23) + (charIndex * 0.07)) + 's');
        slot.style.setProperty('--duration', (3.8 + ((columnIndex + charIndex) % 5) * 0.26) + 's');
        slot.style.setProperty('--drift-x', ((charIndex % 2 === 0) ? 1 : -1) * (2 + (columnIndex % 3)) + 'px');
        slot.style.setProperty('--drift-r', ((columnIndex + charIndex) % 2 === 0 ? 0.6 : -0.6) + 'deg');

        var char = document.createElement('span');
        char.className = 'char';
        char.textContent = character;
        slot.appendChild(char);
        return slot;
    }

    function buildPage(page, animate) {
        pageCount = Math.max(1, Math.ceil(poem.lines.length / pageSize));
        currentPage = Math.max(0, Math.min(page, pageCount - 1));

        var lines = poem.lines.slice(currentPage * pageSize, currentPage * pageSize + pageSize);
        poemEl.innerHTML = '';

        lines.forEach(function (line, columnIndex) {
            var column = document.createElement('div');
            column.className = 'column';
            column.style.setProperty('--col-shift', (columnIndex % 3) * 2 + 'px');

            Array.from(line).forEach(function (character, charIndex) {
                column.appendChild(characterSlot(character, columnIndex, charIndex));
            });

            poemEl.appendChild(column);
        });

        if (animate) {
            poemEl.classList.remove('page-in');
            void poemEl.offsetWidth;
            poemEl.classList.add('page-in');
        }

        var multiPage = pageCount > 1;
        prevButton.hidden = !multiPage;
        nextButton.hidden = !multiPage;
        prevButton.disabled = currentPage === 0;
        nextButton.disabled = currentPage === pageCount - 1;

        pageStatus.innerHTML = '';
        if (multiPage) {
            for (var offset = -2; offset <= 2; offset++) {
                var pageNumber = currentPage + 1 + offset;
                if (pageNumber < 1 || pageNumber > pageCount) {
                    var empty = document.createElement('span');
                    empty.className = 'page-bump-empty';
                    empty.setAttribute('aria-hidden', 'true');
                    pageStatus.appendChild(empty);
                    continue;
                }
                var dot = document.createElement('button');
                dot.type = 'button';
                dot.className = 'page-dot' + (offset === 0 ? ' active' : '');
                dot.setAttribute('aria-label', '第' + pageNumber + '页');
                if (offset === 0) {
                    dot.setAttribute('aria-current', 'page');
                }
                dot.addEventListener('click', (function (target) {
                    return function (event) {
                        event.stopPropagation();
                        buildPage(target - 1, true);
                    };
                })(pageNumber));
                pageStatus.appendChild(dot);
            }
        }

        fitTitle();
    }

    function renderPoem() {
        renderTitle(poem.title);
        renderAuthor(poem.author);
        buildPage(0, false);
    }

    function renderAuthor(value) {
        var text = String(value || '');
        authorEl.innerHTML = '';
        Array.from(text).forEach(function (character, index) {
            authorEl.appendChild(characterSlot(character, 2, index));
        });
    }

    function fitTitle() {
        var chars = Number(titleEl.style.getPropertyValue('--title-chars')) || 6;
        var poemHeight = poemEl.getBoundingClientRect().height;
        var bodySize = parseFloat(window.getComputedStyle(poemEl).fontSize) || 48;
        if (poemHeight <= 0 || chars <= 0) return;

        var base = bodySize * 0.62;
        var fitted = poemHeight / (chars * 1.12);
        var size = Math.max(10, Math.min(base, fitted));
        titleEl.style.fontSize = size + 'px';

        var titleHeight = titleEl.getBoundingClientRect().height;
        if (titleHeight > poemHeight && titleHeight > 0) {
            var adjusted = size * (poemHeight / titleHeight) * 0.98;
            titleEl.style.fontSize = Math.max(10, adjusted) + 'px';
        }
    }

    function renderTitle(value) {
        var text = String(value || '');
        titleEl.innerHTML = '';
        if (text.length === 0) return;

        var columns = text.length > 12 ? 2 : 1;
        var size = Math.ceil(text.length / columns);
        titleEl.style.setProperty('--title-chars', size);

        for (var index = 0; index < columns; index++) {
            var chunk = text.slice(index * size, (index + 1) * size);
            if (chunk.length === 0) break;
            var span = document.createElement('span');
            span.className = 'title-column';
            Array.from(chunk).forEach(function (character, charIndex) {
                span.appendChild(characterSlot(character, index, charIndex));
            });
            titleEl.appendChild(span);
        }
    }

    function changePage(delta) {
        if (pageCount <= 1) return;
        buildPage(currentPage + delta, true);
    }

    prevButton.addEventListener('click', function (event) {
        event.stopPropagation();
        changePage(-1);
    });
    nextButton.addEventListener('click', function (event) {
        event.stopPropagation();
        changePage(1);
    });

    document.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowLeft') changePage(-1);
        if (event.key === 'ArrowRight') changePage(1);
    });

    var themes = [
        { key: 'morning', name: '晨雾竹影', scene: 'bamboo' },
        { key: 'shan', name: '青岚山水', scene: 'landscape' },
        { key: 'rice', name: '素纸微光', scene: 'both' },
        { key: 'pine', name: '松风日影', scene: 'pine' },
        { key: 'snow', name: '雪霁初晴', scene: 'landscape' },
        { key: 'nightink', name: '墨夜竹影', scene: 'bamboo' },
        { key: 'nightmoon', name: '月下寒山', scene: 'landscape' },
        { key: 'starry', name: '星夜听泉', scene: 'both' },
        { key: 'candle', name: '烛影摇红', scene: 'pine' }
    ];

    var themeIndex = 0;

    function trackPreference(kind, key) {
        try {
            var storageKey = 'sc_calligraphy_stats';
            var stats = JSON.parse(localStorage.getItem(storageKey) || '{}');
            stats[kind] = stats[kind] || {};
            stats[kind][key] = (stats[kind][key] || 0) + 1;
            localStorage.setItem(storageKey, JSON.stringify(stats));
            window.dispatchEvent(new CustomEvent('calligraphy-preference', {
                detail: { kind: kind, key: key }
            }));
        } catch (error) {
            // Ignore private-mode storage failures.
        }
    }

    function defaultThemeKey() {
        var hour = new Date().getHours();
        return (hour >= 6 && hour < 18) ? 'morning' : 'nightink';
    }

    function applyTheme(theme, persist) {
        var foundIndex = themes.findIndex(function (item) { return item.key === theme.key; });
        themeIndex = foundIndex >= 0 ? foundIndex : 0;
        var current = themes[themeIndex];
        document.body.dataset.theme = current.key;
        document.body.dataset.scene = current.scene;
        if (persist) {
            try {
                localStorage.setItem('sc_calligraphy_theme', current.key);
            } catch (error) {
                // Ignore private-mode storage failures.
            }
        }
    }

    var savedThemeKey = null;
    try {
        savedThemeKey = localStorage.getItem('sc_calligraphy_theme');
    } catch (error) {
        savedThemeKey = null;
    }
    var initialKey = savedThemeKey || defaultThemeKey();
    var savedIndex = themes.findIndex(function (item) { return item.key === initialKey; });
    applyTheme(themes[savedIndex >= 0 ? savedIndex : 0], false);

    var themeAnimating = false;

    function switchTheme(index) {
        var apply = function () {
            applyTheme(themes[index], true);
        };

        if (themeAnimating
            || rotating
            || typeof document.startViewTransition !== 'function'
            || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            apply();
            return;
        }

        themeAnimating = true;
        try {
            var transition = document.startViewTransition(apply);
            transition.finished.finally(function () { themeAnimating = false; });
        } catch (error) {
            themeAnimating = false;
            apply();
        }
    }

    document.body.addEventListener('click', function (event) {
        if (event.target.closest('.poem, .side, .home-seal, .search-dock, .page-arrow, .page-status, .variant-dock, .poem-actions, .poem-panel, .poem-toast')) {
            return;
        }
        themeIndex = (themeIndex + 1) % themes.length;
        switchTheme(themeIndex);
        trackPreference('theme', themes[themeIndex].key);
    });

    var motions = [
        { key: 'float', cls: 'motion-float' },
        { key: 'wave', cls: 'motion-wave' },
        { key: 'ink', cls: 'motion-ink' },
        { key: 'still', cls: 'motion-still' }
    ];

    var motionIndex = 0;

    function applyMotion(index) {
        motionIndex = (index + motions.length) % motions.length;
        paper.classList.remove.apply(paper.classList, motions.map(function (item) { return item.cls; }));
        paper.classList.add(motions[motionIndex].cls);
        trackPreference('motion', motions[motionIndex].key);
    }

    [poemEl, sideEl].forEach(function (element) {
        element.addEventListener('click', function (event) {
            if (Date.now() < suppressClickUntil) return;
            event.stopPropagation();
            applyMotion(motionIndex + 1);
        });
    });

    authorEl.addEventListener('click', function (event) {
        if (Date.now() < suppressClickUntil) return;
        event.stopPropagation();
        toggleFullscreen();
    });

    var autoTimer = 0;
    var rotating = false;
    var suppressClickUntil = 0;

    if (document.body.dataset.autoRotate === 'true') {
        titleEl.addEventListener('click', function (event) {
            if (Date.now() < suppressClickUntil) return;
            event.stopPropagation();
            toggleAutoRotate();
        });

        // 静态版：首页默认开启自动轮换（每 60 秒交叉淡入淡出切到下一首）；点标题或按空格可暂停 / 继续
        toggleAutoRotate(true);
    }

    var toastEl = null;
    var toastTimer = 0;

    function showToast(text) {
        if (!toastEl) {
            toastEl = document.createElement('div');
            toastEl.className = 'poem-toast';
            toastEl.setAttribute('role', 'status');
            toastEl.setAttribute('aria-live', 'polite');
            toastEl.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:40;'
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

    function toggleAutoRotate(silent) {
        if (autoTimer) {
            clearInterval(autoTimer);
            autoTimer = 0;
            document.body.classList.remove('auto-rotating');
            if (!silent) showToast('已暂停自动轮换 · 点标题或按空格继续');
            return;
        }
        autoTimer = setInterval(rotatePoem, 60000);
        document.body.classList.add('auto-rotating');
        if (!silent) showToast('已开启自动轮换 · 每 60 秒切换');
    }

    if (document.body.dataset.autoRotate === 'true') {
        document.addEventListener('keydown', function (event) {
            if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.key !== ' ' && event.code !== 'Space') return;
            var target = event.target;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
                || target.tagName === 'SELECT' || target.isContentEditable)) return;
            event.preventDefault();
            toggleAutoRotate();
        });
    }

    // 静态版：首页从内嵌诗池（/data/home-poems.js → window.SC_HOME_POOL）中随机取下一首
    function requestRandomPoem(excludeId) {
        var pool = window.SC_HOME_POOL || [];
        if (pool.length) {
            var candidates = [];
            for (var i = 0; i < pool.length; i++) {
                if (pool[i].id !== excludeId) candidates.push(pool[i]);
            }
            if (!candidates.length) candidates = pool;
            return Promise.resolve(candidates[Math.floor(Math.random() * candidates.length)]);
        }
        return fetch('/api/random-poem?exclude=' + encodeURIComponent(excludeId || 0), {
            headers: { 'Accept': 'application/json' }
        }).then(function (response) {
            return response.ok ? response.json() : null;
        });
    }

    function rotatePoem(duration) {
        if (rotating || themeAnimating) return;
        rotating = true;

        requestRandomPoem(poem.id || 0)
            .then(function (data) {
                if (!data) {
                    rotating = false;
                    return;
                }

                var nextTitle = data.title ? simplify(data.title) : '';
                var siteSuffix = simplify('古典诗词');
                document.title = nextTitle ? (nextTitle + ' · ' + siteSuffix) : siteSuffix;
                crossFadePoem(data, duration || 7000);
            })
            .catch(function () {
                rotating = false;
            });
    }

    function clonePoemLayer() {
        if (!paperInner) return null;

        var clone = paperInner.cloneNode(true);
        clone.removeAttribute('id');
        clone.querySelectorAll('[id]').forEach(function (element) {
            element.removeAttribute('id');
        });
        clone.setAttribute('aria-hidden', 'true');
        clone.classList.add('poem-cross-old');

        var originals = paperInner.querySelectorAll('.char-slot');
        var copies = clone.querySelectorAll('.char-slot');
        for (var index = 0; index < copies.length && index < originals.length; index++) {
            copies[index].style.animation = 'none';
            copies[index].style.transform = window.getComputedStyle(originals[index]).transform;
        }

        clone.style.position = 'absolute';

        var paperRect = paper.getBoundingClientRect();
        var innerRect = paperInner.getBoundingClientRect();
        clone.style.left = (innerRect.left - paperRect.left) + 'px';
        clone.style.top = (innerRect.top - paperRect.top) + 'px';
        clone.style.width = innerRect.width + 'px';
        clone.style.height = innerRect.height + 'px';
        clone.style.zIndex = '3';
        clone.style.pointerEvents = 'none';
        clone.style.opacity = '1';
        paper.appendChild(clone);
        return clone;
    }

    function crossFadePoem(data, duration) {
        var clone = clonePoemLayer();
        duration = duration || 7000;

        if (!clone || !paperInner) {
            if (paperInner) {
                paperInner.style.opacity = '';
                paperInner.style.transition = '';
                paperInner.classList.remove('swapping');
            }
            poem = normalizePoem(data);
            renderPoem();
            rotating = false;
            return;
        }

        // Let the frozen copy paint before the live layer is hidden and rebuilt.
        requestAnimationFrame(function () {
            requestAnimationFrame(function () {
                paperInner.style.transition = 'none';
                paperInner.style.opacity = '0';
                paperInner.classList.add('swapping');

                poem = normalizePoem(data);
                renderPoem();

                void paperInner.offsetWidth;
                paperInner.style.transition = 'opacity ' + duration + 'ms linear';
                paperInner.style.opacity = '1';

                requestAnimationFrame(function () {
                    clone.style.transition = 'opacity ' + duration + 'ms linear';
                    clone.style.opacity = '0';
                });

                setTimeout(function () {
                    if (clone.parentNode) {
                        clone.parentNode.removeChild(clone);
                    }
                    paperInner.style.transition = '';
                    paperInner.style.opacity = '';
                    paperInner.classList.remove('swapping');
                    rotating = false;
                }, duration + 260);
            });
        });
    }

    var touchStartX = 0;
    var touchStartY = 0;
    var touchStartAt = 0;

    document.addEventListener('touchstart', function (event) {
        if (event.touches.length !== 1) {
            touchStartAt = 0;
            return;
        }
        if (event.target.closest('a, button, input, textarea, select, .search-dock, .page-status')) {
            touchStartAt = 0;
            return;
        }
        touchStartX = event.touches[0].clientX;
        touchStartY = event.touches[0].clientY;
        touchStartAt = Date.now();
    }, { passive: true });

    document.addEventListener('touchend', function (event) {
        if (!touchStartAt) return;

        var elapsed = Date.now() - touchStartAt;
        touchStartAt = 0;
        if (elapsed > 900) return;

        var touch = event.changedTouches[0];
        var dx = touch.clientX - touchStartX;
        var dy = touch.clientY - touchStartY;
        if (Math.abs(dx) < 45 && Math.abs(dy) < 45) return;

        suppressClickUntil = Date.now() + 500;

        if (Math.abs(dx) >= Math.abs(dy)) {
            changePage(dx < 0 ? 1 : -1);
            return;
        }

        if (document.body.dataset.autoRotate === 'true') {
            rotatePoem(1400);
        }
    }, { passive: true });

    function toggleFullscreen() {
        var root = document.documentElement;
        if (document.fullscreenElement || document.webkitFullscreenElement) {
            var exit = document.exitFullscreen || document.webkitExitFullscreen;
            if (exit) exit.call(document);
            return;
        }

        var request = root.requestFullscreen || root.webkitRequestFullscreen;
        if (!request) return;
        try {
            var result = request.call(root);
            if (result && typeof result.catch === 'function') {
                result.catch(function () {});
            }
        } catch (error) {
            // Fullscreen can be blocked by the browser.
        }
    }

    var resizeTimer = 0;
    window.addEventListener('resize', function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            var currentLineStart = currentPage * pageSize;
            var nextPageSize = getPageSize();
            if (nextPageSize !== pageSize) {
                pageSize = nextPageSize;
                buildPage(Math.floor(currentLineStart / pageSize), false);
                renderTitle(poem.title);
                fitTitle();
            } else {
                fitTitle();
            }
        }, 140);
    });

    renderPoem();
})();
