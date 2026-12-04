/*
 * IMAX Theatre Database page.
 *
 * Reads data/theatres.csv (a copy of the community sheet's "Open Theaters"
 * tab, refreshed daily by scripts/sync_sheet.py) and shows it with the
 * sheet's own columns. Everything is filtered in the browser, and the
 * current view is kept in the address so it can be shared.
 */
(function () {
    'use strict';

    const DATA_URL = 'data/theatres.csv';
    const META_URL = 'data/meta.json';
    const PAGE_SIZE = 100;

    const REGIONS = {
        americas: 'Americas',
        europe: 'Europe',
        asia: 'Asia',
        africa: 'Africa',
        oceania: 'Oceania'
    };

    // Region for each country in the sheet (UN geoscheme). Countries missing
    // here still show up everywhere except under a region filter.
    const COUNTRY_REGION = {
        americas: ['Argentina', 'Aruba', 'Bahamas', 'Brazil', 'Canada', 'Chile', 'Colombia',
            'Costa Rica', 'Curaçao', 'Ecuador', 'El Salvador', 'Guatemala', 'Mexico', 'Panama',
            'Peru', 'Trinidad and Tobago', 'USA'],
        europe: ['Austria', 'Belgium', 'Bulgaria', 'Croatia', 'Czechia', 'Denmark', 'Estonia',
            'Finland', 'France', 'Germany', 'Greece', 'Hungary', 'Ireland', 'Italy', 'Kosovo',
            'Latvia', 'Lithuania', 'Luxembourg', 'Netherlands', 'Norway', 'Poland', 'Portugal',
            'Romania', 'Serbia', 'Slovakia', 'Spain', 'Sweden', 'Switzerland', 'Ukraine',
            'United Kingdom'],
        asia: ['Azerbaijan', 'Bahrain', 'Cambodia', 'China', 'Georgia', 'Hong Kong', 'India',
            'Indonesia', 'Iraq', 'Israel', 'Japan', 'Jordan', 'Kazakhstan', 'Kuwait', 'Kyrgyzstan',
            'Lebanon', 'Malaysia', 'Mongolia', 'Oman', 'Philippines', 'Qatar', 'Saudi Arabia',
            'Singapore', 'South Korea', 'Sri Lanka', 'Taiwan', 'Thailand', 'Turkey',
            'United Arab Emirates', 'Uzbekistan', 'Vietnam'],
        africa: ['Angola', 'Egypt', 'Kenya', 'Morocco', 'Nigeria', 'South Africa'],
        oceania: ['Australia', 'New Zealand']
    };

    // Other spellings used in old links, matched after normalising.
    const COUNTRY_ALIASES = {
        unitedstates: 'USA',
        unitedstatesofamerica: 'USA',
        us: 'USA',
        uk: 'United Kingdom',
        greatbritain: 'United Kingdom',
        czechrepublic: 'Czechia',
        uae: 'United Arab Emirates',
        korea: 'South Korea',
        turkiye: 'Turkey'
    };

    // Old ?projector= values from the previous site.
    const LEGACY_PROJECTORS = {
        imaxgtlaser: ['GT Laser'],
        imaxlaserxt: ['XT Laser'],
        imaxcola: ['Commercial Laser'],
        imaxdigital: ['Xenon']
    };

    const FACETS = [
        { id: 'type', column: 'Theater Type' },
        { id: 'projector', column: 'Digital Projector' },
        { id: 'film', column: 'Film Projector' }
    ];

    // Shortcuts that tick facet values. They match the sheet's own
    // "1.43:1 Laser" and "70mm Theaters" tabs.
    const PRESETS = [
        { id: 'laser143', label: '1.43:1 Laser', facet: 'type', test: value => value.includes('1.43:1') },
        { id: 'film70', label: '70mm film', facet: 'film', test: value => value !== 'N/A' }
    ];

    const HEIGHT = { m: 'Screen Height in m', ft: 'Screen Height in ft' };
    const WIDTH = { m: 'Screen Width in m', ft: 'Screen Width in ft' };

    // Columns in the sheet's order. Height and width show the metres or feet
    // column depending on the unit toggle.
    const COLUMNS = [
        { id: 'name', field: 'Name', className: 'col-name' },
        { id: 'country', field: 'Country' },
        { id: 'city', field: 'City' },
        { id: 'state', field: 'State/Province/Region' },
        { id: 'type', field: 'Theater Type' },
        { id: 'projector', field: 'Digital Projector' },
        { id: 'film', field: 'Film Projector' },
        { id: 'height', field: units => HEIGHT[units], label: units => `Screen Height (${units})`, numeric: true },
        { id: 'width', field: units => WIDTH[units], label: units => `Screen Width (${units})`, numeric: true },
        { id: 'screen', field: 'Screen Type' },
        { id: 'last70', field: 'Last known 70mm Film' },
        { id: 'website', field: 'Website', className: 'col-website' }
    ];

    const EMPTY_LABEL = 'Not listed';

    const normalize = value => String(value || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase();
    const slug = value => normalize(value).replace(/[^a-z0-9]/g, '');

    function escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, ch => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[ch]);
    }

    // RFC 4180 CSV parser (quoted fields, doubled quotes, newlines in quotes).
    function parseCsv(text) {
        const rows = [];
        let row = [];
        let field = '';
        let quoted = false;
        text = text.replace(/^﻿/, '');
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (quoted) {
                if (ch === '"') {
                    if (text[i + 1] === '"') { field += '"'; i++; } else { quoted = false; }
                } else {
                    field += ch;
                }
            } else if (ch === '"') {
                quoted = true;
            } else if (ch === ',') {
                row.push(field);
                field = '';
            } else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                row.push(field);
                rows.push(row);
                row = [];
                field = '';
            } else {
                field += ch;
            }
        }
        if (field !== '' || row.length) {
            row.push(field);
            rows.push(row);
        }
        const header = rows.shift() || [];
        return {
            header,
            rows: rows
                .filter(values => values.some(v => v.trim() !== ''))
                .map(values => Object.fromEntries(header.map((h, i) => [h, (values[i] || '').trim()])))
        };
    }

    function toCsv(header, rows) {
        const cell = value => (/[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
        return [header, ...rows.map(row => header.map(h => row[h] || ''))]
            .map(values => values.map(cell).join(','))
            .join('\n') + '\n';
    }

    class TheatreDatabase {
        constructor() {
            this.header = [];
            this.theatres = [];
            this.facetValues = {};
            this.regionOf = {};
            Object.entries(COUNTRY_REGION).forEach(([region, countries]) => {
                countries.forEach(country => { this.regionOf[country] = region; });
            });
            this.state = this.defaultState();
            this.el = id => document.getElementById(id);
        }

        defaultState() {
            return {
                q: '',
                region: '',
                country: '',
                state: '',
                city: '',
                facets: Object.fromEntries(FACETS.map(f => [f.id, new Set()])),
                units: 'm',
                sort: '',
                dir: 1,
                limit: PAGE_SIZE
            };
        }

        async initialize() {
            try {
                const [csvText, meta] = await Promise.all([
                    fetch(DATA_URL).then(response => {
                        if (!response.ok) throw new Error(`${DATA_URL}: HTTP ${response.status}`);
                        return response.text();
                    }),
                    fetch(META_URL).then(response => (response.ok ? response.json() : null)).catch(() => null)
                ]);
                this.load(parseCsv(csvText));
                this.showMeta(meta);
                this.buildFacets();
                this.readUrl();
                // The type and projector filters start folded away on phones.
                // Wider screens hide the fold control, so keep them open there.
                const phone = window.matchMedia('(max-width: 720px)');
                this.el('facetPanel').open = !phone.matches;
                phone.addEventListener('change', () => {
                    if (!phone.matches) this.el('facetPanel').open = true;
                });
                this.bindEvents();
                this.el('loadingDiv').hidden = true;
                this.el('results').hidden = false;
                this.render();
            } catch (error) {
                console.error(error);
                this.el('loadingDiv').hidden = true;
                const box = this.el('errorDiv');
                box.textContent = `Couldn't load the theatre data (${error.message}). Please try again later.`;
                box.hidden = false;
            }
        }

        load({ header, rows }) {
            this.header = header;
            this.theatres = rows.map(row => {
                const theatre = { ...row };
                Object.defineProperty(theatre, '_search', {
                    value: normalize([row.Name, row.City, row['State/Province/Region'], row.Country,
                        row['Theater Type'], row['Digital Projector'], row['Film Projector'],
                        row['Last known 70mm Film']].join(' ')),
                    enumerable: false
                });
                return theatre;
            });
        }

        showMeta(meta) {
            const node = this.el('dataUpdated');
            if (!node || !meta || !meta.synced) return;
            const date = new Date(meta.synced);
            if (Number.isNaN(date.getTime())) return;
            node.querySelector('time').dateTime = meta.synced;
            node.querySelector('time').textContent = date.toLocaleDateString(undefined, {
                year: 'numeric', month: 'long', day: 'numeric'
            });
            if (meta.source) node.querySelector('a').href = meta.source;
            node.hidden = false;
        }

        // ---- Filtering --------------------------------------------------

        // True if the theatre passes every active filter, ignoring the ones
        // named in `skip` (used to count what each option would give).
        matches(theatre, skip = '') {
            const s = this.state;
            if (s.region && !skip.includes('region') && this.regionOf[theatre.Country] !== s.region) return false;
            if (s.country && !skip.includes('country') && theatre.Country !== s.country) return false;
            if (s.state && !skip.includes('state') && theatre['State/Province/Region'] !== s.state) return false;
            if (s.city && !skip.includes('city') && theatre.City !== s.city) return false;
            for (const facet of FACETS) {
                const selected = s.facets[facet.id];
                if (selected.size && !skip.includes(facet.id) && !selected.has(theatre[facet.column])) return false;
            }
            if (this.searchTerms.length && !skip.includes('q')) {
                for (const term of this.searchTerms) {
                    if (!theatre._search.includes(term)) return false;
                }
            }
            return true;
        }

        get searchTerms() {
            return normalize(this.state.q).split(/\s+/).filter(Boolean);
        }

        countBy(field, skip) {
            const counts = new Map();
            for (const theatre of this.theatres) {
                if (!this.matches(theatre, skip)) continue;
                const value = typeof field === 'function' ? field(theatre) : theatre[field];
                counts.set(value, (counts.get(value) || 0) + 1);
            }
            return counts;
        }

        filtered() {
            const rows = this.theatres.filter(theatre => this.matches(theatre));
            const column = COLUMNS.find(c => c.id === this.state.sort);
            if (!column) return rows;
            const field = this.fieldOf(column);
            const dir = this.state.dir;
            const blank = value => value === '' || value === 'N/A';
            return rows
                .map((theatre, index) => ({ theatre, index }))
                .sort((a, b) => {
                    const va = a.theatre[field];
                    const vb = b.theatre[field];
                    // Unknown values always go last, whichever way we sort.
                    if (blank(va) !== blank(vb)) return blank(va) ? 1 : -1;
                    let result;
                    if (column.numeric) {
                        result = (parseFloat(va) || 0) - (parseFloat(vb) || 0);
                    } else {
                        result = va.localeCompare(vb, undefined, { sensitivity: 'base', numeric: true });
                    }
                    return result * dir || a.index - b.index;
                })
                .map(item => item.theatre);
        }

        fieldOf(column) {
            return typeof column.field === 'function' ? column.field(this.state.units) : column.field;
        }

        labelOf(column) {
            if (column.label) return column.label(this.state.units);
            return column.field;
        }

        isFiltered() {
            const s = this.state;
            return Boolean(s.q || s.region || s.country || s.state || s.city ||
                FACETS.some(f => s.facets[f.id].size));
        }

        // ---- Controls ---------------------------------------------------

        buildFacets() {
            // Values in order of how common they are across the whole sheet.
            FACETS.forEach(facet => {
                const counts = new Map();
                this.theatres.forEach(t => counts.set(t[facet.column], (counts.get(t[facet.column]) || 0) + 1));
                this.facetValues[facet.id] = [...counts.entries()]
                    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
                    .map(([value]) => value);
            });

            const presets = this.el('presets');
            presets.innerHTML = PRESETS.map(p =>
                `<button type="button" class="chip chip-preset" data-preset="${p.id}" aria-pressed="false">` +
                `${escapeHtml(p.label)} <span class="chip-count"></span></button>`).join('');

            FACETS.forEach(facet => {
                const group = this.el(`facet-${facet.id}`);
                group.innerHTML = this.facetValues[facet.id].map(value =>
                    `<button type="button" class="chip" data-facet="${facet.id}" data-value="${escapeHtml(value)}" aria-pressed="false">` +
                    `${escapeHtml(value || EMPTY_LABEL)} <span class="chip-count"></span></button>`).join('');
            });
        }

        presetValues(preset) {
            return this.facetValues[preset.facet].filter(preset.test);
        }

        presetActive(preset) {
            const selected = this.state.facets[preset.facet];
            const values = this.presetValues(preset);
            return selected.size === values.length && values.every(v => selected.has(v));
        }

        bindEvents() {
            const s = this.state;

            this.el('searchInput').addEventListener('input', event => {
                s.q = event.target.value;
                this.changed();
            });

            this.el('regionSelect').addEventListener('change', event => {
                s.region = event.target.value;
                if (s.country && s.region && this.regionOf[s.country] !== s.region) {
                    s.country = s.state = s.city = '';
                }
                this.changed();
            });
            this.el('countrySelect').addEventListener('change', event => {
                s.country = event.target.value;
                s.state = s.city = '';
                if (s.country && s.region && this.regionOf[s.country] !== s.region) s.region = '';
                this.changed();
            });
            this.el('stateSelect').addEventListener('change', event => {
                s.state = event.target.value;
                s.city = '';
                this.changed();
            });
            this.el('citySelect').addEventListener('change', event => {
                s.city = event.target.value;
                this.changed();
            });

            this.el('filters').addEventListener('click', event => {
                const chip = event.target.closest('button.chip');
                if (!chip) return;
                if (chip.dataset.preset) {
                    const preset = PRESETS.find(p => p.id === chip.dataset.preset);
                    const active = this.presetActive(preset);
                    s.facets[preset.facet] = new Set(active ? [] : this.presetValues(preset));
                } else {
                    const selected = s.facets[chip.dataset.facet];
                    const value = chip.dataset.value;
                    if (selected.has(value)) selected.delete(value); else selected.add(value);
                }
                this.changed();
            });

            this.el('unitToggle').addEventListener('click', event => {
                const button = event.target.closest('button[data-unit]');
                if (!button || button.dataset.unit === s.units) return;
                s.units = button.dataset.unit;
                this.render();
                this.writeUrl();
            });

            this.el('sortSelect').addEventListener('change', event => {
                const [sort, dir] = event.target.value.split(':');
                s.sort = sort;
                s.dir = dir === 'desc' ? -1 : 1;
                this.changed(false);
            });

            this.el('theatreTable').querySelector('thead').addEventListener('click', event => {
                const button = event.target.closest('button[data-sort]');
                if (!button) return;
                const id = button.dataset.sort;
                // Sizes sort biggest first on the first click, text A-Z.
                // A third click goes back to the default order.
                const firstDir = COLUMNS.find(c => c.id === id).numeric ? -1 : 1;
                if (s.sort !== id) {
                    s.sort = id;
                    s.dir = firstDir;
                } else if (s.dir === firstDir) {
                    s.dir = -s.dir;
                } else {
                    s.sort = '';
                    s.dir = 1;
                }
                this.changed(false);
            });

            // Reset and back/forward refill the same state object, so the
            // handlers above can keep using `s`.
            this.el('resetBtn').addEventListener('click', () => {
                Object.assign(s, this.defaultState(), { units: s.units });
                this.changed();
            });

            this.el('exportBtn').addEventListener('click', () => this.exportCsv());

            this.el('showMoreBtn').addEventListener('click', () => {
                this.state.limit += PAGE_SIZE;
                this.render();
            });
            this.el('showAllBtn').addEventListener('click', () => {
                this.state.limit = Infinity;
                this.render();
            });

            window.addEventListener('popstate', () => {
                Object.assign(s, this.defaultState());
                this.readUrl();
                this.render();
            });
        }

        changed(resetLimit = true) {
            if (resetLimit) this.state.limit = PAGE_SIZE;
            this.render();
            this.writeUrl();
        }

        fillSelect(id, counts, selected, allLabel, labelFor = value => value) {
            const select = this.el(id);
            const values = [...counts.keys()].filter(Boolean);
            if (selected && !counts.has(selected)) values.push(selected);
            values.sort((a, b) => labelFor(a).localeCompare(labelFor(b)));
            select.innerHTML = `<option value="">${escapeHtml(allLabel)}</option>` + values.map(value =>
                `<option value="${escapeHtml(value)}">${escapeHtml(labelFor(value))} (${counts.get(value) || 0})</option>`
            ).join('');
            select.value = selected;
            select.disabled = values.length === 0;
        }

        renderControls() {
            const s = this.state;
            const search = this.el('searchInput');
            if (search.value !== s.q) search.value = s.q;

            this.fillSelect('regionSelect',
                this.countBy(t => this.regionOf[t.Country] || '', 'region country state city'),
                s.region, 'All regions', value => REGIONS[value] || value);
            this.fillSelect('countrySelect', this.countBy('Country', 'country state city'),
                s.country, 'All countries');
            this.fillSelect('stateSelect', this.countBy('State/Province/Region', 'state city'),
                s.state, 'All states / provinces');
            this.fillSelect('citySelect', this.countBy('City', 'city'), s.city, 'All cities');

            FACETS.forEach(facet => {
                const counts = this.countBy(facet.column, facet.id);
                this.el(`facet-${facet.id}`).querySelectorAll('button.chip').forEach(chip => {
                    const value = chip.dataset.value;
                    const pressed = s.facets[facet.id].has(value);
                    const count = counts.get(value) || 0;
                    chip.setAttribute('aria-pressed', String(pressed));
                    chip.querySelector('.chip-count').textContent = count.toLocaleString();
                    chip.disabled = count === 0 && !pressed;
                });
            });

            PRESETS.forEach(preset => {
                const chip = this.el('presets').querySelector(`[data-preset="${preset.id}"]`);
                const column = FACETS.find(f => f.id === preset.facet).column;
                const counts = this.countBy(column, preset.facet);
                const count = this.presetValues(preset).reduce((sum, v) => sum + (counts.get(v) || 0), 0);
                chip.setAttribute('aria-pressed', String(this.presetActive(preset)));
                chip.querySelector('.chip-count').textContent = count.toLocaleString();
            });

            this.el('unitToggle').querySelectorAll('button[data-unit]').forEach(button => {
                const active = button.dataset.unit === s.units;
                button.classList.toggle('active', active);
                button.setAttribute('aria-pressed', String(active));
            });

            const ticked = FACETS.reduce((sum, f) => sum + s.facets[f.id].size, 0);
            this.el('facetPanelCount').textContent = ticked ? `${ticked} selected` : '';

            this.el('resetBtn').disabled = !this.isFiltered() && !s.sort;
        }

        // ---- Results ----------------------------------------------------

        render() {
            this.renderControls();
            const rows = this.filtered();
            this.currentRows = rows;
            this.renderHead();
            this.renderSortSelect();

            const shown = rows.slice(0, this.state.limit);
            this.el('theatreTableBody').innerHTML = shown.map(t => this.renderRow(t)).join('');

            const total = this.theatres.length;
            const summary = this.el('resultSummary');
            if (!rows.length) {
                summary.textContent = `No theatres match these filters (${total.toLocaleString()} in total).`;
            } else if (rows.length === total) {
                summary.textContent = `${total.toLocaleString()} theatres` +
                    (shown.length < rows.length ? `, showing the first ${shown.length.toLocaleString()}` : '');
            } else {
                summary.textContent = `${rows.length.toLocaleString()} of ${total.toLocaleString()} theatres match` +
                    (shown.length < rows.length ? `, showing the first ${shown.length.toLocaleString()}` : '');
            }

            const remaining = rows.length - shown.length;
            this.el('moreRow').hidden = remaining <= 0;
            this.el('showMoreBtn').textContent = `Show ${Math.min(PAGE_SIZE, remaining).toLocaleString()} more`;
            this.el('showAllBtn').textContent = `Show all ${rows.length.toLocaleString()}`;
            this.el('noResults').hidden = rows.length > 0;
            this.el('tableContainer').hidden = rows.length === 0;
            this.el('exportBtn').disabled = rows.length === 0;
        }

        renderHead() {
            const s = this.state;
            this.el('theatreTable').querySelector('thead').innerHTML = '<tr>' + COLUMNS.map(column => {
                const sorted = s.sort === column.id;
                const aria = sorted ? (s.dir === 1 ? 'ascending' : 'descending') : 'none';
                return `<th scope="col" class="${column.className || ''}" aria-sort="${aria}">` +
                    `<button type="button" class="sort-button" data-sort="${column.id}">` +
                    `${escapeHtml(this.labelOf(column))}<span class="sort-indicator" aria-hidden="true"></span>` +
                    '</button></th>';
            }).join('') + '</tr>';
        }

        renderSortSelect() {
            const s = this.state;
            const select = this.el('sortSelect');
            const options = [['', 'Country, city, name']];
            COLUMNS.forEach(column => {
                const label = this.labelOf(column);
                if (column.numeric) {
                    options.push([`${column.id}:desc`, `${label}, largest first`]);
                    options.push([`${column.id}:asc`, `${label}, smallest first`]);
                } else if (column.id !== 'website') {
                    options.push([`${column.id}:asc`, `${label}, A–Z`]);
                    options.push([`${column.id}:desc`, `${label}, Z–A`]);
                }
            });
            select.innerHTML = options.map(([value, label]) =>
                `<option value="${value}">${escapeHtml(label)}</option>`).join('');
            select.value = s.sort ? `${s.sort}:${s.dir === 1 ? 'asc' : 'desc'}` : '';
        }

        renderRow(theatre) {
            return '<tr>' + COLUMNS.map(column => {
                const label = escapeHtml(this.labelOf(column));
                const value = theatre[this.fieldOf(column)] || '';
                const classes = [column.className, column.numeric ? 'num' : '', value ? '' : 'is-empty']
                    .filter(Boolean).join(' ');
                let html;
                if (!value) {
                    html = '<span class="unknown" aria-label="Unknown">—</span>';
                } else if (column.id === 'website' && /^https?:\/\//i.test(value)) {
                    let host = value;
                    try { host = new URL(value).hostname.replace(/^www\./, ''); } catch (e) { /* keep text */ }
                    html = `<a href="${escapeHtml(value)}" target="_blank" rel="noopener">${escapeHtml(host)}</a>`;
                } else {
                    html = escapeHtml(value);
                }
                const tag = column.id === 'name' ? 'th scope="row"' : 'td';
                return `<${tag} class="${classes}" data-label="${label}">${html}</${tag.split(' ')[0]}>`;
            }).join('') + '</tr>';
        }

        exportCsv() {
            const csv = toCsv(this.header, this.currentRows || []);
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = `imax-theatres-${new Date().toISOString().slice(0, 10)}.csv`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        }

        // ---- Address ----------------------------------------------------

        writeUrl() {
            const s = this.state;
            const params = new URLSearchParams();
            if (s.q) params.set('q', s.q);
            if (s.region) params.set('region', s.region);
            if (s.country) params.set('country', s.country);
            if (s.state) params.set('state', s.state);
            if (s.city) params.set('city', s.city);
            FACETS.forEach(facet => {
                const preset = PRESETS.find(p => p.facet === facet.id && this.presetActive(p));
                if (preset) {
                    params.append('preset', preset.id);
                } else {
                    s.facets[facet.id].forEach(value => params.append(facet.id, value));
                }
            });
            if (s.units !== 'm') params.set('units', s.units);
            if (s.sort) {
                params.set('sort', s.sort);
                params.set('dir', s.dir === 1 ? 'asc' : 'desc');
            }
            const query = params.toString();
            window.history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : ''));
        }

        // Accepts the current format and the old site's links
        // (?region=asia&country=japan, #japan, ?film=yes, ?aspect=1.43:1, ...).
        readUrl() {
            const s = this.state;
            const params = new URLSearchParams(window.location.search);
            const pick = (values, wanted) => {
                if (!wanted) return '';
                const key = slug(wanted);
                return values.find(v => slug(v) === key) || '';
            };
            const unique = field => [...new Set(this.theatres.map(t => t[field]).filter(Boolean))];

            s.q = params.get('q') || '';

            const region = slug(params.get('region'));
            if (REGIONS[region]) s.region = region;

            const hash = decodeURIComponent(window.location.hash.slice(1));
            const countryParam = params.get('country') || hash;
            const countryKey = slug(countryParam);
            s.country = pick(unique('Country'), countryParam) || COUNTRY_ALIASES[countryKey] || '';

            const inScope = t => (!s.country || t.Country === s.country) &&
                (!s.region || this.regionOf[t.Country] === s.region);
            const stateParam = params.get('state') || params.get('province');
            s.state = pick([...new Set(this.theatres.filter(inScope)
                .map(t => t['State/Province/Region']).filter(Boolean))], stateParam);
            const cityParam = params.get('city');
            s.city = pick([...new Set(this.theatres
                .filter(t => inScope(t) && (!s.state || t['State/Province/Region'] === s.state))
                .map(t => t.City).filter(Boolean))], cityParam);

            FACETS.forEach(facet => {
                params.getAll(facet.id).forEach(wanted => {
                    const value = this.facetValues[facet.id].find(v => slug(v) === slug(wanted));
                    if (value !== undefined) s.facets[facet.id].add(value);
                });
            });

            const presets = params.getAll('preset');
            // Old links: ?film=yes / ?film=no, ?aspect=..., ?projector=IMAX GT Laser
            const film = slug(params.get('film'));
            if (film === 'yes') presets.push('film70');
            if (film === 'no') s.facets.film.add('N/A');
            const aspect = params.get('aspect') || '';
            if (aspect.includes('1.43')) presets.push('laser143');
            else if (aspect.includes('1.90')) this.facetValues.type.filter(v => v.includes('1.90')).forEach(v => s.facets.type.add(v));
            else if (/dome/i.test(aspect)) this.facetValues.type.filter(v => /dome/i.test(v)).forEach(v => s.facets.type.add(v));
            params.getAll('projector').forEach(wanted => {
                (LEGACY_PROJECTORS[slug(wanted)] || []).forEach(v => {
                    if (this.facetValues.projector.includes(v)) s.facets.projector.add(v);
                });
            });
            presets.forEach(id => {
                const preset = PRESETS.find(p => p.id === id);
                if (preset) this.presetValues(preset).forEach(v => s.facets[preset.facet].add(v));
            });

            if (params.get('units') === 'ft') s.units = 'ft';
            const sort = COLUMNS.find(c => c.id === params.get('sort'));
            if (sort) {
                s.sort = sort.id;
                s.dir = params.get('dir') === 'desc' ? -1 : 1;
            }

            this.writeUrl();
        }
    }

    window.TheatreDatabase = TheatreDatabase;
    window.TheatreDatabase.parseCsv = parseCsv;
})();
