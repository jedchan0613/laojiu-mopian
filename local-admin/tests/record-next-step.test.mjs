import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const part = (start, end) => source.slice(source.indexOf('const ' + start + ' ='), source.indexOf('const ' + end + ' =', source.indexOf('const ' + start + ' =')));

function editor() {
	const state = {
		current: { core: { title: '', batch_id: '', object_type: 'LET', accession_date: '', date_display: '' }, metadata: {}, _admin: {} },
		standards: { commonFields: { fields: ['batch_id', 'date_display', 'title', 'accession_date', 'item_id']
			.map(field_code => ({ field_code, name: field_code, required: true })) } },
		activeTab: 'images', isNew: true, dirty: true, images: [{ kind: 'new' }], validationIssues: [],
	};
	const ctx = { state, isWithdrawn: () => false, isMobileLayout: () => true,
		schemaForType: () => undefined, hasMeaningfulValue: Boolean, pvIsPublished: () => true,
		getCollectionCodeResult: () => ({ issues: state.current.core.date_display ? [] : [{ tab: 'basic', field: 'date_display' }] }),
		currentPrivacyReview: () => state.review,
		privacyProgress: () => ({ count: state.count, complete: state.count === 13 }), privacyChecks: Array(13),
	};
	const api = vm.runInNewContext([
		part('primaryCoreFields', 'hiddenCommonFieldCodes'), part('currentVersionPublished', 'renderPrivacy'),
		part('isAccessionDate', 'draftSavePrerequisiteIssues'), part('nextRecordStep', 'syncRecordActions'),
		'({ issues: currentPreviewIssues, next: () => nextRecordStep(currentPreviewIssues()), isAccessionDate })',
	].join('\n'), ctx);
	return { state, ...api };
}

test('从图片返回先核对副本，再按实际表单顺序补齐通用和专属缺项', () => {
	const { state, issues, next } = editor();
	assert.equal(next().field, 'publication-copy-confirm');
	state.confirmedPublicationCopies = true;
	assert.equal(next().tab, 'quick');
	assert.equal(next().field, 'accession_date');
	assert.equal(issues().filter(issue => issue.field === 'date_display').length, 1);
	assert.ok(!issues().some(issue => issue.field === 'item_id'));
	Object.assign(state.current.core, { title: '测试', batch_id: 'B', date_display: '年代未知', accession_date: '2000-02-29' });
	state.validationIssues = [{ tab: 'specific', field: 'photo_function' }];
	assert.equal(next().tab, 'specific');
	state.validationIssues = [];
	assert.equal(next().tab, 'preview');
	state.current.core.object_type = 'CRD';
	assert.equal(next().field, 'redaction_status');
	state.current.metadata.dimensions = { CD21: { redaction_status: 'RD-MASK' } };
	assert.equal(next().tab, 'preview');
});

test('预览只准备清单，保留已核对进度，下一步按钮不会直接发起发布', () => {
	const { state, next } = editor();
	Object.assign(state.current.core, { title: '测试', batch_id: 'B', date_display: '年代未知', accession_date: '2000-02-29' });
	Object.assign(state, { confirmedPublicationCopies: true, activeTab: 'preview' });
	assert.equal(next().action, 'review');
	assert.equal(next().label, '保存并生成清单');
	Object.assign(state, { dirty: false, isNew: false });
	state.current._admin.hasDraft = true;
	assert.equal(next().label, '生成隐私清单');
	state.review = {};
	assert.equal(next().tab, 'privacy');
	state.activeTab = 'privacy';
	state.count = 12;
	assert.equal(next().action, 'check');
	state.count = 13;
	assert.equal(next(), null);
	Object.assign(state.current._admin, { hasDraft: false, hasOfficial: true });
	Object.assign(state, { review: null, count: 0 });
	assert.equal(next(), null);
	state.activeTab = 'basic';
	assert.equal(next().action, 'view');
});

test('入藏日期按日历核对且不受本机时区影响', () => {
	const { isAccessionDate } = editor();
	for (const date of ['2000-02-29', '2026-12-13', '1900-02-28']) assert.equal(isAccessionDate(date), true);
	for (const date of ['1900-02-29', '2001-02-31', '2001-13-01', '0000-01-01', '02-03', '', null]) assert.equal(isAccessionDate(date), false);
});
