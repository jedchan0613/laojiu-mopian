const itemIdPattern = /^LJM-\d{8}-[A-Z]{3}-\d{3}$/;

export const DEFAULT_HOMEPAGE_CURATED = Object.freeze({
	primaryItemId: 'LJM-20261018-PHO-001',
	selectedItemIds: ['LJM-20260909-ALB-001', 'LJM-20260910-LET-033'],
	maxSelections: 3,
});

export const isPublicHomepageCandidate = (record) => {
	const core = record?.core;
	if (!core || !itemIdPattern.test(core.item_id ?? '')) return false;
	if (core.status !== 'ACT' || core.visibility !== 'G' || core.publication_eligibility !== 'U3') return false;
	return Array.isArray(core.publication_file_path) && core.publication_file_path.length > 0;
};

export const normalizeHomepageCurated = (raw) => {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		throw new Error('首页封面设置格式不正确。');
	}
	const primaryItemId = typeof raw.primaryItemId === 'string' ? raw.primaryItemId.trim() : '';
	if (!itemIdPattern.test(primaryItemId)) {
		throw new Error('请先选择一件有效的已公开档案作为首页主封面。');
	}
	const rawSelected = Array.isArray(raw.selectedItemIds) ? raw.selectedItemIds : [];
	const selectedItemIds = [];
	for (const entry of rawSelected) {
		const id = typeof entry === 'string' ? entry.trim() : '';
		if (!id) continue;
		if (!itemIdPattern.test(id)) {
			throw new Error(`首页精选档案编号格式不正确：${id}`);
		}
		if (id === primaryItemId || selectedItemIds.includes(id)) continue;
		selectedItemIds.push(id);
	}
	const parsedMax = Number.isInteger(raw.maxSelections)
		? raw.maxSelections
		: Number.parseInt(String(raw.maxSelections ?? 3), 10);
	const maxSelections = Number.isInteger(parsedMax) && parsedMax >= 1 && parsedMax <= 6 ? parsedMax : 3;
	if (selectedItemIds.length > maxSelections) {
		throw new Error(`首页精选最多选择 ${maxSelections} 条档案。`);
	}
	return {
		primaryItemId,
		selectedItemIds,
		maxSelections,
	};
};

export const validateHomepageCuratedAgainstRecords = (config, records) => {
	const byId = new Map((records ?? []).map((record) => [record?.core?.item_id, record]));
	const primaryRecord = byId.get(config.primaryItemId);
	if (!isPublicHomepageCandidate(primaryRecord)) {
		throw new Error(`首页主封面 ${config.primaryItemId} 必须是已公开且包含发布图片的档案。`);
	}
	for (const itemId of config.selectedItemIds) {
		const record = byId.get(itemId);
		if (!isPublicHomepageCandidate(record)) {
			throw new Error(`首页精选 ${itemId} 必须是已公开且包含发布图片的档案。`);
		}
	}
	return config;
};
