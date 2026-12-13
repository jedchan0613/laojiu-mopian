import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const script = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const part = (start, end) => {
	const from = script.indexOf(start);
	const to = script.indexOf(end, from + start.length);
	assert.ok(from >= 0 && to > from, start);
	return script.slice(from, to);
};

// 只运行编辑器中的保存与核对逻辑。用合成档案记录每次跳转、写入尝试和定时任务。
const fixture = (overrides = {}) => {
	const state = {
		current: {
			core: { item_id: 'sample', object_type: 'PHO', accession_date: '2000-01-01', title: '示例' },
			_admin: { revision: 'original', hasDraft: true },
		},
		activeTab: 'privacy', dirty: false, editSequence: 0, images: [], writeProtocol: 2,
		validationIssues: [], savePhase: '', pendingObjectCategory: '',
		publicationReview: {
			reviewId: 'current', itemId: 'sample', revision: 'original', expiresAt: Date.now() + 60000,
			checked: [true, false, null], bulk: new Set([0]),
		},
	};
	const events = [], notices = [];
	const begin = () => { events.push('write'); throw new Error('开始保存'); };
	const ctx = {
		state, activeOperation: null, pendingWriteReview: null,
		elements: { confirmDialog: {}, withdrawDialog: {} },
		isWithdrawn: () => false, expectedRecordRevision: () => state.current._admin.revision,
		beginCancellableOperation: begin, beginQuietOperation: begin,
		showToast: (message) => notices.push(message), operationErrorMessage: error => error.message,
		setBusy() {}, updateHeader() {}, isOperationCancellation: () => false,
		renderEditor: () => events.push('render'), renderTabs: () => events.push('tabs'),
		enterRecordEditor: (tab, field) => events.push([tab, field]),
		apiPost: async url => events.push(url),
		setTimeout: () => events.push('timer'), clearTimeout() {},
		...overrides,
	};
	const api = vm.runInNewContext([
		part('const savePhaseIsProblem =', 'const replayedOperationError ='),
		part('const currentPrivacyReview =', 'const privacyProgress ='),
		part('const preparePublicationReview =', 'elements.editorSurface.addEventListener'),
		part('const isAccessionDate =', 'const currentPreviewIssues ='),
		part('const draftSavePrerequisiteIssues =', 'const updateTaskSummary ='),
		part('const finishObjectTypeSelection =', 'const handleObjectCategoryChange ='),
		part('const AUTO_SAVE_IDLE_MS =', 'const publishCurrent ='),
		part('const saveDraftWithFeedback =', 'elements.saveDraftButton.addEventListener'),
		'({ autoSaveDraft, saveDraftWithFeedback, preparePublicationReview, currentPrivacyReview, noteRecordEdit, describeSaveState, finishObjectTypeSelection })',
	].join('\n'), ctx);
	return { state, events, notices, ...api };
};

test('缺入藏日期时自动保存仅提示，不抢焦点、跳页或重试，主动保存才定位缺项', async () => {
	const ui = fixture();
	Object.assign(ui.state, { activeTab: 'specific', dirty: true, isNew: true });
	ui.state.current.core.accession_date = '';
	await ui.autoSaveDraft();
	assert.equal(ui.state.activeTab, 'specific');
	assert.equal(ui.state.dirty, true);
	assert.deepEqual(ui.events, []);
	assert.deepEqual(ui.notices, []);
	assert.match(ui.describeSaveState(), /入藏日期/);
	ui.noteRecordEdit();
	assert.equal(ui.describeSaveState(), '');
	await ui.saveDraftWithFeedback();
	assert.deepEqual(ui.events, [['basic', 'accession_date']]);
});

test('已存草稿重复手动保存不重写版本、不重绘、不清空已确认或手动取消的项目', async () => {
	const ui = fixture();
	const review = ui.currentPrivacyReview();
	assert.ok(review);
	await ui.saveDraftWithFeedback();
	await ui.saveDraftWithFeedback();
	assert.deepEqual(ui.events, []);
	assert.match(ui.notices[0], /没有新的修改/);
	assert.equal(ui.currentPrivacyReview(), review);
	assert.deepEqual(review.checked, [true, false, null]);
	assert.equal(ui.state.current._admin.revision, 'original');
	ui.state.dirty = true;
	ui.noteRecordEdit();
	assert.equal(ui.currentPrivacyReview(), null);
	await ui.saveDraftWithFeedback();
	assert.deepEqual(ui.events, ['write']);
});

test('没有草稿时仍可首次保存，已有冲突不会误报已保存', async () => {
	const ui = fixture();
	ui.state.savePhase = 'conflict';
	await ui.saveDraftWithFeedback();
	assert.match(ui.notices[0], /不能直接覆盖/);
	assert.deepEqual(ui.events, []);
	ui.state.current._admin.hasDraft = false;
	ui.state.savePhase = '';
	await ui.saveDraftWithFeedback();
	assert.deepEqual(ui.events, ['write']);
});

test('精确类型待选时禁止按旧类型保存或生成清单，选择结束后恢复自动保存', async () => {
	const ui = fixture();
	ui.state.pendingObjectCategory = 'pending';
	assert.equal(ui.currentPrivacyReview(), null);
	await ui.preparePublicationReview();
	assert.match(ui.notices[0], /精确类型/);
	ui.state.dirty = true;
	await ui.autoSaveDraft();
	await ui.saveDraftWithFeedback();
	assert.deepEqual(ui.events, [['basic', 'object_type'], ['basic', 'object_type']]);
	ui.finishObjectTypeSelection();
	assert.equal(ui.state.validationIssues.length, 0);
	assert.equal(ui.state.pendingObjectCategory, '');
	assert.deepEqual(ui.events.slice(2), ['render', 'timer']);
});

test('静默保存后列表能找到最新草稿，继续输入不污染其快照，原发布版本仍可对照', async () => {
	const id = 'LJM-20000101-PHO-001';
	const ui = fixture({
		deepClone: structuredClone, itemIdPattern: /^LJM-\d{8}-[A-Z]{3}-\d{3}$/,
		beginQuietOperation: () => ({ quiet: true }), throwIfOperationCancelled() {}, finishCancellableOperation() {},
		homepageCoverRequest: () => ({}), recordImages: () => [], currentPreviewIssues: () => [],
		renderRecordList() {}, renderWorkspaceNavigation() {},
		apiPost: async (url, payload) => {
			assert.equal(url, '/api/save-draft');
			return { draft: { record: { ...payload.record, core: { ...payload.record.core, item_id: id } } }, revision: 'saved' };
		},
	});
	Object.assign(ui.state, { records: [], drafts: [], pendingRemovedImages: [], dirty: true, isNew: true });
	ui.state.current.public_view = {};
	await ui.autoSaveDraft();
	assert.equal(ui.state.drafts[0].item_id, id);
	assert.equal(ui.state.records[0]._admin.revision, 'saved');
	ui.state.current.core.title = '后续修改';
	assert.equal(ui.state.records[0].core.title, '示例');
	assert.equal(ui.state.drafts[0].title, '示例');
	ui.state.records[0]._admin = { hasDraft: false, hasOfficial: true };
	ui.state.dirty = true;
	await ui.autoSaveDraft();
	assert.equal(ui.state.records.length, 1);
	assert.equal(ui.state.drafts.length, 1);
	assert.equal(ui.state.drafts[0].title, '后续修改');
	assert.equal(ui.state.officialSnapshot.core.title, '示例');
	assert.equal(ui.state.records[0]._admin.officialSnapshot.core.title, '示例');
	assert.deepEqual(ui.events, []);
});
