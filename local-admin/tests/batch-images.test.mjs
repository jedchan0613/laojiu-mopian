import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { mountBatchImages } from '../public/batch-images.mjs';

const MB = 1024 * 1024;
const sample = (name, contents = name, bytes) => {
	const file = new File([contents], name, { type: 'image/png' });
	if (bytes !== undefined) Object.defineProperty(file, 'size', { value: bytes });
	return file;
};
const accept = files => ({ files: [...files].reverse().map(({ client_id }) => ({ client_id, accepted: true })) });
const tick = () => new Promise(resolve => setImmediate(resolve));
const names = result => result.groups.map(group => group.map(image => image.file.name));

// 用真实 File 和对象 URL 测试，只有事件容器与返回预检结果的接口由内存对象代替。
function fixture(t, { online = true, preflight = accept } = {}) {
	const controls = new Map();
	const node = () => {
		const events = {};
		return {
			value: '', hidden: false, dataset: {}, events,
			querySelector(selector) {
				if (!controls.has(selector)) controls.set(selector, node());
				return controls.get(selector);
			},
			addEventListener(type, fn) { events[type] = fn; },
			removeEventListener(type) { delete events[type]; },
			classList: { add() {}, remove() {} }, replaceChildren() {}, focus() {},
		};
	};
	const host = node();
	const calls = [];
	let changes = 0;
	const mounted = mountBatchImages(host, {
		online, onChange() { changes++; },
		validateSelectedImage: file => /master/i.test(file.name) || file.size > 30 * MB ? '不是允许的发布副本' : '',
		fileSha256: async file => createHash('sha256').update(new Uint8Array(await file.arrayBuffer())).digest('hex'),
		apiPost: async (url, { files }) => {
			assert.equal(url, '/api/preflight-images');
			calls.push(files);
			return preflight(files);
		},
	});
	t.after(() => mounted.destroy());
	const change = target => host.events.change({ target });
	const group = count => {
		const select = controls.get('#batch-group-size');
		select.value = String(count);
		change(select);
	};
	const custom = count => {
		group('custom');
		const input = controls.get('#batch-group-custom');
		input.value = String(count);
		input.events.input({ target: input });
	};
	const variable = counts => {
		if (controls.get('#batch-group-size').value !== 'variable') group('variable');
		const input = controls.get('#batch-group-counts');
		input.value = counts;
		input.events.input({ target: input });
	};
	const add = (...files) => change(Object.assign(controls.get('#batch-files'), { files }));
	const replace = (id, file) => change({
		files: [file], matches: () => true, closest: () => ({ dataset: { biId: id } }),
	});
	const act = (biAction, biId) => {
		const button = { dataset: { biAction }, closest: () => ({ dataset: { biId } }) };
		host.events.click({ target: { closest: () => button } });
	};
	const settled = async () => {
		for (let i = 0; i < 200 && mounted.read([]).busy; i++) await tick();
		assert.equal(mounted.read([]).busy, false);
	};
	return { ...mounted, add, group, custom, variable, act, replace, calls, settled, host,
		changes: () => changes, markup: () => controls.get('.bi-list').innerHTML };
}

test('允许无图，选图后必须明确分组，行数不符时不截断、不自动补图', async t => {
	const f = fixture(t);
	const titles = ['甲', '乙'];
	assert.deepEqual(f.read(titles), { groups: [[], []], error: '', busy: false });
	f.add(sample('3.png'), sample('1.png'), sample('2.png'));
	assert.equal(f.read(titles).busy, true);
	await f.settled();
	assert.match(f.read(titles).error, /选择每件张数/);
	f.group(1);
	assert.match(f.read(titles).error, /共需 2 张/);
	assert.deepEqual(names(f.read(titles)), [['3.png'], ['1.png'], ['2.png']]);
	f.group(2);
	assert.match(f.read(titles).error, /共需 4 张/);
	assert.deepEqual(names(f.read(titles)), [['3.png', '1.png'], ['2.png']]);
	f.add(sample('4.png'));
	await f.settled();
	const before = f.changes();
	const layout = f.markup();
	const result = f.read(titles);
	assert.equal(result.error, '');
	assert.ok(result.groups.flat().every(image => /^new-[a-f0-9-]{36}$/.test(image.id) && image.sha256.length === 64));
	result.groups[0][0].sha256 = '';
	assert.ok(f.read(titles).groups[0][0].sha256);
	assert.equal(f.markup(), layout);
	assert.equal(f.changes(), before);
});

test('重复和主档占原位，原位替换后可恢复，移动不重新上传或改图号', async t => {
	const f = fixture(t);
	const titles = ['甲', '乙'];
	f.group(2);
	f.add(sample('a.png'), sample('master<script>.png'), sample('c.png'), sample('d.png', 'a.png'));
	await f.settled();
	const first = f.read(titles);
	assert.deepEqual(names(first), [['a.png', 'master<script>.png'], ['c.png', 'd.png']]);
	assert.match(first.error, /未通过/);
	assert.match(f.markup(), /内容相同/);
	assert.doesNotMatch(f.markup(), /<script>/);
	assert.equal(first.groups[0][1].previewUrl, '');
	assert.equal(f.calls.flat().length, 2);
	assert.ok(f.calls.flat().every(row => !('file' in row) && !('previewUrl' in row)));
	f.replace(first.groups[0][1].id, sample('b.png'));
	await f.settled();
	f.replace(first.groups[1][1].id, sample('d.png'));
	await f.settled();
	assert.equal(resolveObjectURL(first.groups[1][1].previewUrl), undefined);
	assert.equal(f.read(titles).error, '');
	const count = f.calls.length;
	f.act('up', first.groups[1][0].id);
	assert.deepEqual(names(f.read(titles)), [['a.png', 'c.png'], ['b.png', 'd.png']]);
	assert.equal(f.read(titles).groups[0][1].id, first.groups[1][0].id);
	assert.equal(f.calls.length, count);
	f.act('remove', first.groups[1][0].id);
	await f.settled();
	assert.match(f.read(titles).error, /共需 4 张/);
	assert.equal(resolveObjectURL(first.groups[1][0].previewUrl), undefined);
});

test('每件分别核对 60 MB，支持自定张数，切换分组不能掩盖超限', async t => {
	const f = fixture(t);
	const titles = ['甲', '乙'];
	f.custom(2);
	f.add(...[30, 30, 20, 20].map((mb, i) => sample(i + '.png', String(i), mb * MB)));
	await f.settled();
	assert.equal(f.read(titles).error, '');
	f.custom(4);
	assert.match(f.read(['甲']).error, /第 1 件.*超过 60 MB/);
	f.custom(0.5);
	assert.match(f.read(['甲']).error, /整数/);
	f.custom(2);
	f.replace(f.read(titles).groups[0][0].id, sample('large.png', 'large', 31 * MB));
	await f.settled();
	assert.match(f.read(titles).error, /未通过/);
});

test('整批跨 50 张预检请求去重，缺少结果时停止并允许重试', async t => {
	let incomplete = true;
	const f = fixture(t, { preflight: rows => accept(incomplete ? rows.slice(1) : rows) });
	const titles = Array.from({ length: 52 }, (_, i) => String(i));
	f.group(1);
	f.add(...titles.map((name, i) => sample(name + '.png', i === 51 ? '0' : name)));
	await f.settled();
	assert.deepEqual(f.calls.map(batch => batch.length), [50, 1]);
	assert.match(f.markup(), /未取得检查结果/);
	assert.match(f.markup(), /内容相同/);
	f.replace(f.read(titles).groups[51][0].id, sample('new.png'));
	await f.settled();
	assert.match(f.read(titles).error, /未通过/);
	incomplete = false;
	f.act('retry');
	await f.settled();
	assert.equal(f.read(titles).error, '');
	assert.ok(f.calls.every(rows => rows.length <= 50));
});

test('逐件页数可用中英文逗号、空格和全角数字，调序与切换模式均重新通知核对', async t => {
	const f = fixture(t);
	const titles = ['甲', '乙', '丙'];
	f.add(...Array.from({ length: 6 }, (_, index) => sample((index + 1) + '.png')));
	await f.settled();
	for (const spec of ['2,1,3', ' 2， 1 ，3 ', '2  1 3', '２，１ ３']) {
		const before = f.changes();
		f.variable(spec);
		assert.ok(f.changes() > before);
		assert.equal(f.read(titles).error, '');
		assert.deepEqual(names(f.read(titles)), [['1.png', '2.png'], ['3.png'], ['4.png', '5.png', '6.png']]);
		assert.match(f.markup(), /第 3 件 · 第 3 张<\/strong><span>6\.png/);
	}
	const before = f.changes();
	f.act('down', f.read(titles).groups[1][0].id);
	assert.ok(f.changes() > before);
	assert.deepEqual(names(f.read(titles)), [['1.png', '2.png'], ['4.png'], ['3.png', '5.png', '6.png']]);
	f.group(2);
	assert.deepEqual(names(f.read(titles)), [['1.png', '2.png'], ['4.png', '3.png'], ['5.png', '6.png']]);
	assert.equal(f.calls.length, 1, '仅调整张数或顺序时不应再次发送文件信息');
});

test('逐件张数拒绝空项、非整数、超限、错行和漏图，额外图片保留为未分配', async t => {
	const f = fixture(t);
	const titles = ['甲', '乙', '丙'];
	f.variable('');
	assert.deepEqual(f.read(titles), { groups: [[], [], []], error: '', busy: false });
	f.variable('2,1,3');
	assert.match(f.read(titles).error, /共需 6 张，当前 0 张/);
	f.add(...['a', 'b', 'c', 'd', 'e', 'f'].map(name => sample(name + '.png')));
	await f.settled();
	for (const invalid of ['', '2,,4', '2， ，4', '2,1,3,', '2,0,4', '-1,3,4', '2.0,1,3', '2,1e0,3', '2,1,102']) {
		f.variable(invalid);
		assert.match(f.read(titles).error, /填写|整数/, invalid);
	}
	f.variable('2,4');
	assert.match(f.read(titles).error, /题名共 3 行/);
	f.variable('2,1,2');
	assert.match(f.read(titles).error, /共需 5 张/);
	assert.deepEqual(names(f.read(titles)), [['a.png', 'b.png'], ['c.png'], ['d.png', 'e.png'], ['f.png']]);
	assert.match(f.markup(), /第 6 张 · 未分配/);
	f.variable('2,2,3');
	assert.match(f.read(titles).error, /共需 7 张/);
	f.reset();
	assert.deepEqual(f.read(titles), { groups: [[], [], []], error: '', busy: false });
});

test('逐件分组时被拦图片保留原位，原位替换后仍按每件独立核对容量', async t => {
	const f = fixture(t);
	const titles = ['甲', '乙', '丙'];
	f.variable('2,1,3');
	f.add(...[30, 30, 30, 20, 20, 21].map((mb, i) => sample(i === 1 ? 'master.png' : i + '.png', String(i), mb * MB)));
	await f.settled();
	const result = f.read(titles);
	assert.match(result.error, /未通过/);
	assert.equal(result.groups[1][0].file.name, '2.png');
	f.replace(result.groups[0][1].id, sample('b.png', 'b', 30 * MB));
	await f.settled();
	assert.match(f.read(titles).error, /第 3 件.*超过 60 MB/);
	f.replace(result.groups[2][2].id, sample('end.png', 'end', 20 * MB));
	await f.settled();
	assert.equal(f.read(titles).error, '');
	assert.equal(f.read(titles).groups[1][0].id, result.groups[1][0].id);
});

test('丢弃过期响应，清空与销毁回收所有预览，迟到结果不能重新写入', async t => {
	let respond;
	const f = fixture(t, { preflight: files => new Promise(resolve => { respond = () => resolve(accept(files)); }) });
	f.group(1);
	f.add(sample('first.png'));
	await tick();
	const previous = respond;
	const url = f.read(['甲']).groups[0][0].previewUrl;
	assert.ok(resolveObjectURL(url));
	f.reset();
	assert.equal(resolveObjectURL(url), undefined);
	f.group(1);
	f.add(sample('second.png'));
	await tick();
	const current = f.read(['乙']).groups[0][0];
	previous();
	await tick();
	assert.equal(f.read(['乙']).busy, true);
	assert.equal(f.read(['乙']).groups[0][0].id, current.id);
	const changes = f.changes();
	f.destroy();
	respond();
	await tick();
	assert.equal(f.changes(), changes);
	assert.equal(resolveObjectURL(current.previewUrl), undefined);
	assert.deepEqual(Object.keys(f.host.events), []);
});
