import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import { Script } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { groupArchiveMatches } from '../../site/src/data/archive-browse.mjs';
import { normalizeArchivePlace } from '../../shared/archive-place-filters.mjs';

const root = new URL('../../', import.meta.url);
const require = createRequire(new URL('site/package.json', root));
const build = await require('esbuild').build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['site/src/i18n/interface-text.ts'], bundle: true, write: false,
  platform: 'node', format: 'cjs', logLevel: 'silent',
});
const translations = { exports: {} };
new Function('require', 'module', 'exports', build.outputFiles[0].text)(require, translations, translations.exports);
const translate = translations.exports.interfaceText;
const withoutImports = (source) => source.replace(/^[ \t]*import[\s\S]*?;[ \t]*(?:\r?\n)?/gm, '').replace(/^export /gm, '');
const page = await readFile(new URL('site/src/pages/archive/index.astro', root), 'utf8');
const pageScript = page.match(/<script>\s*([\s\S]*?)<\/script>/)?.[1];
assert.ok(pageScript, '读取目录页实际执行的客户端脚本');
const sources = await Promise.all(['archive-search.ts', 'archive-card.ts', 'archive-filter-controls.ts', 'archive-likes.ts'].map((name) => readFile(new URL('site/src/scripts/' + name, root), 'utf8')));
// 执行目录页、八字段计分、文字筛选控件和当前页卡片的真实源码；仅用合成公开数据与可控网络。
const script = new Script(stripTypeScriptTypes([...sources, pageScript].map(withoutImports).join('\n')), { filename: 'archive-client.ts' });
const loadingKey = '正在加载全文搜索，关键词已保留。可以清除关键词后继续浏览。';
const errorKey = '全文搜索暂时无法加载，关键词已保留。请重试，或清除关键词后继续浏览。';
const locales = ['zh-CN', 'en', 'th', 'ja', 'ko', 'zh-Hant'];
const flush = async () => { for (let index = 0; index < 12; index++) await Promise.resolve(); };

function fixture({ locale = 'zh-CN', query = '', restore = false, storedState, historyState = {}, storageDisabled = false, narrow = false, initialScrollY = 742 } = {}) {
  const prefix = locale === 'zh-CN' ? '' : '/' + (locale === 'zh-Hant' ? 'zh-hant' : locale);
  const location = new URL('https://example.invalid' + prefix + '/archive/' + query);
  const storage = new Map(), scrolls = [], requests = [];
  const windowListeners = new Map();
  const document = { activeElement: null };
  class Element {
    constructor(tagName = 'div') { this.tagName = tagName; }
    dataset = {};
    attributes = new Map();
    children = [];
    listeners = new Map();
    hidden = false;
    disabled = false;
    open = false;
    value = '';
    _text = '';
    className = '';
    parentElement = null;
    get textContent() { return this._text + this.children.map((child) => child.textContent).join(''); }
    set textContent(value) { this.replaceChildren(); this._text = String(value ?? ''); }
    get options() { return this.children.filter((child) => child.tagName === 'option'); }
    get selectedOptions() { return this.options.filter((child) => child.value === this.value); }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    hasAttribute(name) { return this.attributes.has(name); }
    getAttributeNames() { return [...this.attributes.keys()]; }
    removeAttribute(name) { this.attributes.delete(name); }
    append(...children) {
      for (const child of children) {
        if (child.parentElement) child.parentElement.children = child.parentElement.children.filter((item) => item !== child);
        child.parentElement = this;
        this.children.push(child);
      }
    }
    replaceChildren(...children) {
      for (const child of this.children) child.parentElement = null;
      this.children = []; this._text = ''; this.append(...children);
    }
    matches(selector) {
      if (selector.includes(',')) return selector.split(',').some((part) => this.matches(part.trim()));
      if (selector.startsWith('#')) return this.id === selector.slice(1);
      if (selector.startsWith('.')) return this.className.split(' ').includes(selector.slice(1));
      const match = selector.match(/^(\w+)?\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (match) {
        if (match[1] && this.tagName !== match[1]) return false;
        const key = match[2].replace(/^data-/, '').replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        const value = match[2].startsWith('data-') ? this.dataset[key] : this[match[2]];
        return value !== undefined && (match[3] === undefined || String(value) === match[3]);
      }
      return this.tagName === selector;
    }
    querySelectorAll(selector) {
      return this.children.flatMap((child) => [
        ...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector),
      ]);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null; }
    addEventListener(type, listener) {
      const listeners = this.listeners.get(type) ?? [];
      listeners.push(listener); this.listeners.set(type, listeners);
    }
    dispatch(type, properties = {}) {
      const event = { target: this, button: 0, preventDefault() {}, ...properties };
      for (const listener of this.listeners.get(type) ?? []) listener(event);
    }
    focus() { document.activeElement = this; this.dispatch('focus'); }
    scrollIntoView() {}
  }
  const body = new Element('body');
  const make = (id, tag = 'div', parent = body) => {
    const element = new Element(tag); element.id = id; parent.append(element); return element;
  };
  const index = make('archive-index'); index.className = 'archive-index'; index.dataset.archivePageSize = '12';
  const browsePaths = make('archive-more-filters', 'details'); browsePaths.dataset.archivePaths = ''; browsePaths.open = !narrow;
  const controls = make('archive-controls'); controls.className = 'archive-controls';
  const search = make('archive-search', 'input', controls);
  const select = (id, values) => {
    const counted = id === 'archive-decade' || id === 'archive-place';
    const parent = counted ? make('', 'div', controls) : controls;
    if (counted) parent.dataset.archiveChoices = id;
    const element = make(id, 'select', parent);
    for (const value of values) {
      const option = make('', 'option', element);
      option.value = value;
      option.textContent = value;
      if (counted) {
        const button = make('', 'button', parent);
        button.dataset.filterValue = value;
        if (value) make('', 'small', button).dataset.choiceCount = value;
      }
    }
    element.value = values[0]; return element;
  };
  const category = select('archive-category', ['', 'photos', 'papers', 'letters']);
  const sort = select('archive-sort', ['relevance', 'recent', 'likes', 'date-asc', 'date-desc', 'type']); sort.value = 'recent';
  const decade = select('archive-decade', ['', '1980', '1990', 'unknown']);
  const place = select('archive-place', ['', 'Beijing', 'Tokyo']);
  const tag = select('archive-tag', ['', 'family', 'travel']);
  const ids = [
    'archive-clear', 'archive-actions', 'archive-more-filters', 'archive-more-summary', 'archive-filter-chips',
    'archive-empty-state', 'archive-empty-title', 'archive-empty-description', 'archive-empty-clear', 'archive-empty-query', 'archive-empty-letters',
    'archive-search-assist', 'archive-search-suggestions', 'archive-results-summary', 'archive-search-retry', 'archive-likes-error',
    'archive-pagination', 'archive-page-summary', 'archive-page-previous', 'archive-page-next', 'archive-page-numbers',
  ];
  const elements = Object.fromEntries(ids.map((id) => [id, id === 'archive-more-filters' ? browsePaths : make(id)]));
  const list = make('archive-list', 'ul');
  const jump = make('archive-filter-results', 'button', browsePaths);
  make('', 'span', jump);
  const album = make('', 'li', list); album.dataset.archiveAlbumCard = 'family-album'; album.dataset.albumRecordCount = '3';
  const albumSummary = make('', 'p', album); albumSummary.dataset.albumMatches = '';
  const matchedItems = make('', 'ul', album); matchedItems.dataset.albumMatchedItems = '';
  const more = make('', 'details', album);
  more.dataset.moreMatches = '';
  make('', 'span', more).dataset.moreLabel = '展开其余 {n} 件';
  make('', 'ul', more).dataset.moreItems = '';
  const albumLink = make('', 'a', album); albumLink.dataset.albumEntry = ''; albumLink.href = prefix + '/albums/family-album/';
  const entries = [], fields = [], cardData = {};
  for (let number = 0; number < 179; number++) {
    const id = 'TEST-' + String(number).padStart(3, '0');
    const entry = make('', 'li', list);
    entry.dataset = {
      archiveItem: '', archiveId: id, archiveCategory: number % 2 ? 'papers' : 'photos',
      archiveDecade: number % 2 ? '1990' : '1980', archivePlaces: number % 2 ? '|Tokyo|' : '|Beijing|',
      archiveTags: number % 2 ? '|travel|' : '|family|', archiveYear: number % 2 ? '1999' : '1981',
      archiveTypeLabel: number % 2 ? 'Paper' : 'Photo', archiveTitle: 'Record ' + number,
      archiveOriginalIndex: String(number), ...(number < 3 ? { archiveAlbumKey: 'family-album' } : {}),
    };
    const link = make('', 'a', entry); link.dataset.archiveEntry = ''; link.href = prefix + '/archive/' + id + '/';
    link.textContent = entry.dataset.archiveTitle;
    entries.push(entry);
    fields.push({ id, fields: { title: 'record ' + number, identifiers: id.toLowerCase(), tags: 'family travel',
      place: number % 2 ? 'tokyo' : 'beijing', typeLabel: 'photo paper', dateDisplay: '1980 1990',
      description: 'public description', transcription: number === 178 ? 'needleonlylast' : '',
    } });
    cardData[id] = { description: 'Public description ' + number, date: entry.dataset.archiveYear, place: number % 2 ? 'Tokyo' : 'Beijing', tags: ['family'] };
  }
  const data = make('archive-card-data', 'script'); data.textContent = JSON.stringify(cardData);
  const searchData = make('archive-search-index', 'script'); searchData.textContent = JSON.stringify({ url: '/archive-search/' + 'a'.repeat(24) + '.json' });
  const views = ['grouped', 'albums', 'items'].map((mode) => {
    const link = make('', 'a'); link.dataset.archiveView = mode; return link;
  });
  Object.assign(document, {
    querySelectorAll: (selector) => body.querySelectorAll(selector),
    querySelector: (selector) => body.querySelector(selector),
    createElement: (tagName) => new Element(tagName),
    createTextNode: (text) => { const node = new Element('#text'); node.textContent = text; return node; },
    addEventListener: (...args) => body.addEventListener(...args),
    dispatchEvent: event => body.dispatch(event.type, { detail: event.detail }),
  });
  if (restore) storage.set('ljm-archive-browse-state', JSON.stringify({ href: location.pathname + location.search, scrollY: 742, restorePending: true }));
  if (storedState !== undefined) storage.set('ljm-archive-browse-state', typeof storedState === 'string' ? storedState : JSON.stringify(storedState));
  const history = {
    state: structuredClone(historyState),
    replaceState(state, _title, href) {
      this.state = state;
      location.href = new URL(href, location).href;
    },
  };
  const dispatchWindow = (type, properties = {}) => {
    for (const listener of windowListeners.get(type) ?? []) listener({ type, ...properties });
  };
  const context = {
    document, URL, URLSearchParams, AbortSignal, CustomEvent, groupArchiveMatches, normalizeArchivePlace, HTMLElement: Element,
    ct: (key, values) => translate(key, locale, values), clientLocale: () => locale,
    clientPath: (path) => prefix + path,
    window: {
      location, scrollY: initialScrollY,
      matchMedia: () => ({ matches: narrow, addEventListener() {} }),
      sessionStorage: {
        getItem(key) { if (storageDisabled) throw new Error('sessionStorage disabled'); return storage.get(key) ?? null; },
        setItem(key, value) { if (storageDisabled) throw new Error('sessionStorage disabled'); storage.set(key, value); },
      },
      history,
      addEventListener(type, listener) {
        const listeners = windowListeners.get(type) ?? [];
        listeners.push(listener); windowListeners.set(type, listeners);
      },
      removeEventListener(type, listener) {
        windowListeners.set(type, (windowListeners.get(type) ?? []).filter(candidate => candidate !== listener));
      },
      requestAnimationFrame: (fn) => fn(), scrollTo: (options) => scrolls.push(options.top),
    },
    fetch: (url, options) => new Promise((resolve, reject) => requests.push({ url, options, resolve, reject })),
  };
  script.runInNewContext(context, { timeout: 1000 });
  return {
    document, body, search, category, sort, decade, place, tag, list, album, entries, fields, views, elements, requests, storage, scrolls, location, searchData, browsePaths, history, dispatchWindow,
    input: (text) => { search.value = text; search.dispatch('input'); },
    succeed: async (request = requests.at(-1), responseFields = fields) => { request.resolve({ ok: true, json: async () => responseFields }); await flush(); },
    visibleItems: () => entries.filter((entry) => !entry.hidden),
    visibleGroups: () => list.children.filter((entry) => !entry.hidden),
  };
}

test('目录在选择点赞排序后才读取各批计数，全部就绪后只排列一次', async () => {
  const f = fixture({ query: '?view=items' });
  f.dispatchWindow('load');
  assert.equal(f.requests.length, 0);
  f.sort.value = 'likes';
  f.sort.dispatch('change');
  let rearrangements = 0;
  const append = f.list.append.bind(f.list);
  f.list.append = (...entries) => { rearrangements++; append(...entries); };
  for (let index = 0; index < 9; index++) {
    assert.equal(f.list.hidden, true);
    assert.equal(f.requests.length, index + 1);
    const request = f.requests[index];
    const ids = new URL(request.url, f.location).searchParams.get('items').split(',');
    assert.ok(ids.length <= 20);
    const items = Object.fromEntries(ids.map(id => [id, { liked: false, count: Number(id.slice(-3)) }]));
    await f.succeed(request, { items });
  }
  assert.equal(f.list.hidden, false);
  assert.equal(rearrangements, 1);
  assert.equal(f.visibleGroups()[0].dataset.archiveId, 'TEST-178');
  f.elements['archive-page-next'].dispatch('click');
  assert.equal(f.requests.length, 9);
  assert.equal(f.visibleGroups()[0].dataset.archiveId, 'TEST-166');
});

test('点赞排序服务失败时保留筛选，可再试或在慢网下切换到其他排序', async () => {
  const f = fixture({ query: '?sort=likes&category=photos&view=items' });
  f.requests[0].reject(new Error('offline'));
  await flush();
  assert.equal(f.sort.value, 'recent');
  assert.equal(f.elements['archive-likes-error'].hidden, false);
  assert.equal(f.location.searchParams.get('category'), 'photos');
  assert.equal(f.list.hidden, false);
  f.sort.value = 'likes';
  f.sort.dispatch('change');
  assert.equal(f.requests.length, 2);
  f.sort.value = 'date-asc';
  f.sort.dispatch('change');
  f.requests[1].reject(new Error('offline'));
  await flush();
  assert.equal(f.sort.value, 'date-asc');
  assert.equal(f.list.hidden, false);
  assert.equal(f.elements['archive-likes-error'].hidden, true);
});

test('长目录只展示首尾与当前附近页码，翻页和搜索确认后焦点转到结果', () => {
  const f = fixture({ query: '?page=8' });
  const pageNumbers = f.elements['archive-page-numbers'];
  assert.deepEqual(pageNumbers.children.map(item => item.textContent), ['1', '…', '7', '8', '9', '…', '15']);
  pageNumbers.dispatch('click', { target: pageNumbers.children.at(-1) });
  assert.equal(f.location.searchParams.get('page'), '15');
  assert.equal(f.document.activeElement, f.elements['archive-results-summary']);
  f.search.focus();
  f.search.dispatch('keydown', { key: 'Enter', isComposing: true });
  assert.equal(f.document.activeElement, f.search);
  f.search.dispatch('keydown', { key: 'Enter' });
  assert.equal(f.document.activeElement, f.elements['archive-results-summary']);
});

test('六语言无关键词初始化不请求索引，立即分页、分组并恢复返回位置', () => {
  for (const locale of locales) {
    const f = fixture({ locale, query: '?page=2', restore: true });
    assert.equal(f.requests.length, 0, locale);
    for (const control of [f.search, f.category, f.sort, f.decade, f.place, f.tag]) assert.equal(control.disabled, false);
    assert.equal(f.list.hidden, false);
    assert.equal(f.visibleGroups().length, 12);
    assert.equal(f.elements['archive-page-summary'].textContent, translate('第 {0} 页，共 {1} 页', locale, { 0: 2, 1: 15 }));
    assert.ok(f.scrolls.length > 0);
    assert.equal(f.scrolls.at(-1), 742);
    assert.equal(JSON.parse(f.storage.get('ljm-archive-browse-state')).restorePending, false);
    assert.equal(f.elements['archive-search-retry'].hidden, true);
    assert.equal(f.elements['archive-empty-state'].hidden, true);
    assert.equal(f.visibleItems().filter((entry) => entry.dataset.cardExpanded === 'true').length, 12);
  }
});

test('慢网下无关键词分类、年代、地点、标签、排序、分页和相册视图不等待索引', async () => {
  const f = fixture();
  f.search.focus(); await flush();
  assert.equal(f.requests.length, 1);
  f.category.value = 'photos'; f.category.dispatch('change');
  f.decade.value = '1980'; f.decade.dispatch('change');
  f.place.value = 'Beijing'; f.place.dispatch('change');
  f.tag.value = 'family'; f.tag.dispatch('change');
  f.sort.value = 'date-desc'; f.sort.dispatch('change');
  assert.equal(f.list.hidden, false);
  assert.equal(f.elements['archive-pagination'].hidden, false);
  f.elements['archive-page-next'].dispatch('click');
  assert.equal(f.location.searchParams.get('page'), '2');
  assert.ok(f.visibleItems().every((entry) => entry.dataset.archiveCategory === 'photos'));
  f.views[1].dispatch('click');
  assert.equal(f.visibleGroups().length, 1);
  assert.equal(f.visibleGroups()[0], f.album);
  assert.equal(f.location.searchParams.get('view'), 'albums');
  assert.equal(f.location.searchParams.has('page'), false);
  assert.equal(f.requests.length, 1);
  f.views[2].dispatch('click');
  assert.equal(f.visibleItems().length, 12);
  assert.ok(f.visibleItems().every((entry) => entry.dataset.archiveOriginalIndex % 2 === 0));
});

test('搜索框键盘聚焦预取和实际输入去重，完整179条原文可命中末条', async () => {
  const f = fixture();
  f.search.focus(); f.search.dispatch('focus'); f.input('needleonlylast'); await flush();
  assert.equal(f.requests.length, 1);
  assert.equal(f.search.value, 'needleonlylast');
  assert.equal(f.location.searchParams.get('q'), 'needleonlylast');
  assert.equal(f.list.hidden, true);
  assert.equal(f.list.getAttribute('aria-busy'), 'true');
  assert.equal(f.elements['archive-results-summary'].textContent, translate(loadingKey, 'zh-CN'));
  assert.equal(f.elements['archive-empty-state'].hidden, true);
  await f.succeed();
  assert.deepEqual(f.visibleItems().map((entry) => entry.dataset.archiveId), ['TEST-178']);
  assert.equal(f.list.hidden, false);
  assert.equal(f.list.getAttribute('aria-busy'), 'false');
  assert.match(f.visibleItems()[0].querySelector('[data-match-reason]').textContent, /原文/);
});

test('未先聚焦的输入也立即加载；清除关键词即刻恢复非关键词浏览且不被迟到结果覆盖', async () => {
  const f = fixture({ query: '?view=items&page=2' });
  f.input('needleonlylast'); await flush();
  assert.equal(f.requests.length, 1);
  f.input('');
  assert.equal(f.list.hidden, false);
  assert.equal(f.visibleItems().length, 12);
  assert.equal(f.location.searchParams.has('q'), false);
  await f.succeed();
  assert.equal(f.search.value, '');
  assert.equal(f.visibleItems().length, 12);
  assert.equal(f.location.searchParams.get('view'), 'items');
});

test('六语言带q直接访问立即加载，慢网保持页码与q，失败明确提示并允许去重重试', async () => {
  for (const locale of locales) {
    const f = fixture({ locale, query: '?q=record&view=items&sort=date-asc&page=2', restore: true });
    await flush();
    assert.equal(f.requests.length, 1);
    assert.equal(f.search.value, 'record');
    assert.equal(f.location.searchParams.get('page'), '2');
    assert.equal(f.elements['archive-results-summary'].textContent, translate(loadingKey, locale));
    assert.equal(f.elements['archive-empty-state'].hidden, true);
    assert.deepEqual(f.scrolls, []);
    f.requests[0].reject(new Error('simulated offline')); await flush();
    assert.equal(f.elements['archive-results-summary'].textContent, translate(errorKey, locale));
    assert.equal(f.elements['archive-search-retry'].hidden, false);
    assert.equal(f.elements['archive-empty-state'].hidden, true);
    assert.equal(f.search.value, 'record');
    assert.equal(f.location.searchParams.get('page'), '2');
    f.elements['archive-search-retry'].dispatch('click');
    f.elements['archive-search-retry'].dispatch('click'); await flush();
    assert.equal(f.requests.length, 2);
    await f.succeed();
    assert.equal(f.location.searchParams.get('page'), '2');
    assert.equal(f.location.searchParams.get('sort'), 'date-asc');
    assert.equal(f.visibleItems().length, 12);
    assert.ok(f.scrolls.length > 0);
    assert.equal(f.scrolls.at(-1), 742);
    assert.equal(f.elements['archive-search-retry'].hidden, true);
  }
});

test('六语言空结果可改搜家书或浏览信件，同时保留年代、地点、标签和浏览方式', async () => {
  const familyTerms = [
    ['zh-CN', '旧家书', '家书'], ['en', 'old family letter', 'family letter'],
    ['th', 'จดหมายครอบครัวเก่า', 'จดหมายครอบครัว'], ['ja', '古い手紙', '手紙'],
    ['ko', '오래된 가족 편지', '가족 편지'], ['zh-Hant', '舊家書', '家書'],
  ];
  for (const [locale, original, shorter] of familyTerms) {
    const params = new URLSearchParams({ category: 'papers', decade: '1990', place: 'Tokyo', tag: 'travel', view: 'items', q: original });
    const f = fixture({ locale, query: '?' + params });
    f.fields[1].fields.description = shorter;
    f.entries[3].dataset.archiveCategory = 'letters';
    await flush();
    assert.equal(f.elements['archive-empty-state'].hidden, true);
    await f.succeed();
    const suggestion = f.elements['archive-empty-query'];
    const letters = f.elements['archive-empty-letters'];
    assert.equal(suggestion.hidden, false, locale);
    assert.equal(letters.hidden, false, locale);
    assert.equal(suggestion.textContent, translate('改搜“{0}”', locale, { 0: shorter }));
    suggestion.dispatch('click');
    assert.equal(f.elements['archive-empty-state'].hidden, true);
    params.set('q', shorter);
    for (const [key, value] of params) assert.equal(f.location.searchParams.get(key), value);
    assert.deepEqual(f.visibleItems(), [f.entries[1]]);
    f.input(original);
    letters.dispatch('click');
    assert.equal(f.location.searchParams.has('q'), false);
    assert.equal(f.category.value, 'letters');
    for (const key of ['decade', 'place', 'tag', 'view']) assert.equal(f.location.searchParams.get(key), params.get(key));
    assert.deepEqual(f.visibleItems(), [f.entries[3]]);
  }
});

test('空结果操作只推荐当前筛选和浏览范围内确有结果的信件查询', async () => {
  const f = fixture({ query: '?view=albums&category=papers&q=旧家书' });
  f.fields[5].fields.description = '家书'; // 两个候选都在本次相册浏览范围之外。
  f.entries[7].dataset.archiveCategory = 'letters';
  await flush(); await f.succeed();
  const suggestion = f.elements['archive-empty-query'];
  const letters = f.elements['archive-empty-letters'];
  assert.equal(suggestion.hidden, true);
  assert.equal(letters.hidden, true);
  assert.equal(f.elements['archive-empty-clear'].hidden, false);
  f.entries[1].dataset.archiveCategory = 'letters';
  f.input('完全无关的查询');
  assert.equal(suggestion.hidden, true);
  assert.equal(letters.hidden, true);
});

test('预取失败仍能使用筛选及返回链接；清除失败关键词恢复真实结果', async () => {
  const f = fixture();
  f.search.focus(); await flush(); f.requests[0].reject(new Error('offline')); await flush();
  assert.equal(f.list.hidden, false);
  assert.equal(f.elements['archive-search-retry'].hidden, true);
  f.category.value = 'papers'; f.category.dispatch('change');
  assert.ok(f.visibleItems().every((entry) => entry.dataset.archiveCategory === 'papers'));
  const target = f.visibleItems()[0].querySelector('[data-archive-entry]');
  f.list.dispatch('click', { target });
  assert.equal(JSON.parse(f.storage.get('ljm-archive-browse-state')).targetId, target.parentElement.dataset.archiveId);
  f.input('unmatched'); await flush();
  f.requests[1].reject(new Error('still offline')); await flush();
  assert.equal(f.elements['archive-empty-state'].hidden, true);
  const chip = f.elements['archive-filter-chips'].children.find((node) => node.dataset.clearFilter === 'q');
  f.elements['archive-filter-chips'].dispatch('click', { target: chip });
  assert.equal(f.search.value, '');
  assert.equal(f.list.hidden, false);
  assert.equal(f.category.value, 'papers');
  assert.ok(f.visibleItems().every((entry) => entry.dataset.archiveCategory === 'papers'));
});

test('不完整、重复编号或缺少八字段的索引均明确报错；完整重试后才报告零命中', async () => {
  for (const invalid of ['short', 'duplicate', 'missing-field']) {
    const f = fixture({ query: '?q=unmatched' }); await flush();
    const fields = structuredClone(f.fields);
    if (invalid === 'short') fields.pop();
    if (invalid === 'duplicate') fields[178] = fields[0];
    if (invalid === 'missing-field') delete fields[178].fields.transcription;
    await f.succeed(f.requests[0], fields);
    assert.equal(f.elements['archive-results-summary'].textContent, translate(errorKey, 'zh-CN'));
    assert.equal(f.elements['archive-empty-state'].hidden, true);
    f.elements['archive-search-retry'].dispatch('click'); await flush(); await f.succeed();
    assert.equal(f.elements['archive-empty-state'].hidden, false);
    assert.equal(f.list.hidden, false);
    assert.equal(f.visibleGroups().length, 0);
  }
});

test('索引配置损坏和HTTP失败都可重新尝试，慢网期间改词只应用最新关键词', async () => {
  const f = fixture();
  f.searchData.textContent = '{broken';
  f.input('old-query'); await flush();
  assert.equal(f.requests.length, 0);
  assert.equal(f.elements['archive-search-retry'].hidden, false);
  f.searchData.textContent = JSON.stringify({ url: '/archive-search/' + 'a'.repeat(24) + '.json' });
  f.elements['archive-search-retry'].dispatch('click'); await flush();
  assert.equal(f.requests.length, 1);
  f.requests[0].resolve({ ok: false, status: 503 }); await flush();
  assert.equal(f.elements['archive-results-summary'].textContent, translate(errorKey, 'zh-CN'));
  f.elements['archive-search-retry'].dispatch('click'); await flush();
  f.input('needleonlylast');
  assert.equal(f.requests.length, 2);
  await f.succeed();
  assert.equal(f.location.searchParams.get('q'), 'needleonlylast');
  assert.deepEqual(f.visibleItems().map((entry) => entry.dataset.archiveId), ['TEST-178']);
});

test('大专题保留前三条直达入口，展开后可读所有命中项，缩小筛选后收起', async () => {
  const f = fixture();
  for (const entry of f.entries.slice(0, 6)) {
    entry.dataset.archiveAlbumKey = 'family-album';
    entry.dataset.archiveCategory = 'letters';
  }
  f.album.dataset.albumRecordCount = '6';
  f.category.value = 'letters';
  f.category.dispatch('change');
  const more = f.album.querySelector('[data-more-matches]');
  assert.equal(more.hidden, false);
  assert.equal(more.querySelector('[data-more-label]').textContent, '展开其余 3 件');
  assert.equal(f.album.querySelector('[data-album-matched-items]').children.length, 3);
  assert.deepEqual(more.querySelectorAll('[data-match-item-id]').map(link => link.dataset.matchItemId),
    ['TEST-003', 'TEST-004', 'TEST-005']);
  more.open = true;
  f.decade.value = '1980';
  f.decade.dispatch('change');
  assert.equal(more.hidden, true);
  assert.equal(more.open, false);
});

test('八字段权重与相册成员匹配继续用完整索引，q变化使用最新输入与当前视图', async () => {
  const f = fixture({ query: '?q=needle&view=items' }); await flush();
  const fields = structuredClone(f.fields);
  for (const row of fields) for (const key of Object.keys(row.fields)) row.fields[key] = '';
  const names = ['title', 'identifiers', 'tags', 'place', 'typeLabel', 'dateDisplay', 'description', 'transcription'];
  for (let index = 0; index < names.length; index++) fields[index].fields[names[index]] = 'needle';
  await f.succeed(f.requests[0], fields);
  assert.deepEqual(f.visibleItems().map((entry) => entry.dataset.archiveId), names.map((_, index) => 'TEST-' + String(index).padStart(3, '0')));
  f.views[1].dispatch('click');
  assert.equal(f.visibleGroups().length, 1);
  assert.match(f.album.querySelector('[data-album-matches]').textContent, /全部符合搜索/);
  assert.equal(f.album.querySelector('[data-album-matched-items]').children.length, 3);
  f.input('doesnotexist');
  assert.equal(f.requests.length, 1);
  assert.equal(f.elements['archive-empty-state'].hidden, false);
  f.elements['archive-clear'].dispatch('click');
  assert.equal(f.search.value, '');
  assert.equal(f.visibleGroups()[0], f.album);
});

test('专题卡按六语展示实际命中，区分整组与部分、信件与混合档案，清除筛选恢复单一总数', async () => {
  for (const locale of locales) {
    const f = fixture({ locale });
    const summary = f.album.querySelector('[data-album-matches]');
    const links = f.album.querySelector('[data-album-matched-items]');
    assert.equal(summary.hidden, true);
    assert.equal(links.hidden, true);
    for (const entry of f.entries.slice(0, 3)) entry.dataset.archiveCategory = 'letters';
    f.album.dataset.albumUnit = 'letters';
    f.category.value = 'letters';
    f.category.dispatch('change');
    assert.equal(summary.textContent, ' · ' + translate('全部符合筛选', locale));
    f.decade.value = '1980';
    f.decade.dispatch('change');
    assert.equal(summary.textContent, ' · ' + translate('{0} 封符合筛选', locale, {0: 2}));
    assert.equal(links.hidden, false);
    assert.equal(links.children.length, 2);
    f.fields[0].fields.transcription = 'singletarget';
    f.input('singletarget');
    await flush();
    await f.succeed();
    assert.equal(summary.textContent, ' · ' + translate('{0} 封符合搜索', locale, {0: 1}));
    f.album.dataset.albumUnit = 'records';
    f.category.value = '';
    f.category.dispatch('change');
    assert.equal(summary.textContent, ' · ' + translate('{0} 件符合搜索', locale, {0: 1}));
    f.elements['archive-clear'].dispatch('click');
    assert.equal(summary.hidden, true);
    assert.equal(links.hidden, true);
  }
});

test('返回目录恢复手动展开状态，离开页面保存不会抹掉刚点击的档案目标', () => {
  const f = fixture({ query: '?category=photos&page=2' });
  f.browsePaths.open = false;
  f.browsePaths.dispatch('toggle');
  f.elements['archive-more-filters'].open = true;
  f.elements['archive-more-filters'].dispatch('toggle');
  const target = f.visibleItems()[0].querySelector('[data-archive-entry]');
  f.list.dispatch('click', { target });
  const beforeLeaving = JSON.parse(f.storage.get('ljm-archive-browse-state'));
  assert.equal(beforeLeaving.targetId, target.parentElement.dataset.archiveId);
  f.dispatchWindow('pagehide');
  const saved = JSON.parse(f.storage.get('ljm-archive-browse-state'));
  assert.equal(saved.targetId, beforeLeaving.targetId);
  assert.equal(saved.pathsOpen, true);
  assert.equal(saved.moreFiltersOpen, true);

  const returned = fixture({ query: f.location.search, storedState: { ...saved, restorePending: true } });
  assert.equal(returned.category.value, 'photos');
  assert.equal(returned.location.searchParams.get('page'), '2');
  assert.equal(returned.browsePaths.open, true);
  assert.equal(returned.elements['archive-more-filters'].open, true);
  assert.equal(returned.scrolls.at(-1), 742);
});

test('带关键词手动选最近收录后，网址和返回状态保留显式排序与页码', async () => {
  const f = fixture({ query: '?q=record&view=items' });
  await flush(); await f.succeed();
  f.sort.value = 'recent';
  f.sort.dispatch('change');
  f.elements['archive-page-next'].dispatch('click');
  assert.equal(f.location.searchParams.get('sort'), 'recent');
  assert.equal(f.location.searchParams.get('page'), '2');
  const target = f.visibleItems()[0].querySelector('[data-archive-entry]');
  f.list.dispatch('click', { target });
  const saved = JSON.parse(f.storage.get('ljm-archive-browse-state'));
  const returned = fixture({ query: f.location.search, storedState: { ...saved, restorePending: true } });
  await flush();
  assert.equal(returned.sort.value, 'recent');
  assert.equal(returned.search.value, 'record');
  assert.deepEqual(returned.scrolls, []);
  await returned.succeed();
  assert.equal(returned.sort.value, 'recent');
  assert.equal(returned.location.searchParams.get('sort'), 'recent');
  assert.equal(returned.location.searchParams.get('page'), '2');
  assert.equal(returned.scrolls.at(-1), 742);
});

test('返回搜索页的异步details事件在索引就绪前保留待恢复位置与锚点', async () => {
  const query = '?q=record&view=items&sort=recent&page=2';
  const state = {
    href: '/archive/' + query,
    scrollY: 742,
    targetId: 'TEST-030',
    targetAlbumSlug: '',
    targetOffset: 85,
    restorePending: true,
    pathsOpen: true,
    moreFiltersOpen: true,
  };
  const f = fixture({ query, initialScrollY: 0, storedState: state });
  await flush();
  assert.equal(f.requests.length, 1);
  assert.equal(f.list.hidden, true);
  assert.deepEqual(f.scrolls, []);
  // 浏览器会在恢复open之后异步派发toggle，此时全文索引尚未返回。
  f.browsePaths.dispatch('toggle');
  f.elements['archive-more-filters'].dispatch('toggle');
  const saved = JSON.parse(f.storage.get('ljm-archive-browse-state'));
  assert.equal(saved.scrollY, 742);
  assert.equal(saved.targetOffset, 85);
  assert.equal(saved.targetId, 'TEST-030');
  assert.equal(saved.restorePending, true);
  assert.equal(f.history.state.ljmArchiveBrowse.scrollY, 742);
  assert.equal(f.history.state.ljmArchiveBrowse.targetOffset, 85);
  await f.succeed();
  assert.equal(f.list.hidden, false);
  assert.equal(f.scrolls.at(-1), 742);
});

test('筛选更新保留其他history.state，禁用会话存储时仍可通过历史备份返回', () => {
  const query = '?category=photos&page=2';
  const state = {
    href: '/archive/' + query, scrollY: 742, restorePending: true,
    pathsOpen: false, moreFiltersOpen: true, targetId: 'TEST-030', targetAlbumSlug: '',
  };
  const f = fixture({
    query,
    storageDisabled: true,
    historyState: { unrelated: { marker: 'keep-me' }, ljmArchiveBrowse: state },
  });
  assert.equal(f.category.value, 'photos');
  assert.equal(f.location.searchParams.get('page'), '2');
  assert.equal(f.browsePaths.open, true);
  assert.equal(f.elements['archive-more-filters'].open, true);
  assert.equal(f.scrolls.at(-1), 742);
  assert.equal(f.history.state.unrelated.marker, 'keep-me');
  f.category.value = 'papers';
  f.category.dispatch('change');
  assert.equal(f.history.state.unrelated.marker, 'keep-me');
  assert.ok(f.history.state.ljmArchiveBrowse.href.includes('category=papers'));
  const target = f.visibleItems()[0].querySelector('[data-archive-entry]');
  f.list.dispatch('click', { target });
  assert.equal(f.history.state.ljmArchiveBrowse.targetId, target.parentElement.dataset.archiveId);
});

test('缓存返回目录会按当前URL重新同步筛选、展开状态和返回位置', () => {
  const f = fixture({ query: '?category=photos&page=2' });
  f.browsePaths.open = false;
  f.elements['archive-more-filters'].open = true;
  const target = f.visibleItems()[0].querySelector('[data-archive-entry]');
  f.list.dispatch('click', { target });
  const saved = JSON.parse(f.storage.get('ljm-archive-browse-state'));
  f.storage.set('ljm-archive-browse-state', JSON.stringify({ ...saved, restorePending: true }));
  f.category.value = '';
  f.browsePaths.open = true;
  f.elements['archive-more-filters'].open = false;
  f.dispatchWindow('pageshow', { persisted: true });
  assert.equal(f.category.value, 'photos');
  assert.equal(f.location.searchParams.get('page'), '2');
  assert.equal(f.browsePaths.open, true);
  assert.equal(f.elements['archive-more-filters'].open, true);
  assert.equal(f.scrolls.at(-1), 742);
});

test('popstate按历史URL恢复相册视图与筛选，不沿用当前控件值', () => {
  const f = fixture({ query: '?view=items&category=papers&page=2' });
  const query = '?view=albums&category=photos';
  f.location.href = new URL('/archive/' + query, f.location).href;
  f.history.state = { ljmArchiveBrowse: { href: '/archive/' + query, scrollY: 123, restorePending: true, pathsOpen: false, moreFiltersOpen: false } };
  f.dispatchWindow('popstate', { state: f.history.state });
  assert.equal(f.category.value, 'photos');
  assert.equal(f.location.searchParams.get('view'), 'albums');
  assert.equal(f.visibleGroups().length, 1);
  assert.equal(f.visibleGroups()[0], f.album);
  assert.equal(f.views[1].getAttribute('aria-current'), 'page');
  assert.equal(f.scrolls.at(-1), 123);
});

test('状态损坏或普通重新访问时仍按URL工作，未标记返回时不强行滚动', () => {
  const corrupt = fixture({ query: '?category=papers', storedState: '{broken' });
  assert.equal(corrupt.category.value, 'papers');
  assert.deepEqual(corrupt.scrolls, []);
  const query = '?category=photos';
  const fresh = fixture({ query, storedState: { href: '/archive/' + query, scrollY: 900, restorePending: false, pathsOpen: false, moreFiltersOpen: true } });
  assert.equal(fresh.category.value, 'photos');
  assert.deepEqual(fresh.scrolls, []);
});

test('年代和地点计数排除自身条件，保留其他条件、未知年代与相册范围', () => {
  const f = fixture();
  const total = (control, value) => control.parentElement.querySelector(`[data-choice-count="${value}"]`).textContent;
  const choose = (control, value) => { control.value = value; control.dispatch('change'); };
  const jump = f.document.querySelector('#archive-filter-results');
  f.entries[0].dataset.archiveDecade = '';
  f.entries[0].dataset.archivePlaces = '|Beijing|Beijing|';
  f.entries[2].dataset.archiveDecade = '1990';
  f.entries[2].dataset.archivePlaces = '|Tokyo|';
  choose(f.category, 'photos');
  assert.equal(total(f.decade, 'unknown'), '1');
  assert.equal(total(f.decade, '1990'), '1');
  assert.equal(total(f.place, 'Beijing'), '89');
  choose(f.decade, 'unknown');
  assert.equal(total(f.decade, '1990'), '1', '切换年代无需先清除原年代');
  assert.equal(total(f.place, 'Beijing'), '1', '一件只计一次');
  choose(f.place, 'Tokyo');
  assert.equal(total(f.decade, '1990'), '1');
  assert.equal(jump.textContent, '0 个结果，查看提示');
  choose(f.decade, '1990');
  assert.equal(jump.textContent, '查看 1 件档案');
  choose(f.tag, 'travel');
  assert.equal(total(f.place, 'Tokyo'), '0');
  choose(f.tag, '');
  choose(f.place, '');
  choose(f.decade, '');
  f.views[1].dispatch('click');
  assert.equal(total(f.decade, '1980'), '0', '散件不会进入只看相册与专题的计数');
  assert.equal(total(f.decade, 'unknown'), '1');
  assert.equal(jump.textContent, '查看 1 个相册或专题', '两件同册档案可打开一个相册');
  jump.dispatch('click');
  assert.equal(f.document.activeElement, f.elements['archive-results-summary']);
});

test('搜索未就绪隐藏条件计数，索引就绪后按实际搜索范围显示', async () => {
  const f = fixture();
  const label = f.place.parentElement.querySelector('[data-choice-count="Beijing"]');
  const jump = f.document.querySelector('#archive-filter-results');
  f.input('needleonlylast'); await flush();
  assert.equal(jump.hidden, true);
  assert.equal(label.hidden, true);
  await f.succeed();
  assert.equal(label.hidden, false);
  assert.equal(label.textContent, '1');
  assert.equal(jump.hidden, false);
  assert.equal(jump.textContent, '查看 1 件档案');
});
