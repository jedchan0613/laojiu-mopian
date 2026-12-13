import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import test from 'node:test';

// 运行实际编辑器的图片事件和保存逻辑。文件、计时器、服务器响应全部用内存样例。
const source = (await readFile(new URL('../public/app.js', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
const part = (start, end) => {
	const from = source.indexOf(start);
	const to = source.indexOf(end, from + 1);
	assert.ok(from >= 0 && to > from, start);
	return source.slice(from, to);
};
const item = 'LJM-20000101-LET-001';
const sample = (name) => ({
	name, size: 1024 * 1024, type: 'image/jpeg',
	arrayBuffer: async () => new TextEncoder().encode(name).buffer,
});
const fixture = () => {
	const paths = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].map(name => '/archive/' + item + '/' + name);
	const state = {
		writeProtocol: 2, adminMode: 'online', activeTab: 'images', editSequence: 0,
		imagePreflight: [], pendingRemovedImages: [], confirmedPublicationCopies: false, validationIssues: [],
		current: { core: { item_id: item, object_type: 'LET', publication_file_path: paths },
			public_view: { image_descriptions: ['A', 'B', 'C', 'D'], homepage_cover: { image: paths[1] } } },
	};
	const listeners = {}, timers = new Set(), saves = [], notices = [];
	const scope = {
		state, crypto: webcrypto, pendingWriteReview: null, deepClone: structuredClone,
		URL: { createObjectURL: file => 'blob:' + file.name, revokeObjectURL() {} },
		CSS: { escape: value => value }, Option: class { constructor(text, value) { this.text = text; this.value = value; } },
		elements: { editorSurface: { addEventListener(key, handler) { listeners[key] = handler; }, querySelector() {} } },
		isWithdrawn: () => state.readonly, setSavePhase: phase => { state.savePhase = phase; },
		setTimeout(callback) { timers.add(callback); return callback; }, clearTimeout: callback => timers.delete(callback),
		renderEditor() {}, renderEditorPreservingViewport: focus => focus?.(), showToast: message => notices.push(message), setBusy() {}, updateHeader() {},
		categoryForObjectType: () => ({ label: '信件' }), displayedImageDescription: (_, image) => image.description,
		isOperationCancellation: () => false, itemIdPattern: /^LJM-\d{8}-[A-Z]{3}-\d{3}$/,
		draftSavePrerequisiteIssues: () => [], expectedRecordRevision: () => 'synthetic', throwIfOperationCancelled() {},
		apiPost: async (url, body) => {
			if (url === '/api/preflight-images') {
				for (const file of body.files) assert.equal(file.file, undefined);
				return { files: body.files.map(file => ({ ...file, accepted: true, messages: ['通过'] })) };
			}
			assert.equal(url, '/api/save-draft');
			saves.push(body);
			const record = structuredClone(body.record);
			record.core.publication_file_path = body.images.map(image => '/archive/' + item + '/' + image.filename);
			const index = body.homepageCover.imageIndex;
			if (index === null) delete record.public_view.homepage_cover;
			else record.public_view.homepage_cover = { image: record.core.publication_file_path[index] };
			return { draft: { record, removed_images: body.removedImages, removed_image_descriptions: body.removedImageDescriptions } };
		},
	};
	const init = [
		part('const escapeHtml =', 'const today ='),
		part('const noteRecordEdit =', 'const replayedOperationError ='),
		part('const recordImages =', 'const fallbackImageDescription ='),
		part('const imageSaveStateLabel =', 'const renderWithdrawnImages ='),
		part('const validateSelectedImage =', 'const publishCurrent ='),
		part("elements.editorSurface.addEventListener('input', (event) => {\n\tif (event.target?.dataset?.mask", 'const showImageLightbox ='),
		'state.images = recordImages(state.current); return { renderImages, saveDraft, arrangeImage, chooseHomepageCover };',
	].join('\n');
	const api = new Function(...Object.keys(scope), init)(...Object.values(scope));
	const undo = name => listeners.click({ target: { closest: selector => selector === '[data-image-action]'
		? { dataset: { imageAction: 'undo-remove', imageFilename: name } } : null } });
	const add = (...files) => listeners.change({ target: { id: 'image-input', isConnected: true, files, matches: () => false } });
	const save = () => api.saveDraft({ operation: { quiet: true }, reload: false, silent: true, autoSave: true });
	return { state, listeners, timers, saves, notices, add, undo, save, ...api };
};

test('批量预检只折叠成功项，拦截原因可见，追加文件后必须再次手动确认', async () => {
	const f = fixture();
	await f.add(sample('one.jpg'), sample('two.jpg'), sample('two.jpg'), sample('master<1>.jpg'));
	const html = f.renderImages();
	assert.match(html, /2 张通过，2 张已拦截/);
	assert.match(html, /待保存 2 张 · 2\.0 MB · 本次还可添加约 58\.0 MB/);
	assert.match(html, /is-blocked[\s\S]*master&lt;1&gt;[\s\S]*<details data-details-key="image-check-passed">/);
	assert.doesNotMatch(html, /id="publication-copy-confirm"[^>]*checked/);
	assert.match(f.notices[0], /2 张已拦截/);
	assert.equal(f.state.images.length, 6);
	await f.listeners.change({ target: { id: 'publication-copy-confirm', checked: true, matches: () => false } });
	assert.equal(f.state.confirmedPublicationCopies, true);
	f.arrangeImage(f.state.images[5].id, 'up');
	assert.equal(f.state.savePhase, 'pending-images');
	assert.equal(f.timers.size, 0);
	await f.add(sample('three.jpg'));
	assert.equal(f.notices.length, 1, '全部通过时行内提示即可，避免浮条遮住确认框');
	assert.equal(f.state.confirmedPublicationCopies, false);
	assert.equal(f.saves.length, 0);
});

test('选择目标位置一次移动整张图，自动保存后仍能用同一个控件继续写图注', async () => {
	const f = fixture();
	const id = f.state.images[1].id;
	const target = { dataset: { imageId: id }, matches: key => key === '[data-image-position]',
		options: [{}], add(option) { this.options.push(option); }, tagName: 'SELECT', value: '4' };
	f.listeners.pointerdown({ target });
	f.listeners.focusin({ target });
	assert.equal(target.options.length, 5);
	assert.equal(target.options[2].disabled, true);
	await f.listeners.change({ target });
	assert.equal(f.timers.size, 1);
	await f.save();
	assert.deepEqual(f.saves[0].record.public_view.image_descriptions, ['A', 'C', 'D', 'B']);
	assert.deepEqual(f.saves[0].homepageCover, { imageIndex: 3, promote: false });
	assert.equal(f.state.images[3].id, id);
	f.listeners.input({ target: { dataset: { imageId: id }, value: '校对后的说明', matches: key => key === '[data-image-description]' } });
	assert.equal(f.state.images[3].description, '校对后的说明');
});

test('多张移除并自动保存后，任意顺序撤销保留原位置、图注与封面', async () => {
	for (const order of [['b.jpg', 'c.jpg'], ['c.jpg', 'b.jpg']]) {
		const f = fixture();
		f.arrangeImage(f.state.images[1].id, 'remove');
		f.arrangeImage(f.state.images[1].id, 'remove');
		assert.equal(f.timers.size, 1);
		await f.save();
		assert.deepEqual(f.saves[0].removedImages, ['b.jpg', 'c.jpg']);
		f.timers.clear();
		for (const name of order) await f.undo(name);
		assert.equal(f.timers.size, 1);
		assert.deepEqual(f.state.images.map(image => image.description), ['A', 'B', 'C', 'D']);
		assert.equal(f.state.images[1].homepageCover, true);
	}
});

test('撤销不会覆盖新封面或重新指定已取消的封面，撤销档案不可调序', async () => {
	for (const clear of [false, true]) {
		const f = fixture();
		f.arrangeImage(f.state.images[1].id, 'remove');
		f.chooseHomepageCover(f.state.images[0].id);
		if (clear) f.chooseHomepageCover(null);
		await f.undo('b.jpg');
		assert.deepEqual(f.state.images.filter(image => image.homepageCover).map(image => image.filename), clear ? [] : ['a.jpg']);
		f.state.readonly = true;
		const before = structuredClone(f.state);
		f.arrangeImage(f.state.images[0].id, 'position', 3);
		assert.deepEqual(f.state, before);
	}
});
