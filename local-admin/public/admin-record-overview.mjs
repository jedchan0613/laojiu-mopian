// 档案速览、编码生成逻辑拆解、只读结构化摘要及多语种译文维护视图模块
// 保持零外部依赖与纯浏览器原生 ES Module，状态与动作回调由 app.js 注入。

export const renderCollectionCodeLogic = ({
	state,
	escapeHtml,
	getCollectionCodeBreakdown,
	toCollectionTextToken,
}) => {
	const breakdown = getCollectionCodeBreakdown();
	const objectType = state.current?.core?.object_type ?? '';
	const dateDisplay = state.current?.core?.date_display ?? '';
	const dateDisplayToken = toCollectionTextToken(dateDisplay);
	const objectTypeOption = (state.dictionary.get('object_type') ?? [])
		.find((option) => option.code === objectType);
	const objectTypeDetail = `<li>
		<div class="code-dimension-heading"><strong>藏品大类 · 正式对象类型</strong>
		<code>${escapeHtml(objectTypeOption ? objectType : '待填写')}</code></div>
		<ul><li><span>资料类型 <small>object_type · object_type</small></span>
			<strong>${objectTypeOption ? `${escapeHtml(objectTypeOption.label)}（${escapeHtml(objectType)}）` : '待填写'}</strong></li></ul>
	</li>`;
	const dateDisplayDetail = `<li>
		<div class="code-dimension-heading"><strong>显示年代 · 基本信息</strong>
		<code>${escapeHtml(dateDisplayToken || '待填写')}</code></div>
		<ul><li><span>显示年代 <small>date_display · 规范化文字</small></span>
			<strong>${dateDisplayToken ? `${escapeHtml(dateDisplay)} → ${escapeHtml(dateDisplayToken)}` : '待填写'}</strong></li></ul>
	</li>`;
	return `<details class="code-logic-details"><summary><span>编码生成逻辑</span><small>${breakdown.length + 2} 个组成项 · 点击查看</small></summary>
		<div class="code-logic-content"><div class="code-logic-intro">
		<p>收藏品编码按“类型、显示年代、必填属性”依次生成；系统会自动整理分隔符并缩短属性代码。编码不包含永久编号，也不需要手工填写。</p></div>
		<ol class="code-logic-list">${objectTypeDetail}${dateDisplayDetail}${breakdown.map((dimension) => `<li>
			<div class="code-dimension-heading"><strong>${escapeHtml(dimension.dimensionName)}</strong>
			<code>${escapeHtml(dimension.segment || '待填写')}</code></div>
			<ul>${dimension.fields.map((field) => `<li><span>${escapeHtml(field.fieldName)}</span>
				<strong>${field.selections.length ? field.selections.map((selection) =>
					`${escapeHtml(selection.label)}（${escapeHtml(selection.code)} → ${escapeHtml(selection.shortCode)}）`).join('、') : '待填写'}</strong></li>`).join('')}</ul>
		</li>`).join('')}</ol>${breakdown.length ? '' : '<p class="code-logic-empty">当前对象类型没有专属编码维度，因此收藏品编码由大类代码和显示年代组成。</p>'}</div></details>`;
};

export const renderQueryDetails = (record, {
	escapeHtml,
	queryCodeLabel,
	humanFieldLabel,
	queryStatusLabel,
	queryStructureLabel,
}) => {
	if (!record) return `<aside class="query-detail"><div class="empty-state">当前条件下没有可查看的档案。</div></aside>`;
	const detailRows = [
		['永久编号', record.item_id], ['收藏品编码', record.collection_code], ['批次编号', record.batch_id],
		['类型', `${record.category_label} · ${record.object_type_label}（${record.object_type}）`],
		['年代', record.date_display], ['地点', record.place_summary], ['人物', record.people?.join('、')],
		['机构', record.organizations?.join('、')], ['来源', [record.source_name, record.source_place].filter(Boolean).join(' · ')],
		['研究状态', queryCodeLabel('research_status', record.research_status)],
		['证据等级', queryCodeLabel('evidence_level', record.evidence_level)],
		['权利状态', queryCodeLabel('rights_status', record.rights_status)],
		['隐私等级', queryCodeLabel('privacy', record.privacy_level)],
	].filter(([, value]) => value);
	const specificRows = (record.specific_summary ?? []).map((entry) => {
		const value = Array.isArray(entry.value) ? entry.value.join('、') : entry.value;
		return `<div><dt>${escapeHtml(humanFieldLabel(entry.field_code))}</dt><dd>${escapeHtml(value)}</dd></div>`;
	}).join('');
	const imageRows = record.images.length ? record.images.map((image, index) => `<li>
		<div><strong>第 ${index + 1} 张 · ${escapeHtml(image.filename)}</strong><span>${escapeHtml(image.description || '图片说明待补')}</span></div>
		<small class="query-status is-${image.responsive_status}">${image.responsive_status === 'complete' ? '网页尺寸齐全' : '网页尺寸待补'}</small>
	</li>`).join('') : '<li class="is-empty">没有登记发布图片。</li>';
	return `<aside class="query-detail" aria-labelledby="query-detail-title">
		<div class="query-detail-heading"><div><h3 id="query-detail-title">${escapeHtml(record.title)}</h3><span>${escapeHtml(queryStatusLabel(record))} · 最近更新 ${escapeHtml(record.updated_date || '未知')}</span></div>
		<div class="query-detail-actions"><button class="quiet-button" data-query-action="copy-id" data-query-id="${escapeHtml(record.item_id)}" type="button">复制永久编号</button></div></div>
		<dl class="query-detail-list">${detailRows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>
		${specificRows ? `<details class="query-detail-section"><summary>对象专属摘要 · ${(record.specific_summary ?? []).length} 项</summary><dl class="query-detail-list">${specificRows}</dl></details>` : ''}
		<details class="query-detail-section" open><summary>图片结构 · ${record.publication_image_count} 张</summary><p>${record.description_complete_count}/${record.publication_image_count} 张已填写说明 · ${queryStructureLabel(record.publication_structure_status)}</p><ul class="query-image-structure">${imageRows}</ul></details>
	</aside>`;
};

export const renderRecordReference = ({
	state,
	escapeHtml,
	queryCodeLabel,
	humanFieldLabel,
	queryStatusLabel,
	queryStructureLabel,
}) => {
	if (state.query.loading) return '<p role="status">正在读取资料与图片结构…</p>';
	if (state.query.error) return `<p role="status">${escapeHtml(state.query.error)}</p><button class="quiet-button" data-query-action="refresh" type="button">重新读取</button>`;
	const record = state.query.records.find((entry) => entry.item_id === state.activeId);
	return state.query.loaded
		? renderQueryDetails(record, { escapeHtml, queryCodeLabel, humanFieldLabel, queryStatusLabel, queryStructureLabel })
		: '<p>展开后读取资料与图片结构，不会修改档案。</p>';
};

// 维护任务分三层，对应维护概览的三个分组：
//   urgent  需要立即处理：发布检查失败、图片缺失等会阻止正式发布的问题；
//   fill    现在可以补齐：公开简介、图片说明、备份与复核登记等可以直接填写的内容；
//   longterm 长期研究事项：年代待考、来源待核验等，无法考证是档案工作的正常状态，用于持续跟踪。
// 每条任务都带上 tab 和 field，点击后可直接定位到对应字段。
export const maintenanceTasksForRecord = (record, { recordIsWithdrawn, pvDisplayCode, today }) => {
	if (recordIsWithdrawn(record)) return [];
	const tasks = [];
	const add = (code, tier, label, tab = 'basic', field = '') => tasks.push({ code, tier, label, tab, field });
	for (const issue of (record._admin?.issues ?? []).filter((candidate) => candidate.code !== 'privacy_confirmation')) {
		add(issue.code, 'urgent', issue.message, issue.tab ?? 'basic', issue.field ?? '');
	}
	const publicationPaths = Array.isArray(record.core.publication_file_path) ? record.core.publication_file_path : [];
	const descriptions = Array.isArray(record.public_view?.image_descriptions) ? record.public_view.image_descriptions : [];
	const missingImageDescriptions = publicationPaths.filter((_, index) => !descriptions[index]?.trim()).length;
	if (!record.public_view?.description?.trim()) add('public_description', 'fill', '公开简介还没有填写', 'basic', 'description');
	if (missingImageDescriptions) add('image_descriptions', 'fill', `${missingImageDescriptions} 张图片说明待补`, 'images');
	const backupStatus = record.core.backup_status?.trim();
	if (!backupStatus) {
		add('backup_status_unregistered', 'fill', '备份状态尚未登记，需核实', 'basic', 'backup_status');
	} else if (backupStatus !== 'BU3') {
		add('backup_status', 'longterm', `备份未达到 3-2-1（当前：${pvDisplayCode(backupStatus)}）`, 'basic', 'backup_status');
	}
	const reviewDate = record.core.review_date?.trim();
	if (!reviewDate) add('review_date', 'fill', '尚未安排下次复核', 'basic', 'review_date');
	else if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewDate)) add('review_date_format', 'fill', '复核日期格式需要检查', 'basic', 'review_date');
	else if (reviewDate <= today()) add('review_date_due', 'fill', `复核日期已到（${reviewDate}），请安排重新复核`, 'basic', 'review_date');
	if (record.core.research_status !== 'R4') {
		add('research_status', 'longterm', `研究尚未完成（当前：${pvDisplayCode(record.core.research_status) || '未填写'}）`, 'basic', 'research_status');
	}
	if (!record.core.evidence_level || record.core.evidence_level === 'D') {
		add('evidence_level', 'longterm', '证据等级待明确（年代、来源等待考）', 'basic', 'evidence_level');
	}
	if (!record.core.rights_status || record.core.rights_status === 'UNK') {
		add('rights_status', 'longterm', '权利状态待核验', 'basic', 'rights_status');
	}
	return tasks;
};

export const renderRecordOverview = (record, {
	state,
	escapeHtml,
	sortedRecords,
	filteredRecords,
	recordImages,
	recordIsWithdrawn,
	pvDisplayCode,
	today,
	queryCodeLabel,
	displayedImageDescription,
	recordStatusTone,
	statusLabel,
	publicPreviewUrl,
	humanFieldLabel,
	queryStatusLabel,
	queryStructureLabel,
}) => {
	if (!record) {
		const hasVisibleRecords = sortedRecords(filteredRecords()).length > 0;
		return `<section class="record-overview-empty">
		<div class="record-overview-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 7h18v13H3zM2 4h20v3H2zM9 11h6" /></svg></div>
		<h3>${hasVisibleRecords ? '尚未选择档案' : '当前列表中没有档案'}</h3>
		<p>${hasVisibleRecords ? '从档案列表中选择一件，查看图片和资料。' : '可以放宽搜索或筛选条件，也可以新建档案。'}</p>
		${hasVisibleRecords ? '' : '<button class="publish-button" data-record-overview-action="new" type="button">新建档案</button>'}
	</section>`;
	}
	const images = recordImages(record);
	const firstImage = images[0];
	const tasks = maintenanceTasksForRecord(record, { recordIsWithdrawn, pvDisplayCode, today });
	const urgentCount = tasks.filter((task) => task.tier === 'urgent').length;
	const fillCount = tasks.filter((task) => task.tier === 'fill').length;
	const isReadonly = recordIsWithdrawn(record);
	const typeLabel = queryCodeLabel('object_type', record.core.object_type);
	const itemId = record.core.item_id;
	const hasPublicPage = Boolean(itemId && record._admin?.hasOfficial && record._admin?.officialRecordStatus === 'ACT');
	const detailRows = [
		['永久编号', itemId],
		['收藏编码', record.core.collection_code || '保存后自动生成'],
		['藏品类型', `${typeLabel}（${record.core.object_type || '未定'}）`],
		['显示年代', record.core.date_display || '年代未知'],
		['来源', [record.core.source_name, record.core.source_place].filter(Boolean).join(' · ') || '尚未填写'],
		['隐私等级', queryCodeLabel('privacy', record.core.privacy_level)],
		['权利状态', queryCodeLabel('rights_status', record.core.rights_status)],
		['最后更新', record.core.updated_date || record.core.created_date || '尚未记录'],
	];
	const taskMarkup = tasks.length ? tasks.slice(0, 4).map((task) => `<button class="record-overview-task is-${escapeHtml(task.tier)}" data-record-overview-action="task" data-target-tab="${escapeHtml(task.tab)}" data-target-field="${escapeHtml(task.field ?? '')}" type="button">
		<span>${escapeHtml(task.label)}</span><small>前往处理 →</small>
	</button>`).join('') : '<div class="record-overview-clear"><strong>当前没有待处理项目</strong><span>仍需在正式发布前完成人工隐私确认。</span></div>';
	const imageMarkup = firstImage
		? `<img src="${escapeHtml(firstImage.previewUrl)}" alt="${escapeHtml(displayedImageDescription(record, firstImage, 0, images.length))}" />`
		: '<div class="record-overview-image-empty"><span>暂无发布图片</span><small>进入编辑后可以添加经过筛选的发布副本</small></div>';
	return `<div class="record-overview">
		<section class="record-overview-hero">
			<div class="record-overview-media">${imageMarkup}${images.length > 1 ? `<span class="record-overview-image-count">共 ${images.length} 张</span>` : ''}</div>
			<div class="record-overview-intro">
				<div class="record-overview-heading"><span class="record-status-chip is-${recordStatusTone(record)}">${escapeHtml(statusLabel(record))}</span><small>${escapeHtml(itemId)}</small></div>
				<h3>${escapeHtml(record.core.title || '未命名藏品')}</h3>
				<p>${escapeHtml(record.public_view?.description || '这条档案还没有填写公开简介。进入编辑后可继续补充。')}</p>
				<div class="record-overview-actions">
					${isReadonly
						? `<button class="publish-button" data-record-overview-action="restore" type="button" ${record._admin?.canRestoreWithdrawn ? '' : 'disabled'}>恢复为草稿</button>`
						: '<button class="publish-button mobile-only" data-record-overview-action="quick" type="button">快捷编辑</button><button class="quiet-button record-overview-primary-edit" data-record-overview-action="edit" type="button">完整编辑</button><button class="quiet-button" data-record-overview-action="preview" type="button">发布前预览</button>'}
					${hasPublicPage ? `<a class="quiet-button" href="${escapeHtml(publicPreviewUrl(`/archive/${encodeURIComponent(itemId)}/`))}">查看公开档案</a>` : ''}
				</div>
				${record._admin?.hasDraft ? '<p class="draft-version-note">正在查看草稿 · 这些修改尚未发布</p>' : ''}
				${isReadonly && !record._admin?.canRestoreWithdrawn ? `<p class="record-overview-readonly-note">${escapeHtml(record._admin?.restoreWithdrawnReason || '这条撤销记录继续作为只读追溯记录保留。')}</p>` : ''}
			</div>
		</section>
		<div class="record-overview-grid">
			<section class="record-overview-card"><div class="record-overview-card-heading"><div><span>基本资料</span><h4>档案摘要</h4></div><button class="text-button" data-record-overview-action="edit" type="button" ${isReadonly ? 'hidden' : ''}>编辑资料</button></div>
				<dl class="record-overview-details">${detailRows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>
			</section>
			<section class="record-overview-card"><div class="record-overview-card-heading"><div><span>质量提醒</span><h4>${tasks.length ? `${tasks.length} 项需要留意` : '状态良好'}</h4></div>${tasks.length ? `<small>${urgentCount ? `${urgentCount} 项会阻止发布` : `${fillCount} 项可以补齐`}</small>` : ''}</div>
				<div class="record-overview-tasks">${taskMarkup}${tasks.length > 4 ? `<button class="record-overview-more" data-record-overview-action="edit" type="button">查看另外 ${tasks.length - 4} 项</button>` : ''}</div>
			</section>
		</div>
		<details class="record-reference" data-record-reference ${state.recordReferenceOpen ? 'open' : ''}>
			<summary>资料与图片结构 <small>只读速览</small></summary>
			<div data-record-reference-body>${renderRecordReference({ state, escapeHtml, queryCodeLabel, humanFieldLabel, queryStatusLabel, queryStructureLabel })}</div>
		</details>
	</div>`;
};

export const translationStateLabel = (value) => ({
	missing: '未翻译', draft: '草稿', review: '待审核', published: '已审核有效',
	partial: '部分需复核', stale: '需复核', invalid: '需修正', ineligible: '不能公开',
}[value] ?? '未翻译');

export const translationFieldLabel = (key, { fieldLabelOverrides, commonDefinition, humanFieldLabel }) => {
	const field = key.split('.').at(-1);
	const labels = { title: '题名', description: '公开简介', date_display: '年代说明', tags: '检索标签',
		transcription: '原文译文', source_note: '来源说明', collector_note: '收藏者补充',
		image_descriptions: '图片说明', physical_location: '保管位置' };
	return labels[field] ?? fieldLabelOverrides[field] ?? commonDefinition(field)?.name ?? humanFieldLabel(field);
};

export const translationSourceDisplay = (value) => Array.isArray(value) ? value.join('\n') : String(value ?? '');

export const renderTranslationDraftPreview = ({
	state,
	escapeHtml,
	fieldLabelOverrides,
	commonDefinition,
	humanFieldLabel,
}) => {
	const { data, draft, previewLocale } = state.translation;
	if (!data || !draft) return '';
	const fields = previewLocale !== 'zh-CN' ? draft.fields : data.source.fields;
	const imageDescriptions = previewLocale !== 'zh-CN' ? draft.image_descriptions : data.source.image_descriptions;
	const title = fields['core.title'] || (previewLocale === 'th' ? 'ยังไม่มีคำแปลชื่อเรื่อง' : previewLocale === 'en' ? 'Translation not available' : '暂无题名');
	const description = fields['public_view.description'] || (previewLocale === 'th' ? 'ยังไม่มีคำแปลคำอธิบาย' : previewLocale === 'en' ? 'Description translation not available.' : '暂无简介');
	const itemId = data.item_id;
	const firstImage = Object.keys(data.source.image_descriptions ?? {})[0];
	const image = firstImage ? `<figure><img src="/api/image/${encodeURIComponent(itemId)}/${encodeURIComponent(firstImage.split('/').at(-1))}?variant=preview" alt="${escapeHtml(imageDescriptions[firstImage] || '')}" /><figcaption>${escapeHtml(imageDescriptions[firstImage] || (previewLocale === 'th' ? 'ยังไม่มีคำแปลคำบรรยายภาพ' : previewLocale === 'en' ? 'Image caption translation not available.' : '暂无图片说明'))}</figcaption></figure>` : '';
	return `<div class="translation-draft-preview" lang="${previewLocale}">
		<h3>${escapeHtml(title)}</h3><p class="record-id">${escapeHtml(itemId)}</p>${image}
		<p>${escapeHtml(fields['core.date_display'] || '')}</p><p>${escapeHtml(description)}</p>
		${Array.isArray(fields['public_view.tags']) ? `<p>${fields['public_view.tags'].map(escapeHtml).join(' · ')}</p>` : ''}
		${Object.entries(fields).filter(([key]) => !['core.title', 'core.date_display', 'public_view.description', 'public_view.tags'].includes(key)).map(([key, value]) => `<dl><dt>${escapeHtml(translationFieldLabel(key, { fieldLabelOverrides, commonDefinition, humanFieldLabel }))}</dt><dd>${escapeHtml(translationSourceDisplay(value))}</dd></dl>`).join('')}
	</div>`;
};

export const renderTranslationBody = ({
	state,
	escapeHtml,
	publicPreviewUrl,
	loadTranslation,
	fieldLabelOverrides,
	commonDefinition,
	humanFieldLabel,
}) => {
	if (state.isNew || !state.current?._admin?.hasOfficial || state.current?._admin?.officialRecordStatus !== 'ACT') {
		return '<div class="empty-state">请先按原有字段、图片和隐私流程发布中文档案，再维护它的译文内容。译文面板不会把中文草稿或私密字段带入公开网站。</div>';
	}
	const view = state.translation;
	if (view.error) return `<div class="empty-state"><p>${escapeHtml(view.error)}</p><button class="quiet-button" type="button" data-translation-action="reload">重新读取</button></div>`;
	if (!view.data) {
		if (!view.loading) void loadTranslation();
		return '<div class="empty-state">正在读取当前公开中文内容和译文版本…</div>';
	}
	const { data, draft } = view;
	const fieldEntries = Object.entries(data.source.fields ?? {});
	const imageEntries = Object.entries(data.source.image_descriptions ?? {});
	const stale = new Set([...data.stale_fields, ...data.stale_images.map((key) => `image:${key}`)]);
	const renderRow = ([key, value], isImage = false) => {
		const token = isImage ? `image:${key}` : key;
		const translation = isImage ? draft.image_descriptions[key] : draft.fields[key];
		const needsReview = stale.has(token);
		const label = isImage ? `图片说明 · ${key.split('/').at(-1)}` : translationFieldLabel(key, { fieldLabelOverrides, commonDefinition, humanFieldLabel });
		return `<section class="translation-row${needsReview ? ' needs-review' : ''}">
			<div class="translation-source"><strong>${escapeHtml(label)}</strong><span>当前公开中文原文</span><p>${escapeHtml(translationSourceDisplay(value))}</p></div>
			<div class="translation-control"><label>译文${Array.isArray(value) ? `（${value.length} 项，每行一项，顺序与原文一致）` : ''}
		<textarea lang="${view.locale ?? 'en'}" rows="${String(value).length > 160 ? '5' : '3'}" maxlength="${isImage ? '2000' : '100000'}" data-translation-field="${escapeHtml(key)}" data-translation-image="${isImage}" data-translation-array="${Array.isArray(value)}">${escapeHtml(translationSourceDisplay(translation))}</textarea></label>
			${needsReview ? `<label class="translation-reconfirm"><input type="checkbox" data-translation-confirm="${escapeHtml(token)}" ${view.confirmed.has(token) ? 'checked' : ''}/> 中文来源已变化；我已重新对照此项译文</label>` : ''}
			</div></section>`;
	};
	return `<div class="translation-panel">
		<section class="form-section"><h3>译文内容 · ${escapeHtml(translationStateLabel(data.state))}</h3>
		<p>这里只翻译当前已经公开的文字。编号、图片、日期数值、分类代码、隐私与下载权限仍由中文档案管理。</p>
		<p class="translation-state" role="status">${view.dirty ? '有未保存的译文修改' : data.has_draft ? '译文草稿已保存，网站继续使用上次已审核版本' : `网站译文状态：${translationStateLabel(data.published_state)}`}</p>
		${stale.size ? '<p class="field-error">标记项的中文来源已经变化。对应旧译文不会公开，请改译或逐项复核后保存。</p>' : ''}
		<div class="translation-actions"><button type="button" class="quiet-button" data-translation-action="save">保存译文草稿</button><button type="button" class="quiet-button" data-translation-action="review">保存并标记待审核</button><button type="button" class="quiet-button" data-translation-action="reload">刷新中文来源</button>
		<a class="quiet-button" href="${escapeHtml(publicPreviewUrl(`/archive/${encodeURIComponent(data.item_id)}/`))}" target="_blank" rel="noopener">查看中文页面</a><a class="quiet-button" href="${escapeHtml(publicPreviewUrl(`/${view.locale ?? 'en'}/archive/${encodeURIComponent(data.item_id)}/`))}" target="_blank" rel="noopener">查看已发布译文页面</a></div></section>
		${fieldEntries.map((entry) => renderRow(entry)).join('')}
		${imageEntries.map((entry) => renderRow(entry, true)).join('')}
		<section class="form-section"><h3>原文翻译说明</h3><label>涉及原文转录的译文内容属于 <select data-translation-kind><option value="none" ${draft.transcription_kind === 'none' ? 'selected' : ''}>未翻译原文</option><option value="full" ${draft.transcription_kind === 'full' ? 'selected' : ''}>完整译文</option><option value="summary" ${draft.transcription_kind === 'summary' ? 'selected' : ''}>译文摘要（不冒充全文）</option></select></label><p>原件图片和中文转录保留原始语言。“约”“待考”“推测”等不确定性必须保留，不能新增人物身份或未确认事实。</p></section>
		<details class="form-section"><summary>查看译文草稿预览</summary><p>预览仅供维护核对；未审核草稿不会进入网站。</p><div class="translation-actions"><button class="quiet-button" type="button" data-translation-preview="zh-CN">中文</button><button class="quiet-button" type="button" data-translation-preview="${view.locale ?? 'en'}">${view.locale === 'th' ? 'ไทย' : 'English'}</button><button class="quiet-button" type="button" data-translation-action="refresh-preview">刷新预览</button></div>${renderTranslationDraftPreview({ state, escapeHtml, fieldLabelOverrides, commonDefinition, humanFieldLabel })}</details>
		<section class="form-section"><h3>审核并发布译文</h3><label class="translation-reconfirm"><input type="checkbox" data-translation-publish-confirm/> 我已逐项对照公开原文，核对事实、不确定性、脱敏范围，并确认这些译文可以公开。</label><p>先保存草稿，再审核发布。系统仍须完成正式构建和安全发布，失败会恢复上次有效译文。</p><button type="button" class="publish-button" data-translation-action="publish">审核并发布译文</button></section>
	</div>`;
};
