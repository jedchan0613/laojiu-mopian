// 发布前真实预览渲染与公开视图映射模块
// 逐条对应正式网站的实现，保证预览与访客页面一致：
//   site/src/data/archive-view.ts       → pvCreateRecordView / pvSpecificMetadataFacts / pvDisplayCode
//   site/src/data/archive-rights.ts     → pvPublicUsagePolicy
//   site/src/data/archive-categories.ts → pvCategorySlug
//   site/src/pages/archive/[id].astro   → renderRecordPreview 输出的页面结构与样式

export const pvHasText = (value) => typeof value === 'string' && value.trim().length > 0;
export const pvUniqueText = (values) => [...new Set(values.filter(pvHasText).map((value) => value.trim()))];

const pvCodeIndices = new WeakMap();

export const pvCodeEntry = (state, code) => {
	if (!pvHasText(code) || !state?.dictionary) return undefined;
	let index = pvCodeIndices.get(state.dictionary);
	if (!index) {
		index = new Map();
		for (const entries of state.dictionary.values()) {
			for (const entry of entries) if (!index.has(entry.code)) index.set(entry.code, entry);
		}
		pvCodeIndices.set(state.dictionary, index);
	}
	return index.get(code.trim());
};

export const pvCodeLabel = (state, code) => pvCodeEntry(state, code)?.label ?? code;
export const pvDisplayCode = (state, code) => (pvHasText(code) ? `${pvCodeLabel(state, code)}（${code.trim()}）` : '');
export const pvIsPublished = (record) =>
	record.core.record_status === 'ACT' && record.core.use_status === 'U3' && record.core.privacy_level === 'G';

// 对应 createArchiveRecordView；gallery 传入时用编辑器当前图片（含未保存草稿图）替代正式发布路径。
export const pvCreateRecordView = (state, record, { getDecade, gallery = null }) => {
	const core = record.core;
	const publicView = record.public_view ?? {};
	const dateDisplay = core.date_display?.trim() ?? '';
	const placeFilters = pvUniqueText([
		core.country, core.province, core.city, core.district, core.street_town, core.specific_place,
	]);
	const placeDisplay = placeFilters.join(' / ');
	const images = gallery ? gallery.map((image) => image.previewUrl) : pvUniqueText(core.publication_file_path ?? []);
	const maintainedDescriptions = publicView.image_descriptions ?? [];
	const fallbackDescription = (index) => {
		const title = core.title?.trim() || '藏品';
		const source = gallery ? (gallery[index]?.filename ?? '') : (images[index] ?? '');
		const filename = source.split('/').at(-1)?.toLocaleLowerCase('en-US') ?? '';
		if (images.length === 1) return `${title}的档案图片`;
		if (filename.startsWith('front-')) return `${title}，正面`;
		if (filename.startsWith('back-')) return `${title}，背面`;
		return `${title}，细节图 ${index + 1}`;
	};
	const imageDescriptions = images.map((_, index) => {
		const maintained = gallery ? gallery[index]?.description?.trim() : maintainedDescriptions[index]?.trim();
		return maintained || fallbackDescription(index);
	});
	return {
		record,
		id: core.item_id,
		collectionCode: core.collection_code?.trim() ?? '',
		title: core.title,
		objectType: core.object_type,
		typeLabel: pvCodeLabel(state, core.object_type),
		dateDisplay,
		decade: getDecade(dateDisplay),
		placeDisplay,
		placeFilters,
		description: publicView.description?.trim() ?? '',
		transcription: publicView.transcription?.trim() ?? '',
		tags: pvUniqueText(publicView.tags ?? []),
		images,
		imageDescriptions,
	};
};

const pvFormatValue = (state, value, includeCodes) => {
	if (Array.isArray(value)) {
		return value.map((entry) => pvFormatValue(state, entry, includeCodes)).filter(Boolean).join('、');
	}
	if (typeof value === 'number') return String(value);
	if (typeof value !== 'string' || value.trim() === '') return '';
	const trimmed = value.trim();
	const entry = pvCodeEntry(state, trimmed);
	return entry ? (includeCodes ? `${entry.label}（${entry.code}）` : entry.label) : trimmed;
};

export const pvSpecificMetadataFacts = (state, record, { includeCodes = false } = {}) => {
	const definitions = state.standards?.dimensions?.[record.metadata?.schema]?.dimensions ?? [];
	const visitorFirstFields = new Set(['people', 'body_transcription', 'message_transcription', 'transcription']);
	const values = record.metadata?.dimensions ?? {};
	return definitions.flatMap((definition) => {
		const dimensionValue = values[definition.dimension_code];
		if (!dimensionValue) return [];
		const formattedValues = (definition.fields ?? [])
			.map((field) => (visitorFirstFields.has(field) ? '' : pvFormatValue(state, dimensionValue[field], includeCodes)))
			.filter(Boolean);
		if (!formattedValues.length) return [];
		return [{
			label: definition.name,
			value: formattedValues.join('；'),
			code: includeCodes ? definition.dimension_code : undefined,
		}];
	});
};

const pvUsagePolicies = {
	PD: {
		canDownloadPublicationCopy: true,
		title: '可下载网页发布副本',
		description: '这件档案已核验为公版或无著作权限制，可下载网站使用的压缩发布副本。',
		attribution: '转载或研究引用时，建议保留题名、永久编号与“老旧默片”来源。',
	},
	LIC: {
		canDownloadPublicationCopy: false,
		title: '已获展示许可，暂不开放下载',
		description: '现有许可足以支持网页展示，但下载与再利用范围没有单独确认。',
		attribution: '如需使用，请先核对具体许可范围，并在引用中保留题名、永久编号与来源。',
	},
	OWN: {
		canDownloadPublicationCopy: false,
		title: '持有实物，暂不开放下载',
		description: '持有实物不等同于拥有著作权，因此网站不主动提供图片下载。',
		attribution: '页面可用于浏览和规范引用，不代表授权复制或再发布。',
	},
	RES: {
		canDownloadPublicationCopy: false,
		title: '权利受限，不提供下载',
		description: '这件档案存在明确的合同、隐私或著作权限制。',
		attribution: '页面内容仅供当前公开展示范围内浏览。',
	},
	UNK: {
		canDownloadPublicationCopy: false,
		title: '权利尚未核验，不提供下载',
		description: '在权利情况明确前，网站只提供在线浏览和规范引用。',
		attribution: '公开展示不等于授权复制、下载或再发布。',
	},
};

export const pvPublicUsagePolicy = (state, rightsStatus) => {
	const normalizedStatus = rightsStatus?.trim() || 'UNK';
	const policy = pvUsagePolicies[normalizedStatus] ?? pvUsagePolicies.UNK;
	return { statusLabel: pvCodeEntry(state, normalizedStatus)?.label ?? '权利不明', ...policy };
};

export const pvCategorySlug = (categories, objectType) =>
	categories.find((category) => (category.object_types ?? []).includes(objectType))?.slug;
export const pvCategoryLabel = (categories, slug) =>
	categories.find((category) => category.slug === slug)?.label ?? '';
export const pvImageRole = (description, index) =>
	['正面', '背面', '封面', '内页', '全景', '细节'].find((role) => description.includes(role)) ?? `图片 ${index + 1}`;
export const pvFormatDisplayDate = (value) => {
	const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	return match ? `${match[1]}年${Number(match[2])}月${Number(match[3])}日` : value?.trim() ?? '';
};
export const pvNormalizePlaceLabel = (value) => value.trim().replace(/[省市区县]$/, '');

export const renderRecordPreview = ({
	state,
	escapeHtml,
	getDecade,
	objectTypeCategories,
	currentPreviewIssues,
	contentQualityWarnings,
	renderContentQualityPanel,
	changeReviewMarkup,
	publicPreviewUrl,
	recordImages,
	isMobileLayout,
	currentVersionPublished,
}) => {
	const record = state.current;
	const issues = currentPreviewIssues();
	const qualityWarnings = contentQualityWarnings();
	const isLetter = record.core.object_type === 'LET';
	const categories = objectTypeCategories();
	const view = pvCreateRecordView(state, record, { getDecade, gallery: state.images });
	const currentCategorySlug = pvCategorySlug(categories, view.objectType);
	const currentCategoryLabel = pvCategoryLabel(categories, currentCategorySlug);
	const hasPublicTranscription = pvHasText(view.transcription);
	const hasPublicOriginal = view.images.length > 0;
	const initialLetterMode = hasPublicTranscription ? 'text' : 'original';
	const letterReadingModes = [
		hasPublicTranscription ? { value: 'text', label: '文字阅读' } : undefined,
		hasPublicTranscription && hasPublicOriginal ? { value: 'compare', label: '原件对照' } : undefined,
		hasPublicOriginal ? { value: 'original', label: '只看原件' } : undefined,
	].filter(Boolean);
	const compactFacts = (facts) => facts.filter((fact) => pvHasText(fact.value));
	const joinText = (value) => (value ?? []).filter(pvHasText).join('、');
	const archiveFilterHref = (name, value) => publicPreviewUrl(`/archive/?${name}=${encodeURIComponent(value)}`);
	const recordUrl = publicPreviewUrl(`/archive/${encodeURIComponent(view.id || '')}/`);
	const placeLinkLevels = ['city', 'district', 'street_town', 'specific_place', 'province', 'country'];
	const preferredPlace = placeLinkLevels
		.map((field) => record.core[field]?.trim())
		.find((value) => value && !value.includes('未知'));
	const preferredPlaceFilter = preferredPlace
		? view.placeFilters.find((place) => place === preferredPlace)
			?? view.placeFilters.find((place) => pvNormalizePlaceLabel(place) === pvNormalizePlaceLabel(preferredPlace))
		: undefined;
	const basicFacts = compactFacts([
		{ label: '类型', value: view.typeLabel, href: currentCategorySlug ? archiveFilterHref('category', currentCategorySlug) : '' },
		{ label: '年代', value: view.dateDisplay, href: view.decade ? archiveFilterHref('decade', view.decade) : '' },
		{ label: '地点', value: view.placeDisplay, href: preferredPlaceFilter ? archiveFilterHref('place', preferredPlaceFilter) : '' },
		{ label: '人物', value: joinText(record.core.people) },
	]);
	const codeStatusFact = (label, code) => {
		if (!code) return undefined;
		const entry = pvCodeEntry(state, code);
		return { label, value: entry?.label ?? code, description: entry?.definition ?? '以当前档案记录为准。' };
	};
	const recordStatusFacts = [
		codeStatusFact('研究状态', record.core.research_status),
		codeStatusFact('证据等级', record.core.evidence_level),
		record.core.updated_date
			? { label: '最后更新', value: pvFormatDisplayDate(record.core.updated_date), description: '公开档案最近一次修改的日期。' }
			: undefined,
	].filter(Boolean);
	const specificFacts = pvSpecificMetadataFacts(state, record);
	const displayCode = (code) => pvDisplayCode(state, code);
	const researchManagementFacts = compactFacts([
		{ label: '永久编号', value: view.id },
		{ label: '收藏品编码', value: view.collectionCode },
		{ label: '对象类型', value: view.typeLabel, code: record.core.object_type },
		{ label: '获得方式', value: displayCode(record.core.acquisition_method) },
		{ label: '来源地点', value: record.core.source_place ?? '' },
		{ label: '研究状态', value: displayCode(record.core.research_status) },
		{ label: '证据等级', value: displayCode(record.core.evidence_level) },
		{ label: '数字化状态', value: displayCode(record.core.digitization_status) },
		{ label: '转录状态', value: displayCode(record.core.transcription_status) },
		{ label: '备份状态', value: displayCode(record.core.backup_status) },
		{ label: '保存等级', value: displayCode(record.core.condition_grade) },
		{ label: '隐私等级', value: displayCode(record.core.privacy_level) },
		{ label: '权利状态', value: displayCode(record.core.rights_status) },
		{ label: '利用状态', value: displayCode(record.core.use_status) },
		{ label: '档案状态', value: displayCode(record.core.record_status) },
		...specificFacts.map((fact) => ({ label: `专属信息 · ${fact.label}`, value: fact.value })),
	]);
	const galleryImages = view.images.map((src, index) => ({
		src,
		description: view.imageDescriptions[index],
		role: pvImageRole(view.imageDescriptions[index], index),
	}));
	const galleryItemsJson = escapeHtml(JSON.stringify(galleryImages));
	const revisionNote = record.public_view?.revision_note?.trim() ?? '';
	const hasNarrativeContent = (!isLetter && hasPublicTranscription) || pvHasText(record.core.provenance_notes);
	const usagePolicy = pvPublicUsagePolicy(state, record.core.rights_status);
	const downloadableImages = usagePolicy.canDownloadPublicationCopy
		? view.images.map((source, index) => ({
			source,
			description: view.imageDescriptions[index],
			filename: `${view.id || 'draft'}-${String(index + 1).padStart(2, '0')}.jpg`,
		}))
		: [];
	const relatedRecords = state.records
		.filter(pvIsPublished)
		.filter((candidate) => candidate.core.item_id !== view.id)
		.map((candidate) => {
			const candidateView = pvCreateRecordView(state, candidate, { getDecade });
			const sharedTags = candidateView.tags.filter((tag) => view.tags.includes(tag));
			const sharedPlaces = candidateView.placeFilters.filter((place) => view.placeFilters.includes(place));
			const sameDecade = Boolean(view.decade && candidateView.decade === view.decade);
			const sameCategory = Boolean(currentCategorySlug && pvCategorySlug(categories, candidateView.objectType) === currentCategorySlug);
			const reasons = [
				sharedTags.length ? `共同线索：${sharedTags.slice(0, 2).join('、')}` : '',
				sharedPlaces.length ? `关联地点：${sharedPlaces.slice(0, 2).join('、')}` : '',
				sameDecade ? `同属${view.decade}年代` : '',
				sameCategory ? `同属${currentCategoryLabel || '相近类型'}` : '',
			].filter(Boolean);
			const score = sharedTags.length * 4 + sharedPlaces.length * 3 + Number(sameDecade) * 2
				+ Number(sameCategory) * 2 + Number(candidateView.objectType !== view.objectType) * 0.25;
			return { view: candidateView, score, reason: reasons[0] ?? '', cover: recordImages(candidate)[0]?.previewUrl ?? '' };
		})
		.filter((entry) => entry.score > 0 && entry.reason)
		.sort((left, right) => right.score - left.score || left.view.title.localeCompare(right.view.title, 'zh-CN'))
		.slice(0, 3);

	const galleryMarkup = galleryImages.length ? `
		<div class="record-gallery" data-record-gallery data-gallery-index="0"
			data-gallery-items="${galleryItemsJson}" aria-label="档案图片">
			<figure class="record-image">
				<button class="record-image-open" type="button" data-gallery-open aria-label="放大查看：${escapeHtml(galleryImages[0].description)}">
					<img data-gallery-main src="${escapeHtml(galleryImages[0].src)}" alt="${escapeHtml(galleryImages[0].description)}" />
					<span class="record-image-hint">放大查看</span>
				</button>
				<figcaption>
					<span class="record-image-caption"><strong data-gallery-role>${escapeHtml(galleryImages[0].role)}</strong><span data-gallery-caption>${escapeHtml(galleryImages[0].description)}</span></span>
					<small data-gallery-counter>第 1 张，共 ${galleryImages.length} 张</small>
				</figcaption>
			</figure>
			${galleryImages.length > 1 ? `
			<div class="record-gallery-controls" aria-label="切换当前档案图片">
				<button class="gallery-step gallery-step-previous" type="button" data-gallery-previous-inline><span aria-hidden="true">←</span> 上一张</button>
				<span>点击主图可进入大图查看</span>
				<button class="gallery-step gallery-step-next" type="button" data-gallery-next-inline>下一张 <span aria-hidden="true">→</span></button>
			</div>
			<div class="record-thumbnails" aria-label="切换档案图片">
				${galleryImages.map((image, index) => `
				<button type="button" aria-label="查看第 ${index + 1} 张图片：${escapeHtml(image.description)}" aria-current="${index === 0 ? 'true' : 'false'}" data-gallery-thumbnail data-gallery-index="${index + 1}">
					<img src="${escapeHtml(image.src)}" alt="" loading="lazy" /><span>${escapeHtml(image.role)}</span>
				</button>`).join('')}
			</div>` : ''}
			<dialog class="record-lightbox" data-gallery-lightbox aria-label="放大查看档案图片">
				<div class="lightbox-shell">
					<button class="lightbox-close" type="button" data-gallery-close aria-label="关闭放大图片">关闭 ×</button>
					${galleryImages.length > 1 ? '<button class="lightbox-previous" type="button" data-gallery-previous aria-label="查看上一张图片"><span aria-hidden="true">←</span><small>上一张</small></button>' : ''}
					<figure class="lightbox-figure">
						<img data-lightbox-main src="${escapeHtml(galleryImages[0].src)}" alt="${escapeHtml(galleryImages[0].description)}" />
						<figcaption>
							<span class="lightbox-caption-copy"><strong data-lightbox-role>${escapeHtml(galleryImages[0].role)}</strong><span data-lightbox-caption>${escapeHtml(galleryImages[0].description)}</span></span>
							<small data-lightbox-counter>第 1 张，共 ${galleryImages.length} 张</small>
						</figcaption>
					</figure>
					${galleryImages.length > 1 ? '<button class="lightbox-next" type="button" data-gallery-next aria-label="查看下一张图片"><span aria-hidden="true">→</span><small>下一张</small></button>' : ''}
				</div>
			</dialog>
		</div>` : '';

	const letterHeader = isLetter ? `
		<header class="letter-reading-header">
			<div><h2>信件阅读</h2></div>
			${letterReadingModes.length > 1 ? `
			<div class="letter-reading-modes" role="group" aria-label="选择信件查看方式">
				${letterReadingModes.map((mode) => `<button type="button" data-letter-mode-select="${escapeHtml(mode.value)}" aria-pressed="${String(mode.value === initialLetterMode)}">${escapeHtml(mode.label)}</button>`).join('')}
			</div>` : ''}
			<p class="letter-reading-introduction">${hasPublicTranscription
				? '请对照原件核对电子文字的内容、段落和换行。'
				: '这封信暂未提供电子文字，当前仅展示原件发布副本。'}</p>
		</header>` : '';
	const letterTranscription = isLetter && hasPublicTranscription ? `
		<article class="letter-transcription" aria-labelledby="letter-transcription-heading">
			<header>
				<div><h2 id="letter-transcription-heading">电子文字</h2></div>
				${record.core.transcription_status && record.core.transcription_status !== 'TX0' ? `<span>${escapeHtml(pvCodeLabel(state, record.core.transcription_status))}</span>` : ''}
			</header>
			<div class="letter-transcription-text">${escapeHtml(view.transcription)}</div>
			<footer><span>〔不清〕表示原件难以辨认</span><span>□ 表示原件文字缺失</span></footer>
		</article>` : '';

	const pageMarkup = `
	<article class="record-page">
		<nav class="record-breadcrumb" aria-label="面包屑（预览示意，正式页面可点击）">
			<span class="breadcrumb-link">首页</span><span class="breadcrumb-sep" aria-hidden="true">/</span>
			<span class="breadcrumb-link">档案</span>
			${currentCategoryLabel ? `<span class="breadcrumb-sep" aria-hidden="true">/</span><span class="breadcrumb-link">${escapeHtml(currentCategoryLabel)}</span>` : ''}
			<span class="breadcrumb-sep" aria-hidden="true">/</span>
			<span class="breadcrumb-current">${escapeHtml(view.title || '未命名藏品')}</span>
		</nav>
		<span class="back-link ui-text-link">← 返回档案</span>
		${changeReviewMarkup}
		<header class="record-heading">
			<p class="section-mark">${escapeHtml(view.typeLabel)}</p>
			<h1>${escapeHtml(view.title || '未命名藏品')}</h1>
			${pvHasText(view.description) ? `<p class="record-lead">${escapeHtml(view.description)}</p>` : ''}
		</header>
		<div class="record-sheet ${isLetter ? 'record-sheet--letter' : ''}" ${isLetter ? `data-letter-reader="true" data-letter-mode="${escapeHtml(initialLetterMode)}"` : ''}>
			${letterHeader}
			${letterTranscription}
			${galleryMarkup}
			<section class="record-basic-information" aria-labelledby="preview-basic-heading">
				<h2 class="facts-heading" id="preview-basic-heading">基本信息</h2>
				<dl class="record-facts">
					${basicFacts.map((fact) => `<div><dt>${escapeHtml(fact.label)}</dt><dd>${fact.href
						? `<a class="fact-filter-link" href="${escapeHtml(fact.href)}" target="_blank" rel="noopener">${escapeHtml(fact.value)}<small>查看相关档案 →</small></a>`
						: escapeHtml(fact.value)}</dd></div>`).join('')}
				</dl>
			</section>
		</div>
		${recordStatusFacts.length ? `
		<aside class="record-status" aria-labelledby="preview-status-heading">
			<div class="record-status-heading"><div><h2 id="preview-status-heading">资料状态</h2></div>
				<a href="${escapeHtml(publicPreviewUrl('/about/#research'))}" target="_blank" rel="noopener">了解整理与判断方式 →</a></div>
			<dl>${recordStatusFacts.map((fact) => `<div><dt>${escapeHtml(fact.label)}</dt><dd>${escapeHtml(fact.value)}<small>${escapeHtml(fact.description)}</small></dd></div>`).join('')}</dl>
			${pvHasText(revisionNote) ? `<div class="record-revision-note"><strong>最近修订</strong><p>${escapeHtml(revisionNote)}</p></div>` : ''}
		</aside>` : ''}
		<div class="record-notes">
			${hasNarrativeContent ? `
			<section class="record-section" aria-labelledby="preview-description-heading">
				<h2 id="preview-description-heading">${isLetter ? '流传与来源' : '故事与原文'}</h2>
				<div class="section-content">
					${pvHasText(record.core.provenance_notes) ? `<div class="subsection"><h3>流传线索</h3><p>${escapeHtml(record.core.provenance_notes)}</p></div>` : ''}
					${!isLetter && hasPublicTranscription ? `<div class="subsection"><h3>原文 / 转录</h3><p class="transcription">${escapeHtml(view.transcription)}</p></div>` : ''}
				</div>
			</section>` : ''}
			${view.tags.length ? `
			<section class="record-section" aria-labelledby="preview-tags-heading">
				<h2 id="preview-tags-heading">标签</h2>
				<div class="section-content"><ul class="record-tags">
					${view.tags.map((tag) => `<li><a href="${escapeHtml(archiveFilterHref('tag', tag))}" target="_blank" rel="noopener">${escapeHtml(tag)}</a></li>`).join('')}
				</ul></div>
			</section>` : ''}
			${specificFacts.length ? `
			<section class="record-section" aria-labelledby="preview-specific-heading">
				<h2 id="preview-specific-heading">藏品细节</h2>
				<dl class="section-facts">${specificFacts.map((fact) => `<div><dt>${escapeHtml(fact.label)}</dt><dd>${escapeHtml(fact.value)}</dd></div>`).join('')}</dl>
			</section>` : ''}
			${researchManagementFacts.length ? `
			<details class="management-information">
				<summary><span>更多信息</span><small>研究用元数据 · ${researchManagementFacts.length} 项 · 包含编号与技术代码</small></summary>
				<dl class="section-facts">${researchManagementFacts.map((fact) => `<div><dt>${escapeHtml(fact.label)}${fact.code ? `<small>${escapeHtml(fact.code)}</small>` : ''}</dt><dd>${escapeHtml(fact.value)}</dd></div>`).join('')}</dl>
			</details>` : ''}
		</div>
		${relatedRecords.length ? `
		<section class="record-related" aria-labelledby="preview-related-heading">
			<div class="record-related-heading"><h2 id="preview-related-heading">沿着线索继续看</h2><span>根据共同标签、地点、年代或分类自动关联。</span></div>
			<div class="record-related-grid">${relatedRecords.map((entry) => `
				<a href="${escapeHtml(publicPreviewUrl(`/archive/${encodeURIComponent(entry.view.id)}/`))}" target="_blank" rel="noopener">
					<figure>${entry.cover ? `<img src="${escapeHtml(entry.cover)}" alt="${escapeHtml(entry.view.imageDescriptions[0] ?? '')}" loading="lazy" />` : ''}</figure>
					<div><small>${escapeHtml(entry.reason)}</small><strong>${escapeHtml(entry.view.title)}</strong><span>${escapeHtml(entry.view.typeLabel)} · ${escapeHtml(entry.view.dateDisplay)}</span></div>
				</a>`).join('')}
			</div>
		</section>` : ''}
		<section class="record-usage" aria-labelledby="preview-usage-heading">
			<div class="record-usage-heading"><h2 id="preview-usage-heading">使用与下载</h2></div>
			<div class="record-usage-content">
				<div class="record-usage-summary">
					<span>权利状态 · ${escapeHtml(usagePolicy.statusLabel)}</span>
					<strong>${escapeHtml(usagePolicy.title)}</strong>
					<p>${escapeHtml(usagePolicy.description)}</p>
					<small>${escapeHtml(usagePolicy.attribution)}</small>
				</div>
				${downloadableImages.length ? `
				<div class="record-downloads" aria-label="可下载的网页发布副本">
					${downloadableImages.map((image, index) => `<a class="ui-action ui-action--primary" href="${escapeHtml(image.source)}" download="${escapeHtml(image.filename)}">下载发布副本 ${downloadableImages.length > 1 ? index + 1 : ''}<small>${escapeHtml(image.description)}</small></a>`).join('')}
					<p>下载内容是网站使用的压缩发布副本，不是原始扫描件或档案主文件。</p>
				</div>` : ''}
			</div>
		</section>
		<section class="record-citation" aria-labelledby="preview-citation-heading" data-record-citation
			data-record-title="${escapeHtml(view.title || '未命名藏品')}" data-record-identifier="${escapeHtml(view.id || '尚未生成')}" data-record-url="${escapeHtml(recordUrl)}">
			<div class="record-citation-heading"><h2 id="preview-citation-heading">引用与分享</h2></div>
			<div class="record-citation-content">
				<p class="citation-preview">《${escapeHtml(view.title || '未命名藏品')}》（${escapeHtml(view.id || '尚未生成')}），老旧默片。复制时会自动补充当前页面地址和访问日期。</p>
				<div class="citation-actions">
					<button class="ui-action ui-action--secondary" type="button" data-copy-record-link>复制页面链接</button>
					<button class="ui-action ui-action--secondary" type="button" data-copy-record-citation>复制规范引用</button>
				</div>
				<p class="citation-feedback" role="status" aria-live="polite" data-citation-feedback></p>
			</div>
		</section>
		<p class="preview-neighbors-note">正式发布后，页面底部还会按同类已发布档案自动出现“上一件 / 下一件”导航；顺序由正式发布数据决定，不在预览中模拟。</p>
	</article>`;

	const mobile = isMobileLayout();
	return `<div class="preview-shell">
	<div class="preview-main">
		<div class="preview-toolbar">
			<div class="preview-toolbar-copy"><strong>发布前预览</strong>
				<span>核对访客将看到的文字、图片和顺序。预览不会公开草稿。</span></div>
			<div class="preview-viewport-toggle" role="group" aria-label="切换预览设备">
				<button type="button" data-preview-viewport="desktop" aria-pressed="${!mobile}">电脑</button>
				<button type="button" data-preview-viewport="mobile" aria-pressed="${mobile}">手机</button>
			</div>
		</div>
		<div class="preview-viewport ${mobile ? 'is-mobile' : 'is-desktop'}" data-preview-viewport-shell>
			<div class="preview-frame pv-site">${pageMarkup}</div>
		</div>
	</div>
	<aside class="check-panel"><h4>发布前缺失项</h4>
		<p>点击一项可回到相应位置处理。预览不会把草稿公开。</p>
		${issues.length ? `<ul class="issue-list">${issues.map((issue) => `<li><button class="issue-button" data-issue-tab="${escapeHtml(issue.tab)}" data-issue-field="${escapeHtml(issue.field ?? '')}" type="button">${escapeHtml(issue.message)}</button></li>`).join('')}</ul>`
			: `<div class="check-complete">${currentVersionPublished() ? '当前档案已发布。' : '字段、图片与隐私检查均已通过，可以正式发布。'}</div>`}
		${renderContentQualityPanel(qualityWarnings)}
	</aside></div>`;
};

// 预览内的画廊交互：与正式页面同一套切换逻辑（缩略图、上一张／下一张、灯箱）。
export const previewGallerySelect = (gallery, index) => {
	const items = JSON.parse(gallery.dataset.galleryItems ?? '[]');
	if (!items.length) return;
	const active = ((index % items.length) + items.length) % items.length;
	gallery.dataset.galleryIndex = String(active);
	const item = items[active];
	const counterText = `第 ${active + 1} 张，共 ${items.length} 张`;
	const mainImage = gallery.querySelector('[data-gallery-main]');
	if (mainImage) { mainImage.src = item.src; mainImage.alt = item.description; }
	const openButton = gallery.querySelector('[data-gallery-open]');
	openButton?.setAttribute('aria-label', `放大查看：${item.description}`);
	const caption = gallery.querySelector('[data-gallery-caption]');
	if (caption) caption.textContent = item.description;
	const role = gallery.querySelector('[data-gallery-role]');
	if (role) role.textContent = item.role;
	const counter = gallery.querySelector('[data-gallery-counter]');
	if (counter) counter.textContent = counterText;
	const lightboxImage = gallery.querySelector('[data-lightbox-main]');
	if (lightboxImage) { lightboxImage.src = item.src; lightboxImage.alt = item.description; }
	const lightboxCaption = gallery.querySelector('[data-lightbox-caption]');
	if (lightboxCaption) lightboxCaption.textContent = item.description;
	const lightboxRole = gallery.querySelector('[data-lightbox-role]');
	if (lightboxRole) lightboxRole.textContent = item.role;
	const lightboxCounter = gallery.querySelector('[data-lightbox-counter]');
	if (lightboxCounter) lightboxCounter.textContent = counterText;
	gallery.querySelectorAll('[data-gallery-thumbnail]').forEach((button, thumbnailIndex) =>
		button.setAttribute('aria-current', String(thumbnailIndex === active)));
};
