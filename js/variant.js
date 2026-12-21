(function () {
    var storageKey = 'sc_variant';
    var root = document.getElementById('variant-switch');
    if (!root) return;

    function readVariant() {
        try {
            var value = localStorage.getItem(storageKey); return value === 't' ? 't' : 's';
        } catch (error) {
            return 's';
        }
    }

    function saveVariant(value) {
        try {
            localStorage.setItem(storageKey, value);
        } catch (error) {
            // Ignore private-mode storage failures.
        }
    }

    var current = readVariant();
    var buttons = Array.prototype.slice.call(root.querySelectorAll('[data-variant]'));
    buttons.forEach(function (button) {
        button.classList.toggle('active', button.getAttribute('data-variant') === current);
        button.addEventListener('click', function () {
            var next = button.getAttribute('data-variant');
            if (!next || next === current) return;
            saveVariant(next);
            window.location.reload();
        });
    });

    if (current !== 's' && current !== 't') return;

    var script = document.createElement('script');
    script.src = current === 's' ? '/lib/opencc/t2cn.js' : '/lib/opencc/cn2t.js';
    script.onload = function () {
        try {
            if (!window.OpenCC || typeof window.OpenCC.Converter !== 'function') {
                console.warn('OpenCC API unavailable');
                return;
            }

            var converter = current === 's'
                ? window.OpenCC.Converter({ from: 't', to: 'cn' })
                : window.OpenCC.Converter({ from: 'cn', to: 't' });
            var handler = window.OpenCC.HTMLConverter(
                converter,
                document.documentElement,
                'zh-CN',
                current === 's' ? 'zh-CN' : 'zh-TW'
            );
            handler.convert();
            document.title = converter(document.title);
            document.documentElement.lang = current === 's' ? 'zh-CN' : 'zh-TW';
        } catch (error) {
            console.warn('OpenCC conversion failed', error);
        }
    };
    script.onerror = function () {
        console.warn('OpenCC library failed to load');
    };
    document.body.appendChild(script);
})();
