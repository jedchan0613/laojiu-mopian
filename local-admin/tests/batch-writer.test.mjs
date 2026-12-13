import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { writeBatchRow } from '../public/batch-writer.mjs';

// 仅在模拟请求中使用合成资料。图片测试执行现有上传函数，以覆盖重试时的收据和令牌核对。
const script = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const stageCode = script.slice(script.indexOf('const stageImageUpload = async'), script.indexOf('const validateSelectedImage ='));
const example = () => ({
	record: {
		core: { title: '合成样张', accession_date: '2000-02-29', object_type: 'PHO', batch_id: 'TEST', physical_location: '模拟柜' },
		metadata: { schema: 'photo', dimensions: {} },
	},
	images: [], confirmedPublicationCopies: false,
});
const image = name => ({
	id: 'new-' + randomUUID(), file: new File([name], name, { type: 'image/png' }), sha256: 'a'.repeat(64),
});
const id = 'LJM-20000229-PHO-001';
const receipt = (request, status = 'succeeded', itemId = id) => ({
	operationId: request.headers['X-LJM-Operation-Id'], stepId: request.headers['X-LJM-Step-Id'],
	kind: 'save-draft', target: 'new', status,
	...(status === 'succeeded' && { result: { itemId, revision: 'b'.repeat(64) } }),
});
const success = (request, itemId = id) => Response.json({
	draft: { record: { core: { item_id: itemId } } }, revision: 'b'.repeat(64), operation: receipt(request, 'succeeded', itemId),
});

test('双击与成功后重试只保存一次，每件独立编号，不复制原档案、隐私或公开信息', async t => {
	const row = example(), requests = [];
	Object.assign(row.record.core, {
		record_status: 'ACT', item_id: '原编号', privacy_level: 'G', use_status: 'U3',
		album_id: '合成相册', original_position: '原位置', publication_file_path: ['原图片'],
	});
	row.record._admin = { savedAt: '原版本' };
	row.record.metadata.dimensions = { D01: { name: '原专属字段' } };
	row.record.public_view = { description: '原公开文字', image_descriptions: ['原图注'] };
	t.mock.method(globalThis, 'fetch', async (url, options) => {
		requests.push({ url, ...options });
		return success(options, id.slice(0, -1) + requests.length);
	});
	assert.deepEqual(await Promise.all([writeBatchRow(row), writeBatchRow(row)]), [id, id]);
	assert.equal(await writeBatchRow(row), id);
	assert.equal(requests.length, 1);
	assert.equal(requests[0].url, '/api/save-draft');
	assert.equal(requests[0].headers['X-LJM-Admin-Request'], '1');
	const { isNew, expectedRevision, record, images, confirmedPublicationCopies } = JSON.parse(requests[0].body);
	assert.ok(isNew);
	assert.equal(expectedRevision, 'new');
	assert.deepEqual(images, []);
	assert.equal(confirmedPublicationCopies, false);
	assert.equal(record.core.item_id, '');
	assert.equal(record.core.record_status, 'SUS');
	assert.equal(record.core.privacy_level, 'Y');
	assert.equal(record.core.use_status, 'U0');
	assert.equal(record.core.batch_id, 'TEST');
	assert.deepEqual(record.core.publication_file_path, []);
	assert.deepEqual(record.metadata.dimensions, {});
	assert.equal(record.core.album_id, undefined);
	assert.doesNotMatch(requests[0].body, /原|_admin|original_position|confirmations/);
	assert.equal(row.record.core.privacy_level, 'G');
	const other = example();
	other.shareAlbum = true;
	other.record.core.album_id = '合成相册';
	assert.equal(await writeBatchRow(other), 'LJM-20000229-PHO-002');
	assert.notEqual(row.operationId, other.operationId);
	assert.equal(JSON.parse(requests[1].body).record.core.album_id, '合成相册');
});

test('发布副本未确认或尚未预检，上传和写入均不启动', async t => {
	const row = example();
	row.images.push(image('a.png'));
	const network = t.mock.method(globalThis, 'fetch', () => assert.fail('不应请求'));
	const upload = t.mock.fn();
	await assert.rejects(writeBatchRow(row, { stageImageUpload: upload }), /发布副本/);
	row.confirmedPublicationCopies = true;
	row.images[0].sha256 = '';
	await assert.rejects(writeBatchRow(row, { stageImageUpload: upload }), /预检/);
	assert.equal(upload.mock.callCount() + network.mock.callCount(), 0);
});

test('第二张上传中断，重试核对并沿用首张，第二张沿用同一步骤，不保存半份草稿', async t => {
	const row = example(), uploads = [], saves = [], progress = [];
	row.images.push(image('a.png'), image('b.png'));
	row.confirmedPublicationCopies = true;
	const firstToken = randomUUID(), secondToken = randomUUID();
	t.mock.method(globalThis, 'fetch', async (url, options) => {
		if (url.startsWith('/api/operations/')) return Response.json({ operations: [{
			stepId: row.images[0].uploadStepId, status: 'succeeded', kind: 'stage-image', result: { upload: { token: firstToken } },
		}] });
		if (url === '/api/stage-image') {
			uploads.push(options);
			if (uploads.length === 2) throw new TypeError('offline');
			return Response.json({ upload: { token: uploads.length === 1 ? firstToken : secondToken } });
		}
		saves.push(options);
		return success(options);
	});
	const stageImageUpload = vm.runInNewContext(stageCode + '\nstageImageUpload;', {
		state: { writeProtocol: 2 }, pendingWriteReview: null, crypto, fetch,
		throwIfOperationCancelled() {}, updateCancellableOperation() {}, readApiJson: response => response.json(),
		apiPost: async () => ({ statuses: { [firstToken]: 'available' } }),
	});
	const write = () => writeBatchRow(row, { stageImageUpload, onProgress: text => progress.push(text) });
	await assert.rejects(write(), /图片上传中断/);
	assert.equal(saves.length, 0);
	assert.equal(await write(), id);
	assert.equal(row.uncertain, false);
	assert.equal(saves.length, 1);
	assert.deepEqual(uploads.map(upload => upload.body.name), ['a.png', 'b.png', 'b.png']);
	assert.equal(uploads[1].headers['X-LJM-Step-Id'], uploads[2].headers['X-LJM-Step-Id']);
	assert.ok([...uploads, ...saves].every(request => request.headers['X-LJM-Operation-Id'] === row.operationId));
	const payload = JSON.parse(saves[0].body);
	assert.deepEqual(payload.images.map(entry => entry.uploadToken), [firstToken, secondToken]);
	assert.equal(payload.confirmedPublicationCopies, true);
	assert.ok(progress.some(text => text.includes('2 / 2')));
});

test('保存响应丢失，处理中和待核对时不重写，成功后只从原收据恢复编号', async t => {
	const row = example(), saves = [];
	let status = 'running';
	t.mock.method(globalThis, 'fetch', async (url, options) => {
		if (url === '/api/save-draft') { saves.push(options); throw new TypeError('offline'); }
		return Response.json({ operations: [receipt(saves[0], status)] });
	});
	await assert.rejects(writeBatchRow(row), /网络/);
	assert.equal(row.uncertain, true);
	await assert.rejects(writeBatchRow(row), /处理/);
	status = 'needs_review';
	await assert.rejects(writeBatchRow(row), /人工核对/);
	status = 'succeeded';
	assert.equal(await writeBatchRow(row), id);
	assert.equal(row.itemId, id);
	assert.equal(row.uncertain, false);
	assert.equal(saves.length, 1);
});

test('缺收据时仅能按完全相同的内容和步骤保守重放，拒绝重新分配编号', async t => {
	const row = example(), saves = [];
	t.mock.method(globalThis, 'fetch', async (url, options) => {
		if (url.startsWith('/api/operations/')) return Response.json({ operations: [] });
		saves.push(options);
		if (saves.length === 1) throw new TypeError('offline');
		return Response.json({ replayed: true, operation: receipt(options) });
	});
	await assert.rejects(writeBatchRow(row), /网络/);
	row.record.core.title = '输入已改变';
	await assert.rejects(writeBatchRow(row), /内容已变化/);
	assert.equal(saves.length, 1);
	row.record.core.title = '合成样张';
	assert.equal(await writeBatchRow(row), id);
	assert.deepEqual(saves[0], saves[1]);
	assert.equal(row.uncertain, false);
});

test('断网后撤回图片确认，缺收据时不重放提交，已有成功收据仍可找回编号', async t => {
	const row = example(), saves = [];
	row.images.push(image('a.png'));
	row.confirmedPublicationCopies = true;
	let operations = [];
	t.mock.method(globalThis, 'fetch', async (url, options) => {
		if (url.startsWith('/api/operations/')) return Response.json({ operations });
		saves.push(options);
		throw new TypeError('offline');
	});
	const stageImageUpload = t.mock.fn(async () => ({ kind: 'staged', uploadToken: randomUUID() }));
	const write = () => writeBatchRow(row, { stageImageUpload });
	await assert.rejects(write(), /网络/);
	row.confirmedPublicationCopies = false;
	await assert.rejects(write(), /内容已变化/);
	operations = [receipt(saves[0])];
	assert.equal(await write(), id);
	assert.equal(stageImageUpload.mock.callCount(), 1);
	assert.equal(saves.length, 1);
	assert.equal(row.uncertain, false);
});

test('明确失败才允许用新步骤修正，错配的成功收据不能当作本件结果', async t => {
	const row = example(), saves = [];
	t.mock.method(globalThis, 'fetch', async (url, options) => {
		if (url.startsWith('/api/operations/')) return Response.json({ operations: [] });
		saves.push(options);
		if (saves.length === 1) return Response.json({ error: '入藏日期无效', operation: receipt(options, 'failed') }, { status: 400 });
		return Response.json({ operation: { ...receipt(options), operationId: randomUUID() } });
	});
	await assert.rejects(writeBatchRow(row), /入藏日期/);
	assert.equal(row.uncertain, false);
	await assert.rejects(writeBatchRow(row), /收据/);
	assert.equal(row.itemId, undefined);
	assert.equal(row.uncertain, true);
	assert.notEqual(saves[0].headers['X-LJM-Step-Id'], saves[1].headers['X-LJM-Step-Id']);
	await assert.rejects(writeBatchRow(row), /未查到/);
	assert.equal(saves.length, 2);
});
