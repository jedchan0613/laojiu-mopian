import assert from 'node:assert/strict';
import test from 'node:test';
import {
	normalizeHomepageCurated,
	isPublicHomepageCandidate,
	validateHomepageCuratedAgainstRecords,
} from '../homepage-curated.mjs';

const makeRecord = (id, overrides = {}) => ({
	core: {
		item_id: id,
		record_status: 'ACT',
		privacy_level: 'G',
		use_status: 'U3',
		publication_file_path: [`/archive/${id}/01.jpg`],
		...overrides,
	},
});

test('normalizeHomepageCurated 规范化主封面与精选并去重排除主封面', () => {
	const result = normalizeHomepageCurated({
		primaryItemId: ' LJM-20261018-PHO-001 ',
		selectedItemIds: [
			'LJM-20261018-PHO-001',
			'LJM-20260909-ALB-001',
			'LJM-20260909-ALB-001',
			'LJM-20260910-LET-033',
		],
		maxSelections: 3,
	});
	assert.deepEqual(result, {
		primaryItemId: 'LJM-20261018-PHO-001',
		selectedItemIds: ['LJM-20260909-ALB-001', 'LJM-20260910-LET-033'],
		maxSelections: 3,
	});
});

test('normalizeHomepageCurated 拒绝非法编号或超上限精选数量', () => {
	assert.throws(() => normalizeHomepageCurated({ primaryItemId: 'BAD-ID', selectedItemIds: [], maxSelections: 3 }));
	assert.throws(() => normalizeHomepageCurated({
		primaryItemId: 'LJM-20261018-PHO-001',
		selectedItemIds: ['LJM-20260909-ALB-001', 'LJM-20260910-LET-033', 'LJM-20260911-PHO-002'],
		maxSelections: 2,
	}));
});

test('validateHomepageCuratedAgainstRecords 仅允许已公开且有图的档案', () => {
	const records = [
		makeRecord('LJM-20261018-PHO-001'),
		makeRecord('LJM-20260909-ALB-001'),
		makeRecord('LJM-20260910-LET-033', { record_status: 'WDR' }),
		makeRecord('LJM-20260911-PHO-002', { publication_file_path: [] }),
	];
	assert.equal(isPublicHomepageCandidate(records[0]), true);
	assert.equal(isPublicHomepageCandidate(records[2]), false);
	assert.equal(isPublicHomepageCandidate(records[3]), false);

	const valid = normalizeHomepageCurated({
		primaryItemId: 'LJM-20261018-PHO-001',
		selectedItemIds: ['LJM-20260909-ALB-001'],
		maxSelections: 3,
	});
	assert.deepEqual(validateHomepageCuratedAgainstRecords(valid, records), valid);

	assert.throws(() => validateHomepageCuratedAgainstRecords(
		normalizeHomepageCurated({ primaryItemId: 'LJM-20260910-LET-033', selectedItemIds: [], maxSelections: 3 }),
		records,
	));
	assert.throws(() => validateHomepageCuratedAgainstRecords(
		normalizeHomepageCurated({ primaryItemId: 'LJM-20261018-PHO-001', selectedItemIds: ['LJM-20260911-PHO-002'], maxSelections: 3 }),
		records,
	));
});
