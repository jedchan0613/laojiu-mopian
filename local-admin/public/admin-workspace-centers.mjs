// 管理工作台分区中心视图模块（草稿中心、历史与图片回收中心、维护概览、首页封面与精选配置）
// 保持零外部依赖与纯浏览器原生 ES Module，状态与动作回调由 app.js 注入。

export const renderDraftCenter = ({ state, escapeHtml, formatDateTime }) => {
	if (!state.drafts.length) return '<div class="empty-state">当前没有草稿。已发布内容和本地草稿仍然分开保存。</div>';
	return `<div class="center-grid">${state.drafts.map((draft) => `
		<article class="center-card"><div><h4>${escapeHtml(draft.title || '未命名藏品')}</h4>
		<p>${escapeHtml(draft.item_id)} · ${escapeHtml(draft.object_type)} · 保存于 ${escapeHtml(formatDateTime(draft.saved_at))}</p>
		<div class="issue-summary">${draft.issues.length
			? `<span class="issue-chip">发布前还需处理 ${draft.issues.length} 项</span>`
			: '<span class="issue-chip">字段与图片已齐，仍需人工完成隐私检查</span>'}
		${draft.pending_removed_count ? `<span class="issue-chip">待回收图片 ${draft.pending_removed_count} 张</span>` : ''}</div></div>
		<div class="center-actions"><button class="quiet-button" data-center-action="continue" data-item-id="${escapeHtml(draft.item_id)}" type="button">继续编辑</button></div>
		</article>`).join('')}</div>`;
};

export const renderRecycleCenter = ({ state, escapeHtml, formatDateTime }) => {
	if (!state.recycleBin.length) return '<div class="empty-state">图片回收区为空。这里不会永久删除图片。</div>';
	return `<div class="center-grid">${state.recycleBin.map((entry) => `
		<article class="center-card has-thumb"><img class="recycle-thumb" src="${escapeHtml(entry.preview_url)}" alt="回收图片预览" />
		<div><h4>${escapeHtml(entry.filename)}</h4><p>${escapeHtml(entry.item_id)} · 移入回收区于 ${escapeHtml(formatDateTime(entry.removed_at))}</p>
		<div class="issue-summary"><span class="issue-chip">恢复后只会生成草稿，不会直接公开</span></div></div>
		<div class="center-actions"><button class="quiet-button" data-center-action="restore-recycle" data-item-id="${escapeHtml(entry.item_id)}" data-entry-id="${escapeHtml(entry.entry_id)}" type="button">恢复到草稿</button></div>
		</article>`).join('')}</div>`;
};

export const renderHistoryCenter = ({ state, escapeHtml, formatDateTime }) => {
	if (!state.history.length) return '<div class="empty-state">当前还没有历史版本。下次更新已发布档案时，会先在本机保存发布前版本。</div>';
	const snapshotLabel = (kind) => ({
		'draft-before-history-restore': '恢复前草稿备份',
		'published-before-withdrawal': '撤销前发布版本',
		'withdrawn-before-reactivation': '重新启用前撤销记录',
	})[kind] ?? '发布前版本';
	return `<div class="center-grid">${state.history.map((entry) => `
		<article class="center-card"><div><h4>${escapeHtml(entry.title || entry.item_id)}</h4>
		<p>${escapeHtml(entry.item_id)} · ${escapeHtml(snapshotLabel(entry.snapshot_kind))} · ${escapeHtml(formatDateTime(entry.created_at))} · ${entry.images?.length ?? 0} 张图片</p>
		${entry.withdrawal_reason ? `<p class="history-reason">撤销原因：${escapeHtml(entry.withdrawal_reason)}</p>` : ''}
		<div class="issue-summary"><span class="issue-chip">${['published-before-withdrawal', 'withdrawn-before-reactivation'].includes(entry.snapshot_kind) ? '撤销追溯快照保持只读' : '恢复后先进入草稿，可再次检查'}</span></div></div>
		<div class="center-actions">${['published-before-withdrawal', 'withdrawn-before-reactivation'].includes(entry.snapshot_kind)
			? '<button class="quiet-button" type="button" disabled>仅供追溯</button>'
			: `<button class="quiet-button" data-center-action="restore-history" data-item-id="${escapeHtml(entry.item_id)}" data-entry-id="${escapeHtml(entry.entry_id)}" type="button">恢复为草稿</button>`}</div>
		</article>`).join('')}</div>`;
};

export const renderRecoveryCenter = (ctx) => {
	const { state } = ctx;
	return `<div class="recovery-workspace">
	<nav class="recovery-tabs" aria-label="历史与回收分区">
		<button type="button" data-recovery-tab="history" class="${state.recoveryTab === 'history' ? 'is-active' : ''}" aria-pressed="${state.recoveryTab === 'history'}">历史版本 <small>${state.history.length}</small></button>
		<button type="button" data-recovery-tab="recycle" class="${state.recoveryTab === 'recycle' ? 'is-active' : ''}" aria-pressed="${state.recoveryTab === 'recycle'}">图片回收区 <small>${state.recycleBin.length}</small></button>
	</nav>
	<section aria-label="${state.recoveryTab === 'history' ? '历史版本' : '图片回收区'}">
		${state.recoveryTab === 'history' ? renderHistoryCenter(ctx) : renderRecycleCenter(ctx)}
	</section>
</div>`;
};

export const getMaintenanceOverview = ({ state, recordIsWithdrawn, maintenanceTasksForRecord }) => {
	const activeRecords = state.records.filter((record) => !recordIsWithdrawn(record));
	const records = activeRecords.map((record) => ({ record, tasks: maintenanceTasksForRecord(record) }));
	const countTier = (tier) => records.reduce((total, entry) =>
		total + entry.tasks.filter((task) => task.tier === tier).length, 0);
	return {
		records,
		attentionRecords: records.filter((entry) => entry.tasks.length).length,
		urgentTasks: countTier('urgent'),
		fillTasks: countTier('fill'),
		longtermTasks: countTier('longterm'),
		withdrawnRecords: state.records.filter(recordIsWithdrawn).length,
	};
};

export const renderMaintenanceCenter = ({
	state,
	escapeHtml,
	formatDateTime,
	statusLabel,
	recordIsWithdrawn,
	maintenanceTasksForRecord,
}) => {
	const overview = getMaintenanceOverview({ state, recordIsWithdrawn, maintenanceTasksForRecord });
	const integrity = state.integrityReport;
	const integrityLoading = state.integrityLoading;
	const integrityPassed = integrity?.status === 'pass';
	const integrityFailures = integrity?.summary?.failures ?? 0;
	const integrityTone = !integrity ? '' : integrityPassed ? 'is-pass' : 'is-alert';
	const integrityHeadline = integrityLoading ? '检查中' : !integrity ? '待巡检' : integrityPassed ? '通过' : String(integrityFailures);
	const integritySubtext = !integrity ? '按需执行检查' : integrityPassed ? `${integrity.summary.checks} 项检查` : '项异常';
	const tierDefinitions = [
		{
			tier: 'urgent', title: '需要立即处理的问题',
			note: '图片缺失、发布检查失败等问题会阻止正式发布，请优先处理。',
			empty: '没有需要立即处理的问题。',
		},
		{
			tier: 'fill', title: '现在可以补齐的内容',
			note: '公开简介、图片说明、备份与复核登记等；点击一条即可直接定位到对应字段。',
			empty: '当前没有可以立即补齐的内容。',
		},
		{
			tier: 'longterm', title: '长期研究事项',
			note: '一张照片暂时无法考证，是档案工作的正常状态。这些事项用于持续跟踪，不需要立刻完成。',
			empty: '当前没有长期研究事项。',
		},
	];
	const renderTaskSection = ({ tier, title, note, empty }) => {
		const tierCards = overview.records.map(({ record, tasks }) => {
			const tierTasks = tasks.filter((task) => task.tier === tier);
			if (!tierTasks.length) return '';
			return `<article class="maintenance-record-card">
				<div class="maintenance-record-heading"><div><p>${escapeHtml(statusLabel(record))}</p><h4>${escapeHtml(record.core.title || '未命名藏品')}</h4>
				<small>${escapeHtml(record.core.item_id)}</small></div></div>
				<div class="maintenance-issue-list">${tierTasks.map((task) => `<button class="maintenance-issue is-${escapeHtml(tier)}" data-center-action="maintenance-open" data-item-id="${escapeHtml(record.core.item_id)}" data-target-tab="${escapeHtml(task.tab)}" data-target-field="${escapeHtml(task.field ?? '')}" type="button">${escapeHtml(task.label)}<small>定位到对应位置 →</small></button>`).join('')}</div>
			</article>`;
		}).filter(Boolean);
		const visibleCards = tierCards.slice(0, 6).join('');
		const extraCards = tierCards.length > 6
			? `<details class="maintenance-more"><summary>展开其余 ${tierCards.length - 6} 件待处理档案</summary><div class="maintenance-more-body">${tierCards.slice(6).join('')}</div></details>`
			: '';
		return `<section class="maintenance-section is-${escapeHtml(tier)}" aria-labelledby="maintenance-${escapeHtml(tier)}-heading">
			<div class="maintenance-section-heading"><div><h3 id="maintenance-${escapeHtml(tier)}-heading">${escapeHtml(title)}</h3><p>${escapeHtml(note)}</p></div>${tierCards.length ? `<small class="maintenance-section-count">涉及 ${tierCards.length} 件档案</small>` : ''}</div>
			${tierCards.length ? `${visibleCards}${extraCards}` : `<div class="empty-state">${escapeHtml(empty)}</div>`}
		</section>`;
	};
	const integrityIssues = integrityLoading
		? '<div class="loading-state"><div class="loading-line"></div><div class="loading-line short"></div></div>'
		: integrity?.issues?.length
		? `<ul class="integrity-issue-list">${integrity.issues.map((issue) => `<li><div><strong>${escapeHtml(issue.area)}</strong><span>${issue.item_id ? `${escapeHtml(issue.title || issue.item_id)} · ` : ''}${escapeHtml(issue.message)}</span></div>${issue.item_id ? `<button class="quiet-button" data-center-action="maintenance-open" data-item-id="${escapeHtml(issue.item_id)}" data-target-tab="images" type="button">查看档案</button>` : ''}</li>`).join('')}</ul>`
		: integrity
			? '<div class="integrity-complete"><strong>发布层结构完整</strong><span>正式 JSON、发布图片、响应式副本、构建页面和管理端隔离检查均通过。</span></div>'
			: '<div class="empty-state">完整性巡检已改为按需执行，因此打开管理页面时不会再扫描全部图片。</div>';
	return `<div class="maintenance-overview">
		<section class="maintenance-summary" aria-labelledby="maintenance-summary-heading">
			<div class="section-heading"><div><h3 id="maintenance-summary-heading">待办与巡检摘要</h3><p>按轻重缓急分成三组任务；每条事项都可以直接定位到对应字段，这里不会自动修改资料。</p></div></div>
			<div class="maintenance-summary-grid">
				<div class="${overview.urgentTasks ? 'is-alert' : 'is-pass'}"><span>需要立即处理</span><strong>${overview.urgentTasks}</strong><small>项问题</small></div>
				<div><span>现在可以补齐</span><strong>${overview.fillTasks}</strong><small>项内容</small></div>
				<div><span>长期研究事项</span><strong>${overview.longtermTasks}</strong><small>项持续跟踪</small></div>
				<div class="${integrityTone}"><span>完整性巡检</span><strong>${integrityHeadline}</strong><small>${integritySubtext}${overview.withdrawnRecords ? ` · 含 ${overview.withdrawnRecords} 条撤销记录` : ''}</small></div>
			</div>
			<details class="maintenance-guidance"><summary>了解复核与备份约定</summary><p>每次复核完成后，建议把“更多通用字段 → 保存与利用 → 复盘日期”安排在未来 12 个月内；到期或未安排会列入“现在可以补齐”。备份状态由人工登记，“尚未登记，需核实”表示程序没有检查实际备份，请以你自己的备份记录为准。</p></details>
		</section>
		${tierDefinitions.map(renderTaskSection).join('')}
		<section class="maintenance-section" aria-labelledby="integrity-heading">
			<div class="maintenance-section-heading is-inline"><div><h3 id="integrity-heading">本地完整性巡检</h3><p>${integrityLoading ? '正在读取正式 JSON、发布副本和公开构建…' : integrity ? `检查于 ${escapeHtml(formatDateTime(integrity.checked_at))}，覆盖 ${integrity.summary.records} 份正式 JSON、${integrity.summary.publication_images} 张发布图片和 ${integrity.summary.responsive_variants} 个网页尺寸副本。` : '进入维护概览后按需检查，不影响档案列表打开速度。'}</p></div>
			<button class="quiet-button" data-center-action="maintenance-refresh" type="button" ${integrityLoading ? 'disabled' : ''}>${integrity ? '重新检查' : '开始检查'}</button></div>
			${integrityIssues}
		</section>
	</div>`;
};

export const isPublicHomepageRecord = (record) => {
	const core = record?.core;
	if (!core) return false;
	const isPublic = record?._admin && typeof record._admin.officialPublished === 'boolean'
		? record._admin.officialPublished
		: (core.record_status === 'ACT' && core.privacy_level === 'G' && core.use_status === 'U3');
	return isPublic
		&& Array.isArray(core.publication_file_path)
		&& core.publication_file_path.length > 0;
};

export const homepageRecordThumb = (record) => {
	const firstPath = record?.public_view?.homepage_cover?.image || record?.core?.publication_file_path?.[0] || '';
	const filename = String(firstPath).split('/').pop();
	if (!filename || !record?.core?.item_id) return '';
	return `/api/image/${encodeURIComponent(record.core.item_id)}/${encodeURIComponent(filename)}?variant=thumb`;
};

export const homepageDraftDirty = (state) => {
	const saved = state.homepageCurated;
	const draft = state.homepageDraft;
	if (!saved || !draft) return false;
	if (saved.primaryItemId !== draft.primaryItemId) return true;
	if (Number(saved.maxSelections ?? 3) !== Number(draft.maxSelections ?? 3)) return true;
	const savedList = saved.selectedItemIds ?? [];
	const draftList = draft.selectedItemIds ?? [];
	if (savedList.length !== draftList.length) return true;
	return savedList.some((id, index) => id !== draftList[index]);
};

export const renderHomepageCenter = ({ state, escapeHtml, categoryForObjectType }) => {
	const candidates = state.records.filter(isPublicHomepageRecord);
	const byId = new Map(candidates.map((record) => [record.core.item_id, record]));
	const draft = state.homepageDraft;
	const dirty = homepageDraftDirty(state);
	const primaryRecord = byId.get(draft.primaryItemId);
	const selectedRecords = draft.selectedItemIds.map((id) => ({ id, record: byId.get(id) }));
	const keyword = (draft.search ?? '').trim().toLowerCase();
	const categoryFilter = draft.category ?? '';
	const categories = [...new Map(candidates
		.map((record) => categoryForObjectType(record.core.object_type))
		.filter(Boolean)
		.map((cat) => [cat.slug, cat.label]))];
	const filtered = candidates.filter((record) => {
		if (categoryFilter && categoryForObjectType(record.core.object_type)?.slug !== categoryFilter) return false;
		if (!keyword) return true;
		const haystack = [
			record.core.item_id,
			record.core.title,
			record.public_view?.summary,
			record.core.date_display,
			record.core.province,
			record.core.city,
			record.core.district,
		].join(' ').toLowerCase();
		return haystack.includes(keyword);
	});
	const heroCard = primaryRecord ? `<div class="homepage-hero-preview">
		<div class="homepage-hero-thumb"><img loading="lazy" decoding="async" src="${escapeHtml(homepageRecordThumb(primaryRecord))}" alt="${escapeHtml(primaryRecord.core.title || primaryRecord.core.item_id)}" /></div>
		<div class="homepage-hero-meta">
			<div><span class="homepage-status-pill ${dirty ? 'is-dirty' : ''}">${dirty ? '有未发布修改' : '当前线上生效'}</span></div>
			<h4>${escapeHtml(primaryRecord.core.title || '未命名藏品')}</h4>
			<small>${escapeHtml(primaryRecord.core.item_id)} · ${escapeHtml(categoryForObjectType(primaryRecord.core.object_type)?.label ?? primaryRecord.core.object_type)} · ${escapeHtml(primaryRecord.core.date_display || '年代未详')}</small>
			<p>${escapeHtml((primaryRecord.public_view?.summary || '').slice(0, 110) || '将使用该档案第一张公开主图作为首页首屏主封面。')}</p>
		</div>
	</div>` : `<div class="empty-state">当前配置的主封面（${escapeHtml(draft.primaryItemId || '未设置')}）不在已公开档案中，请在下方重新挑选一件。</div>`;
	const selectionRows = selectedRecords.length ? selectedRecords.map(({ id, record }, index) => `<div class="homepage-selection-row">
		${record ? `<img loading="lazy" decoding="async" src="${escapeHtml(homepageRecordThumb(record))}" alt="${escapeHtml(record.core.title || id)}" />` : '<div class="homepage-selection-missing" aria-hidden="true">未收录</div>'}
		<div class="homepage-selection-info">
			<strong>#${index + 1} · ${escapeHtml(record?.core?.title || '当前环境未收录此档案')}</strong>
			<small>${escapeHtml(id)}${record ? ` · ${escapeHtml(categoryForObjectType(record.core.object_type)?.label ?? record.core.object_type)}` : ' · 本地样例未包含或未公开，线上以完整库为准'}</small>
		</div>
		<div class="homepage-selection-controls">
			<button class="small-button" data-homepage-action="move-up" data-item-id="${escapeHtml(id)}" type="button" ${index === 0 ? 'disabled' : ''}>上移</button>
			<button class="small-button" data-homepage-action="move-down" data-item-id="${escapeHtml(id)}" type="button" ${index === selectedRecords.length - 1 ? 'disabled' : ''}>下移</button>
			<button class="small-button is-danger" data-homepage-action="remove-selected" data-item-id="${escapeHtml(id)}" type="button">移出</button>
		</div>
	</div>`).join('') : '<div class="empty-state">尚未手动指定首页精选，公开网站会自动挑选其余已公开相册或专题补齐。</div>';
	const candidateCards = filtered.length ? filtered.map((record) => {
		const itemId = record.core.item_id;
		const isPrimary = draft.primaryItemId === itemId;
		const selectedIndex = draft.selectedItemIds.indexOf(itemId);
		const isSelected = selectedIndex >= 0;
		const categoryLabel = categoryForObjectType(record.core.object_type)?.label ?? record.core.object_type;
		return `<article class="homepage-candidate-card ${isPrimary ? 'is-primary' : isSelected ? 'is-selected' : ''}">
			<div class="homepage-candidate-thumb">
				<img loading="lazy" decoding="async" src="${escapeHtml(homepageRecordThumb(record))}" alt="${escapeHtml(record.core.title || itemId)}" />
				${isPrimary ? '<span class="homepage-candidate-badge">首页主封面</span>' : isSelected ? `<span class="homepage-candidate-badge is-secondary">精选 #${selectedIndex + 1}</span>` : ''}
			</div>
			<div class="homepage-candidate-body">
				<div>
					<h4>${escapeHtml(record.core.title || '未命名藏品')}</h4>
					<small>${escapeHtml(itemId)} · ${escapeHtml(categoryLabel)}</small>
				</div>
				<div class="homepage-candidate-actions">
					<button class="small-button ${isPrimary ? 'is-active' : ''}" data-homepage-action="set-primary" data-item-id="${escapeHtml(itemId)}" type="button" ${isPrimary ? 'disabled' : ''}>${isPrimary ? '当前主封面' : '设为主封面'}</button>
					<button class="small-button ${isSelected ? 'is-active' : ''}" data-homepage-action="toggle-selected" data-item-id="${escapeHtml(itemId)}" type="button" ${isPrimary ? 'disabled title="已作为主封面展示"' : ''}>${isSelected ? '移出精选' : '加入精选'}</button>
				</div>
			</div>
		</article>`;
	}).join('') : '<div class="empty-state">没有匹配的已公开档案，换个关键词或分类试试。</div>';
	return `<div class="homepage-center">
		<section class="homepage-panel" aria-labelledby="homepage-hero-heading">
			<div class="homepage-panel-head">
				<div><h3 id="homepage-hero-heading">首页主封面</h3><p>选择一件已公开且带主图的档案作为网站首屏主封面。保存后会自动重新生成公开网站${state.adminMode === 'online' ? '并切换上线' : ''}。</p></div>
				<div class="homepage-action-bar">
					<button class="quiet-button" data-homepage-action="reset" type="button" ${dirty ? '' : 'disabled'}>还原当前设置</button>
					<button class="publish-button" data-homepage-action="save" type="button" ${dirty && primaryRecord ? '' : 'disabled'}>保存并更新网站首页</button>
				</div>
			</div>
			${heroCard}
		</section>
		<section class="homepage-panel" aria-labelledby="homepage-selections-heading">
			<div class="homepage-selection-header">
				<div><h3 id="homepage-selections-heading" style="margin:0;font-size:1rem;color:#1e293b;">首页精选列表</h3><p style="margin:0.25rem 0 0;font-size:0.82rem;color:#64748b;">优先展示你指定的相册或专题；不足数量时会自动补足。</p></div>
				<label>首页精选最多展示
					<select data-homepage-max aria-label="首页精选最多展示数量">
						${[2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${Number(draft.maxSelections) === n ? 'selected' : ''}>${n} 条</option>`).join('')}
					</select>
				</label>
			</div>
			<div class="homepage-selection-list">${selectionRows}</div>
		</section>
		<section class="homepage-panel" aria-labelledby="homepage-picker-heading">
			<div class="homepage-panel-head">
				<div><h3 id="homepage-picker-heading">从已公开档案中挑选</h3><p>仅列出已正式公开且包含发布图片的档案，点击卡片按钮即可切换主封面或加入精选。</p></div>
			</div>
			<div class="homepage-picker-toolbar">
				<input type="search" data-homepage-search value="${escapeHtml(draft.search ?? '')}" placeholder="搜索编号、题名、地点或简介…" aria-label="搜索可选封面档案" />
				<select data-homepage-category aria-label="按分类筛选可选封面档案">
					<option value="">全部分类</option>
					${categories.map(([slug, label]) => `<option value="${escapeHtml(slug)}" ${categoryFilter === slug ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}
				</select>
				<span class="homepage-picker-count">共 ${filtered.length} / ${candidates.length} 件可选</span>
			</div>
			<div class="homepage-candidate-grid">${candidateCards}</div>
		</section>
	</div>`;
};
