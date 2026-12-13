import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { parseBatchList } from '../public/batch-entry.mjs';

const shared = { batch_id: '合成批次', date_display: '20世纪60年代', physical_location: '第一盒' };

test('同批按行分件，保留表格里的逐件年代和存放位置', () => {
	const rows = parseBatchList('  第一封  \r\n第二封\t1961\t\r\n第三封\t\t第二盒\r\n', shared);
	assert.deepEqual(rows.map(r => [r.title, r.date_display, r.physical_location]), [
		['第一封', '20世纪60年代', '第一盒'], ['第二封', '1961', '第一盒'], ['第三封', '20世纪60年代', '第二盒'],
	]);
	assert.ok(rows.every(row => !row.error && !row.duplicate));
});

test('缺题名、空行、表头和多余列逐行标记，后续图片与题名不串位', () => {
	const rows = parseBatchList('题名\t年代\t存放位置\n\t1980\n\n四\t甲\t乙\t多出一项\n五', shared);
	assert.equal(rows.length, 5);
	assert.ok(rows.slice(0, 4).every(row => row.error));
	assert.equal(rows[4].title, '五');
	assert.deepEqual(parseBatchList('  \r\n', shared), []);
});

test('同批已有及新清单重名均需核对，其他批次同名不影响本批', () => {
	const rows = parseBatchList('第一封\n第二封\n 第二封 ', shared, [
		{ batch_id: shared.batch_id, title: '第一封' }, { batch_id: '另一批', title: '第二封' },
	]);
	assert.deepEqual(rows.map(row => row.duplicate), [true, false, true]);
});

test('同批连续新建只带入共用资料，图文、专属信息、编号和发布许可均从空白状态开始', async () => {
	const script = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
	const section = script.slice(script.indexOf('const similarCoreFieldCodes ='), script.indexOf('const startSimilarRecord ='));
	const old = {
		core: { ...shared, item_id: 'LJM-20000101-LET-001', title: '合成信件', object_type: 'LET', accession_date: '2000-01-01',
			acquisition_method: 'PR-PUR', source_name: '不复用', source_place: '模拟市场', country: '中国', album_id: '不复用',
			privacy_level: 'G', use_status: 'U3', record_status: 'ACT', publication_file_path: ['a.png'] },
		metadata: { schema: 'common', dimensions: { other: 1 } }, public_view: { description: '测试', transcription: '测试', tags: ['甲'] },
	};
	const state = { current: old, officialSnapshot: structuredClone(old), publicationReview: { checked: [true] },
		images: [{ id: 'a' }], confirmedPublicationCopies: true };
	const noop = () => {};
	const scope = { state, old, elements: { saveState: {}, dockSaveState: {} }, deepClone: structuredClone,
		rememberMobileListPosition: noop, setMobileRecordBrowserOpen: noop, armReturnGuard: noop, isMobileLayout: () => false,
		schemaForType: () => 'common', updateDerivedCollectionCode: noop, renderRecordList: noop, renderWorkspaceNavigation: noop,
		updateHeader: noop, renderTabs: noop, renderEditor: noop, focusRecordField: noop };
	vm.runInNewContext(section + '\nstartNewRecord(old, true)', scope);
	const { core, metadata, public_view: view } = state.current;
	for (const field of ['object_type', 'accession_date', 'batch_id', 'physical_location', 'acquisition_method', 'source_place']) {
		assert.equal(core[field], old.core[field]);
	}
	for (const field of ['item_id', 'title', 'date_display', 'country', 'album_id', 'source_name']) assert.ok(!core[field]);
	assert.equal(core.privacy_level, 'Y');
	assert.equal(core.use_status, 'U0');
	assert.equal(core.record_status, 'SUS');
	assert.equal(core.publication_file_path.length + state.images.length + Object.keys(metadata.dimensions).length, 0);
	assert.equal(view.transcription + view.description, '');
	assert.equal(state.publicationReview, null);
	assert.equal(state.officialSnapshot, null);
	assert.equal(state.confirmedPublicationCopies, false);
	assert.equal(old.core.title, '合成信件');
});
