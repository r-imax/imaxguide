/**
 * Light/dark theme.
 *
 * By default the site follows the system setting (handled in CSS by
 * prefers-color-scheme). The toggle button flips to the other theme and
 * remembers it. Flipping back to whatever the system prefers forgets the
 * choice, so the site goes back to following the system.
 *
 * Load this in <head> without defer/async so a saved choice applies before
 * the first paint.
 */
(function () {
    var STORAGE_KEY = 'theme';
    var root = document.documentElement;
    var systemDark = window.matchMedia('(prefers-color-scheme: dark)');

    function saved() {
        try {
            var value = localStorage.getItem(STORAGE_KEY);
            return value === 'light' || value === 'dark' ? value : null;
        } catch (e) {
            return null; // storage blocked (private mode, etc.)
        }
    }

    function save(value) {
        try {
            if (value) localStorage.setItem(STORAGE_KEY, value);
            else localStorage.removeItem(STORAGE_KEY);
        } catch (e) { /* ignore */ }
    }

    function current() {
        return saved() || (systemDark.matches ? 'dark' : 'light');
    }

    function apply() {
        var choice = saved();
        if (choice) root.setAttribute('data-theme', choice);
        else root.removeAttribute('data-theme');
        updateButton();
    }

    var SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
    var MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

    var button = null;

    function updateButton() {
        if (!button) return;
        var dark = current() === 'dark';
        var label = dark ? 'Switch to light mode' : 'Switch to dark mode';
        // Show the icon of the theme you'll switch to.
        button.innerHTML = dark ? SUN : MOON;
        button.setAttribute('aria-label', label);
        button.setAttribute('title', label);
        button.setAttribute('aria-pressed', String(dark));
    }

    function toggle() {
        var next = current() === 'dark' ? 'light' : 'dark';
        var systemTheme = systemDark.matches ? 'dark' : 'light';
        save(next === systemTheme ? null : next);
        apply();
    }

    function addButton() {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'theme-toggle';
        button.addEventListener('click', toggle);
        document.body.appendChild(button);
        updateButton();
    }

    apply();

    // Keep the icon right if the system theme changes while the page is open.
    if (systemDark.addEventListener) systemDark.addEventListener('change', updateButton);
    else if (systemDark.addListener) systemDark.addListener(updateButton);

    // Keep other open tabs in sync.
    window.addEventListener('storage', function (e) {
        if (e.key === STORAGE_KEY) apply();
    });

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButton);
    else addButton();
})();
