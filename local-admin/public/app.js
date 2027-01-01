import { correspondenceIndex } from './correspondence-topics.mjs';
import { compareAlbumPositions, parseAlbumPosition, albumPositionIdentity } from './album-position.mjs';
import { filterApprovedMetadataIssues } from './publication-metadata-approvals.mjs';
import { getDecade, getDecadeOptions, getArchiveCategoryOptions, getArchiveTypeOrder,
	sortDictionaryEntries, compareReferenceValues, managementStatusOrder, getManagementStatus } from './archive-reference.mjs';

const managedCoreFields = new Set([
	'record_status', 'item_id', 'collection_code', 'privacy_level', 'use_status', 'master_file_path',
	'access_file_path', 'publication_file_path', 'created_date', 'updated_date', 'id_check', 'required_check',
]);
const itemIdPattern = /^LJM-\d{8}-[A-Z]{3}-\d{3}$/;

const primaryCoreFields = [
	'accession_date', 'object_type', 'title', 'batch_id', 'date_display',
	'physical_location',
];

const hiddenCommonFieldCodes = new Set([
	'place_code', 'person_ids', 'people_count', 'relationships', 'organization_ids', 'evidence_basis',
	'checksum_sha256', 'scan_ppi', 'filename_notes', 'storage_box', 'storage_sleeve', 'record_creator',
	'next_action', 'item_seq', 'collection_id', 'album_id', 'series_id', 'original_position', 'related_item_ids',
]);

// 只合并本地表单的展示分组，不改写 Excel 规范、字段编码或已保存的档案内容。
const commonFieldSectionLabels = new Map([
	['身份与管理', '时间与来源'], ['时间', '时间与来源'], ['来源与关系', '时间与来源'],
	['地点', '地点'], ['人物与机构', '人物与内容'], ['内容分类', '人物与内容'],
	['载体与工艺', '载体与标记'], ['背面与标记', '载体与标记'],
	['权限与研究', '权限与研究'], ['数字文件', '数字化与备份'],
	['保存状态', '保存与利用'], ['利用与保管', '保存与利用'],
]);

// 照片与相册总档案维护「相册编号、原始位置」是日常操作，这两类对象不再隐藏空值。
const albumRelationFieldCodes = new Set(['album_id', 'original_position']);

const albumAwareObjectTypes = new Set(['PHO', 'ALB']);

const commonFieldSectionFor = (definition, { required = false, value, objectType } = {}) => {
	if (hiddenCommonFieldCodes.has(definition.field_code) && !definition.required && !required &&
		!(albumRelationFieldCodes.has(definition.field_code) && albumAwareObjectTypes.has(objectType))) {
		// 隐藏空的低频可选项；旧值仍有维护入口，保存时不会丢失。
		return hasMeaningfulValue(value) ? '已保存的扩展字段' : null;
	}
	return commonFieldSectionLabels.get(definition.section) ?? definition.section;
};

const hiddenSpecificFieldCodes = new Set(['place_code', 'evidence_basis', 'dispatch_post_office', 'stamp_issue']);
const referenceOnlyFieldCodes = new Set([
	'sender_person_id', 'recipient_person_id', 'publisher_id', 'creator_id', 'creator_person_id',
	'owner_person_ids', 'mentioned_person_ids', 'issuing_organization_id', 'issuer_id',
	'holder_person_id', 'portrait_item_id', 'attachment_item_ids',
	'image_place_code', 'issuing_place_code', 'issue_place_code',
]);
// 仅替换维护界面的显示名称，不更改规范字段名或代码。
const fieldLabelOverrides = {
	transcription: '公开原文转录', tags: '公开检索标签',
	postcard_type: '明信片类别', postcard_function: '原始用途', postcard_use: '邮寄与使用状态',
	postal_mark_types: '邮政标记类型', writing_date: '书写日期', writing_date_text: '书写时间说明',
	issue_date: '签发／发行日期', issue_date_text: '发行时间说明',
	dispatch_date: '寄出日期', transit_dates: '经转日期', arrival_date: '到达日期',
	image_place_code: '图像地点关联代码', image_place_text: '图像中的地点',
	dispatch_place: '寄出地点', destination_place: '收件地点', recipient_address: '收件地址（仅填脱敏内容）',
	sender_person_id: '寄件人关联编号', sender_name: '寄件人姓名', sender_address: '寄件地址（仅填脱敏内容）',
	recipient_person_id: '收件人关联编号', recipient_name: '收件人姓名', recipient_title: '收件人称谓',
	correspondence_relationship: '通信双方关系', image_subject: '画面内容',
	publisher: '出版／发行机构', publisher_place: '出版／发行地点', publisher_id: '发行机构关联编号',
	printer: '印刷机构', manufacturer: '制造机构', printer_place: '印刷地点',
	creator_name: '创作者姓名', creator_role: '创作者角色', creator_id: '创作者关联编号',
	postcard_process: '印刷工艺', paper_stock: '纸张类型', postcard_format: '明信片版式', orientation: '横竖方向',
	stamp_country: '邮票发行国家', stamp_issue: '邮票图案／版别', stamp_value: '邮票面值', stamp_status: '邮票状态',
	postmark_transcription: '邮戳文字', message_transcription: '正文原文转录', postal_route: '邮寄路线',
	return_reason: '退回原因', script: '文字种类',
	valid_from: '有效期起始日期', valid_to: '有效期截止日期', validity_text: '有效期说明',
	issuer_id: '发行机构关联编号', issuing_organization_id: '签发机构关联编号',
	creator_person_id: '作者关联编号', owner_person_ids: '所有者关联编号', mentioned_person_ids: '涉及人物关联编号',
	holder_person_id: '持证人关联编号', portrait_item_id: '肖像档案关联编号', attachment_item_ids: '附件档案关联编号',
	content_date_start: '内容起始日期', content_date_end: '内容截止日期',
	entry_frequency: '记录频率', original_pagination: '原有页码', transcript_path: '转录文件路径',
	notebook_completeness: '册簿完整性', card_completeness: '卡片完整性', printed_handwritten: '印刷／手写情况',
	holder_name_masked: '持卡人姓名（已遮盖）', card_number_masked: '卡号（已遮盖）',
	document_number_masked: '证件号码（已遮盖）', address_masked: '地址（已遮盖）',
	service_network: '服务网络', service_area: '适用地区', face_value: '面值', currency: '币种',
	benefit_text: '权益说明', usage_evidence: '使用痕迹', usage_notes: '使用情况说明',
	front_subject: '正面图像内容', back_subject: '背面图像内容',
	front_transcription: '正面文字转录', back_transcription: '背面文字转录',
	material_details: '材料说明', security_features: '防伪特征', other_attributes: '其他个人属性',
	serial_pattern: '序列号形式', cancellation_marks: '注销痕迹', missing_parts: '缺失部分', section_titles: '章节标题',
};
const administrativeRegionListIds = {
	province: 'administrative-province-options',
	city: 'administrative-city-options',
	district: 'administrative-district-options',
};
const municipalityNames = new Set(['北京市', '天津市', '上海市', '重庆市']);

const arrayFields = new Set([
	'tags',
	'person_ids', 'people', 'relationships', 'identities', 'organization_ids', 'organizations',
	'event_scene', 'themes', 'studio_photographer', 'verso_types', 'mark_types', 'related_item_ids',
	'condition_details', 'access_file_path', 'publication_file_path', 'use_project', 'publication_reference',
	'image_place_code', 'image_place_text', 'dispatch_place', 'dispatch_post_office', 'transit_dates',
	'sender_person_id', 'sender_name', 'sender_address', 'recipient_person_id', 'recipient_name',
	'recipient_title', 'correspondence_relationship', 'publisher', 'publisher_place', 'publisher_id',
	'printer', 'manufacturer', 'printer_place', 'creator_name', 'creator_role', 'creator_id',
	'stamp_country', 'stamp_issue', 'stamp_value', 'stamp_status', 'postal_mark_types', 'language',
	'script', 'postal_route', 'date_gaps', 'creator_person_id', 'owner_person_ids', 'ownership_sequence',
	'mentioned_person_ids', 'mentioned_people', 'writing_place', 'mentioned_places', 'place_code',
	'content_genres', 'local_topics', 'life_stage', 'event_dates', 'section_titles', 'binding_type',
	'cover_material', 'leaf_structure', 'used_pages', 'writing_medium', 'ink_colors', 'inserts',
	'attachments', 'attachment_item_ids', 'annotation_layers', 'hands', 'later_additions',
	'missing_pages', 'sensitivity_types', 'restricted_ranges', 'credential_function',
	'issuing_organization_id', 'issuing_organization', 'aliases', 'occupation', 'qualification',
	'position', 'other_attributes', 'affiliation', 'rank', 'class_code', 'printed_handwritten',
	'security_features', 'seal_types', 'endorsements', 'amendments', 'cancellation_marks',
	'missing_parts', 'restricted_fields', 'card_functions', 'issuer_id', 'issuer_name', 'issuer_place',
	'brand_name', 'merchant_name', 'service_network', 'service_area', 'face_value', 'currency',
	'benefit_text', 'usage_evidence', 'card_technologies', 'accessories',
]);

const dateFields = new Set([
	'accession_date', 'date_start', 'date_end', 'source_date', 'last_research_date', 'scan_date',
	'created_date', 'updated_date', 'review_date', 'issue_date', 'writing_date', 'dispatch_date',
	'arrival_date', 'content_date_start', 'content_date_end', 'event_dates', 'registration_date',
	'valid_from', 'valid_to', 'birth_date',
]);

const numberFields = new Set(['width_mm', 'height_mm', 'scan_ppi']);
const integerFields = new Set(['item_seq', 'people_count', 'leaf_count', 'page_count']);
const longTextFields = new Set([
	'place_notes', 'provenance_notes', 'condition_details', 'treatment_notes', 'evidence_basis',
	'research_notes', 'next_action', 'notes', 'description', 'transcription', 'message_transcription',
	'postmark_transcription', 'image_subject', 'reuse_notes', 'portrait_notes', 'seal_transcription',
	'validity_text', 'address_masked', 'document_number_masked', 'revision_note', 'holder_name_masked',
	'card_number_masked', 'usage_notes', 'front_subject', 'back_subject', 'front_transcription',
	'back_transcription', 'material_details',
]);

const specialDictionaryFields = {
	postcard_type: 'postcard_type', postcard_function: 'postcard_function', postcard_use: 'postcard_use',
	postal_mark_types: 'postal_mark', postcard_process: 'process', notebook_type: 'notebook_type',
	entry_structure: 'entry_structure', notebook_completeness: 'notebook_completeness',
	writing_medium: 'writing_medium', credential_type: 'credential_type', portrait_status: 'portrait_status',
	credential_status: 'credential_status', redaction_status: 'redaction_status',
	card_type: 'card_type', card_functions: 'card_function', card_status: 'card_status',
	card_technologies: 'card_technology', card_completeness: 'card_completeness',
	security_features: 'security_feature', carrier: 'carrier', color: 'color',
	process: 'process', event_scene: 'event_scene', themes: 'theme',
	privacy_level: 'privacy', transcription_status: 'transcription',
};

const wordLabels = {
	accession: '入藏', accessories: '附件', address: '地址', affiliation: '隶属', aliases: '别名', amendments: '变更',
	annotation: '批注', arrival: '到达', attachment: '附件', attachments: '附件', basis: '依据',
	binding: '装帧', birth: '出生', brand: '品牌', cancellation: '注销', card: '卡片', carrier: '载体', class: '类别', code: '代码',
	color: '色彩', content: '内容', correspondence: '通信关系', country: '国家', cover: '封面',
	creator: '创作者', credential: '证件', date: '日期', destination: '目的地', dispatch: '寄出',
	district: '区县', document: '证件', endorsements: '签注', entry: '条目', event: '事件', evidence: '证据',
	description: '公开简介', display: '显示', file: '文件', filters: '筛选值', format: '版式', function: '功能', functions: '功能', grade: '等级', hands: '书写者', height: '高度',
	holder: '持证人', household: '户籍', id: '编号', identities: '身份', image: '图像', ink: '墨水',
	inserts: '插页', issue: '签发／发行', issuer: '发行机构', issuing: '签发', language: '语言', later: '后加内容',
	leaf: '页叶', legibility: '可读性', level: '等级', life: '生活', local: '地方', manufacturer: '制造者',
	mark: '标记', masked: '已遮盖', material: '材料', message: '正文', mentioned: '涉及', method: '方式',
	merchant: '商户', missing: '缺失', name: '名称', nationality: '国籍', network: '网络', notebook: '册簿', notes: '说明', number: '号码',
	occupation: '职业', office: '邮局', organization: '机构', organizations: '机构', orientation: '方向',
	original: '原始', owner: '所有者', ownership: '所有权流转', page: '页', paper: '纸张', people: '人物',
	person: '人物', place: '地点', portrait: '肖像', position: '位置／职务', postal: '邮政', postcard: '明信片',
	printer: '印刷者', printed: '印刷', privacy: '隐私', process: '工艺', province: '省', publication: '发布',
	publisher: '发行者', qualification: '资格', rank: '级别', reason: '原因', recipient: '收件人',
	record: '记录', redaction: '遮盖', registration: '登记', relationships: '关系', restricted: '限制',
	return: '退回', reuse: '再利用', role: '角色', script: '文字', seal: '印章', security: '防伪', tags: '标签',
	sender: '寄件人', sensitivity: '敏感内容', serial: '序列', sex: '性别', shot: '拍摄', source: '来源',
	specific: '具体', stamp: '邮票', status: '状态', street: '街道', structure: '结构', studio: '摄影来源',
	subject: '主题', themes: '主题', time: '时间', title: '称谓／题名', town: '乡镇', transcription: '转录',
	transit: '经转', treatment: '处理', type: '类型', types: '类型', unit: '单位', use: '使用', used: '使用范围',
	text: '文字说明', dates: '日期', relationship: '关系', stock: '类型', postmark: '邮戳', route: '路线',
	completeness: '完整性', direction: '方向', frequency: '频率', gaps: '间断', sequence: '顺序',
	places: '地点', genres: '体裁', topics: '主题', stage: '阶段', titles: '标题', count: '数量',
	medium: '媒介', colors: '颜色', layers: '层次', additions: '增补', pages: '页码',
	ranges: '范围', fields: '字段', technology: '技术', signature: '签名',
	technologies: '技术', valid: '有效', validity: '有效期', value: '面值', verso: '背面', width: '宽度', work: '工作', writing: '书写',
};

const privacyChecks = [
	'图片和公开文字中没有未遮盖的身份证号、护照号或其他身份识别号码。',
	'没有银行卡号、账户号码、完整卡号、安全码、密码或磁条／芯片可读数据。',
	'没有电话号码或其他私人联系方式。',
	'没有门牌号、收件地址等精确私人住址。',
	'没有可以直接复制或辨认的清晰签名。',
	'没有病历、诊断、处方或其他医疗信息。',
	'没有未成年人及其私人信息。',
	'没有明显私人日记、亲密关系或其他极私密内容。',
	'不存在未经判断的可识别真实人物；如存在，我已人工判断并明确决定允许公开。',
	'没有未经确认的负面描述、指控或可能损害他人名誉的内容。',
	'已把已知事实、合理推测和未知内容清楚区分。',
	'所有图片都是经过筛选的 JPG、PNG 或 WebP 发布副本，不是 TIFF、RAW、原始扫描件或唯一主档。',
	'已完成必要遮盖，不再需要进一步脱敏处理。',
];

const state = {
	records: [], standards: null, dictionary: new Map(), commonFields: new Map(), activeId: null,
	current: null, isNew: false, dirty: false, search: '', activeTab: 'basic', images: [],
	officialSnapshot: null,
	publicationReview: null, publicationResult: null,
	confirmedPublicationCopies: false, workspaceMode: 'records', recordViewMode: 'overview', drafts: [], history: [], recycleBin: [],
	pendingRemovedImages: [], validationIssues: [], pendingObjectCategory: '', recordStatusFilter: 'normal',
	recordSort: 'updated-desc', recordTypeFilter: '', recordDecadeFilter: '', recordQuickStatus: '', recordAlbumFilter: '',
	recordBrowseMode: 'albums', recordOpenAlbum: '', recordAlbumReturnState: null, recordBrowseNotice: '',
	recordPage: 1, recordPageSize: 15,
	recordFilters: { category: '', research: '', evidence: '', rights: '', imageStatus: '' },
	recoveryTab: 'history', recordReferenceOpen: false,
	integrityReport: null, integrityLoading: false, imagePreflight: [], adminMode: 'local', publicSiteUrl: '',
	autoSaveNotice: '',
	savePhase: '', savePhaseDetail: '', savePhaseAt: 0,
	editSequence: 0, composing: false, lastInputAt: 0, lastAutoSaveAt: 0, saveOperationId: '',
	mobileScreen: 'list', mobileListScroll: 0,
	translation: { itemId: '', loading: false, data: null, draft: null, dirty: false, error: '', confirmed: new Set(), previewLocale: 'en', locale:'en' },
	homepageCurated: { primaryItemId: 'LJM-20261018-PHO-001', selectedItemIds: ['LJM-20260909-ALB-001', 'LJM-20260910-LET-033'], maxSelections: 3 },
	homepageDraft: { primaryItemId: 'LJM-20261018-PHO-001', selectedItemIds: ['LJM-20260909-ALB-001', 'LJM-20260910-LET-033'], maxSelections: 3, search: '', category: '' },
	query: {
		loaded: false, loading: false, error: '', records: [], generation: 0,
	},
};

const hasUnsavedChanges = () => state.dirty || state.translation.dirty;

const publicPreviewUrl = (pathname = '/') => {
	if (state.adminMode !== 'online' || !state.publicSiteUrl) return pathname;
	const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
	return `${state.publicSiteUrl}${normalizedPath}`;
};

const elements = {
	adminAccessNotice: document.getElementById('admin-access-notice'),
  mergePlannerLink: document.getElementById('merge-planner-link'),
  mobileMergePlannerLink: document.getElementById('mobile-merge-planner-link'),
  manualsManagerLink: document.getElementById('manuals-manager-link'),
  mobileManualsManagerLink: document.getElementById('mobile-manuals-manager-link'),
	recordList: document.querySelector('#record-list'), recordCount: document.querySelector('#record-count'),
	recordSearch: document.querySelector('#record-search'), recordTitle: document.querySelector('#record-title'),
	recordSort: document.querySelector('#record-sort'),
	recordTypeFilter: document.querySelector('#record-type-filter'),
	recordDecadeFilter: document.querySelector('#record-decade-filter'),
	recordQuickStatusFilter: document.querySelector('#record-quick-status-filter'),
	recordAlbumFilter: document.querySelector('#record-album-filter'),
	recordAlbumOptions: document.querySelector('#record-album-options'),
	recordBrowseModes: document.querySelector('#record-browse-modes'),
	recordAlbumContext: document.querySelector('#record-album-context'),
	recordBrowserNotice: document.querySelector('#record-browser-notice'),
	recordPagination: document.querySelector('#record-pagination'),
	recordId: document.querySelector('#record-id'), recordKicker: document.querySelector('#record-kicker'),
	editorSurface: document.querySelector('#editor-surface'), previewLink: document.querySelector('#preview-link'),
	newRecordButton: document.querySelector('#new-record-button'), saveDraftButton: document.querySelector('#save-draft-button'),
	publishButton: document.querySelector('#publish-button'), toast: document.querySelector('#toast'),
	headerActions: document.querySelector('#header-actions'), recordActionDock: document.querySelector('#record-action-dock'),
	dockSaveState: document.querySelector('#dock-save-state'),
	dockSaveDraftButton: document.querySelector('#dock-save-draft-button'),
	dockPublishButton: document.querySelector('#dock-publish-button'),
	busyOverlay: document.querySelector('#busy-overlay'), busyTitle: document.querySelector('#busy-title'),
	busyDetail: document.querySelector('#busy-detail'), busyCancelButton: document.querySelector('#busy-cancel-button'),
	saveState: document.querySelector('#save-state'),
	recordsBadge: document.querySelector('#records-badge'), draftsBadge: document.querySelector('#drafts-badge'),
	recordAdvanced: document.querySelector('#record-advanced'),
	recordAdvancedCount: document.querySelector('#record-advanced-count'),
	recordFiltersClear: document.querySelector('#record-filters-clear'),
	recordQueryState: document.querySelector('#record-query-state'),
	recordQueryRefresh: document.querySelector('#record-query-refresh'),
	homepageBadge: document.querySelector('#homepage-badge'),
	maintenanceBadge: document.querySelector('#maintenance-badge'),
	recoveryBadge: document.querySelector('#recovery-badge'),
	normalRecordsBadge: document.querySelector('#normal-records-badge'),
	withdrawnRecordsBadge: document.querySelector('#withdrawn-records-badge'),
	brandPending: document.querySelector('#brand-pending'),
	recordStatusNav: document.querySelector('#record-status-nav'), lifecycleButton: document.querySelector('#lifecycle-button'),
	similarRecordButton: document.querySelector('#similar-record-button'),
	recordMoreActions: document.querySelector('#record-more-actions'),
	recordMoreActionsLabel: document.querySelector('#record-more-actions-label'),
	mobileRecordBrowserToggle: document.querySelector('#mobile-record-browser-toggle'),
	recordBrowserContent: document.querySelector('#record-browser-content'),
	recordsPane: document.querySelector('.records-pane'), recordsPaneClose: document.querySelector('#records-pane-close'),
	backToLibraryButton: document.querySelector('#back-to-library-button'),
	taskSummary: document.querySelector('#task-summary'), taskSummaryTitle: document.querySelector('#task-summary-title'),
	taskSummaryDetail: document.querySelector('#task-summary-detail'), taskChips: document.querySelector('#task-chips'),
	withdrawDialog: document.querySelector('#withdraw-dialog'), withdrawRecordLabel: document.querySelector('#withdraw-record-label'),
	withdrawReason: document.querySelector('#withdraw-reason'), withdrawConfirmation: document.querySelector('#withdraw-confirmation'),
	confirmWithdrawButton: document.querySelector('#confirm-withdraw-button'), tabs: document.querySelector('.tabs'),
	confirmDialog: document.querySelector('#confirm-dialog'), confirmDialogTitle: document.querySelector('#confirm-dialog-title'),
	confirmDialogMessage: document.querySelector('#confirm-dialog-message'),
	confirmDialogNotice: document.querySelector('#confirm-dialog-notice'),
	confirmDialogNoticeTitle: document.querySelector('#confirm-dialog-notice-title'),
	confirmDialogNoticeText: document.querySelector('#confirm-dialog-notice-text'),
	confirmDialogAccept: document.querySelector('#confirm-dialog-accept'),
	confirmDialogSave: document.querySelector('#confirm-dialog-save'),
	reloginButton: document.querySelector('#relogin-button'),
	reviewButton: document.querySelector('#review-save-button'),
	imageLightbox: document.querySelector('#image-lightbox'), imageLightboxMain: document.querySelector('#image-lightbox-main'),
	imageLightboxCaption: document.querySelector('#image-lightbox-caption'),
	imageLightboxCounter: document.querySelector('#image-lightbox-counter'),
	imageLightboxClose: document.querySelector('#image-lightbox-close'),
	imageLightboxPrevious: document.querySelector('#image-lightbox-previous'),
	imageLightboxNext: document.querySelector('#image-lightbox-next'),
};

const deepClone = (value) => JSON.parse(JSON.stringify(value));
const mobileLayout = window.matchMedia('(max-width: 760px)');
const isMobileLayout = () => mobileLayout.matches;
const mobileEditorGroup = () => ['basic', 'specific', 'translation'].includes(state.activeTab)
	? 'full' : ['preview', 'privacy'].includes(state.activeTab) ? 'check' : state.activeTab;
const syncMobileLayout = () => {
	const editing = state.workspaceMode === 'records' && state.recordViewMode === 'editor' && Boolean(state.current);
	document.body.dataset.mobileScreen = state.workspaceMode === 'records' ? state.mobileScreen : 'center';
	document.body.dataset.mobileEditorGroup = mobileEditorGroup();
	document.querySelector('#mobile-editor-tabs').hidden = !editing;
	document.querySelector('#mobile-navigation').hidden = editing;
	document.querySelector('#mobile-drafts-count').textContent = String(state.drafts.length);
	document.querySelectorAll('[data-mobile-workspace]').forEach((button) => {
		const active = button.dataset.mobileWorkspace === state.workspaceMode ||
			(button.dataset.mobileWorkspace === 'more' && ['homepage', 'maintenance', 'recovery'].includes(state.workspaceMode));
		if (active) button.setAttribute('aria-current', 'page');
		else button.removeAttribute('aria-current');
	});
	document.querySelectorAll('[data-mobile-tab]').forEach((button) => {
		const group = button.dataset.mobileTab === 'basic' ? 'full' : button.dataset.mobileTab === 'preview' ? 'check' : button.dataset.mobileTab;
		button.setAttribute('aria-pressed', String(group === mobileEditorGroup()));
		button.disabled = isWithdrawn() && !['basic', 'images'].includes(button.dataset.mobileTab);
	});
};
const rememberMobileListPosition = () => {
	if (isMobileLayout() && state.mobileScreen === 'list') state.mobileListScroll = window.scrollY;
};
const returnToMobileList = () => {
	state.workspaceMode = 'records';
	state.mobileScreen = 'list';
	state.recordViewMode = 'overview';
	state.activeId = null;
	state.current = null;
	state.dirty = false;
	state.translation.dirty = false;
	renderRecordList(); renderWorkspaceNavigation(); updateHeader(); renderEditor();
	setMobileRecordBrowserOpen(true);
	requestAnimationFrame(() => window.scrollTo({ top: state.mobileListScroll }));
};
const setMobileRecordBrowserOpen = (open) => {
	if (!elements.mobileRecordBrowserToggle || !elements.recordBrowserContent) return;
	elements.recordBrowserContent.classList.toggle('is-open', open);
	elements.mobileRecordBrowserToggle.setAttribute('aria-expanded', String(open));
	const isCompactLayout = window.matchMedia('(max-width: 900px)').matches;
	elements.recordBrowserContent.setAttribute('aria-hidden', String(isCompactLayout ? !open : false));
	const stateLabel = elements.mobileRecordBrowserToggle.querySelector('small');
	if (stateLabel) stateLabel.textContent = open ? '收起' : '展开';
};
const escapeHtml = (value = '') => String(value).replace(/[&<>'"]/g, (character) =>
	({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
const formatDateTime = (value) => {
	if (!value) return '时间未知';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return String(value);
	return new Intl.DateTimeFormat('zh-CN', {
		timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
		hour: '2-digit', minute: '2-digit',
	}).format(date);
};
const schemaForType = (objectType) => {
	if (['PHO', 'NEG', 'SLD', 'ALB'].includes(objectType)) return 'photo';
	if (['PCD', 'PST'].includes(objectType)) return 'postcard';
	if (['DIA', 'NTB'].includes(objectType)) return 'diary_notebook';
	if (objectType === 'IDC') return 'credential';
	if (objectType === 'CRD') return 'card';
	return 'common';
};

const specificSchemaLabels = {
	photo: '照片专属信息',
	postcard: '明信片专属信息',
	diary_notebook: '日记／笔记专属信息',
	credential: '证件专属信息',
	card: '旧卡片专属信息',
};

const hasMeaningfulValue = (value) =>
	value !== undefined && value !== null && value !== '' &&
	(!Array.isArray(value) || value.some((entry) => hasMeaningfulValue(entry)));

const currentAdministrativeProvince = () => {
	const province = state.current?.core?.province;
	return (state.standards?.administrativeRegions?.hierarchy ?? [])
		.find((entry) => entry.province === province) ?? null;
};

const administrativeCitiesForProvince = (provinceEntry) => {
	if (!provinceEntry) return [];
	if (municipalityNames.has(provinceEntry.province)) return [provinceEntry.province];
	return (provinceEntry.cities ?? []).map((entry) => entry.city);
};

const administrativeDistrictsForSelection = (provinceEntry, city) => {
	if (!provinceEntry) return [];
	if (municipalityNames.has(provinceEntry.province) && city === provinceEntry.province) {
		return provinceEntry.direct_districts ?? [];
	}
	const cityEntry = (provinceEntry.cities ?? []).find((entry) => entry.city === city);
	if (cityEntry) return cityEntry.districts ?? [];
	return city ? [] : provinceEntry.direct_districts ?? [];
};

const setAdministrativeDatalist = (fieldCode, values) => {
	const list = document.querySelector(`#${administrativeRegionListIds[fieldCode]}`);
	if (list) list.innerHTML = values.map((value) => `<option value="${escapeHtml(value)}"></option>`).join('');
};

const refreshAdministrativeRegionOptions = () => {
	const regions = state.standards?.administrativeRegions;
	if (!regions) return;
	const provinceEntry = currentAdministrativeProvince();
	const city = state.current?.core?.city ?? '';
	setAdministrativeDatalist('province', regions.provinces ?? []);
	setAdministrativeDatalist('city', administrativeCitiesForProvince(provinceEntry));
	setAdministrativeDatalist('district', administrativeDistrictsForSelection(provinceEntry, city));
};

const administrativeRegionFieldState = (fieldCode, value) => {
	const provinceEntry = currentAdministrativeProvince();
	if (fieldCode === 'province') return {
		placeholder: '选择或输入省级行政区',
		message: '选定省级后，市级会自动联动；历史地名可直接输入。',
		warning: false,
	};
	if (fieldCode === 'city') {
		if (!provinceEntry) return {
			placeholder: '请先选择省级',
			message: '请先选择省级；历史地名可直接输入。',
			warning: Boolean(value && state.current?.core?.province),
		};
		const allowed = administrativeCitiesForProvince(provinceEntry);
		return {
			placeholder: `选择${provinceEntry.province}下属市级`,
			message: value && !allowed.includes(value)
				? `“${value}”不在当前参照中，请确认是否为历史地名。`
				: `仅显示${provinceEntry.province}下属市级；历史地名可直接输入。`,
			warning: Boolean(value && !allowed.includes(value)),
		};
	}
	if (fieldCode === 'district') {
		const city = state.current?.core?.city ?? '';
		if (!provinceEntry) return {
			placeholder: '请先选择省级和市级',
			message: '请先选择上级行政区；历史地名仍可直接输入。',
			warning: Boolean(value),
		};
		const allowed = administrativeDistrictsForSelection(provinceEntry, city);
		const parentLabel = city || provinceEntry.province;
		return {
			placeholder: allowed.length ? `选择${parentLabel}下属区县` : '可输入区县或历史地名',
			message: value && allowed.length && !allowed.includes(value)
				? `“${value}”不在当前参照中，请确认是否为历史地名。`
				: allowed.length
					? `仅显示${parentLabel}下属区县；历史地名可直接输入。`
					: '没有下一级参照，可留空或输入历史地名。',
			warning: Boolean(value && allowed.length && !allowed.includes(value)),
		};
	}
	return null;
};

const normalizeRuleField = (field) =>
	typeof field === 'string' ? { field_code: field, scope: 'metadata' } : field;

const coreCanonicalFieldCodes = () =>
	new Set(state.standards?.fieldRouting?.core_canonical_fields ?? []);

const dimensionFieldCodes = () => new Set(
	Object.values(state.standards?.dimensions ?? {})
		.flatMap((standard) => standard?.dimensions ?? [])
		.flatMap((dimension) => dimension.fields ?? []),
);

const basicFieldRule = (fieldCode) => {
	const matches = [];
	for (const dimension of currentCollectionRules()?.required_dimensions ?? []) {
		const fields = (dimension.fields ?? []).map(normalizeRuleField);
		const codeFields = (dimension.code_fields ?? []).map(normalizeRuleField);
		if (!fields.some((field) => field.field_code === fieldCode && field.scope === 'core')) continue;
		matches.push({
			dimension,
			isCodeField: codeFields.some((field) => field.field_code === fieldCode && field.scope === 'core'),
		});
	}
	if (!matches.length) return { required: false, context: '' };
	const required = matches.some((match) => match.isCodeField);
	// 分组标题与字段旁的“必填”标记已经说明填写要求。这里不再把内部维度编号
	// 和同一条必填规则重复铺到每个字段下方。
	return { required, context: '' };
};

const currentCollectionRules = () =>
	state.standards?.collectionCodeRules?.schemas?.[state.current?.metadata?.schema] ?? null;

const collectionRuleFieldValue = (dimensionCode, field) => {
	const definition = normalizeRuleField(field);
	if (definition.scope === 'core') return state.current?.core?.[definition.field_code];
	const metadataValue = state.current?.metadata?.dimensions?.[dimensionCode]?.[definition.field_code];
	return hasMeaningfulValue(metadataValue)
		? metadataValue
		: state.current?.core?.[definition.field_code];
};

const toCollectionCodeToken = (code) => {
	const value = String(code ?? '');
	const separatorIndex = value.indexOf('-');
	return separatorIndex >= 0 ? value.slice(separatorIndex + 1) : value;
};

const toCollectionTextToken = (value) => String(value ?? '').trim().toUpperCase()
	.replace(/[\s_+\\/|]+/g, '-')
	.replace(/[‐‑‒–—―]+/g, '-')
	.replace(/-+/g, '-')
	.replace(/^-|-$/g, '');

const getCollectionCodeResult = () => {
	const rules = currentCollectionRules();
	const objectType = state.current?.core?.object_type;
	const allowedObjectTypes = new Set((state.dictionary.get('object_type') ?? []).map((entry) => entry.code));
	const segments = allowedObjectTypes.has(objectType) ? [objectType] : [];
	const issues = [];
	for (const field of state.standards?.collectionCodeRules?.global_code_fields ?? []) {
		const value = state.current?.core?.[field.field_code];
		if (!hasMeaningfulValue(value)) {
			if (field.required) issues.push({
				code: `collection_code_required_${field.field_code}`,
				tab: 'basic',
				field: field.field_code,
				message: `${field.name ?? '该字段'}是藏品编码组成字段，必须填写。`,
			});
			continue;
		}
		const token = field.encoding === 'normalized_text'
			? toCollectionTextToken(value)
			: String(value).trim();
		if (!token) {
			issues.push({
				code: `collection_code_invalid_${field.field_code}`,
				tab: 'basic',
				field: field.field_code,
				message: `${field.name ?? '该字段'}无法生成有效的藏品编码片段。`,
			});
			continue;
		}
		segments.push(token);
	}
	for (const dimension of rules?.required_dimensions ?? []) {
		const normalizedFields = (dimension.fields ?? []).map(normalizeRuleField);
		const hasDimensionValue = (dimension.fields ?? [])
			.some((field) => hasMeaningfulValue(collectionRuleFieldValue(dimension.dimension_code, field)));
		if (!hasDimensionValue) {
			// 一组可以同时包含通用和专属字段。优先定位真正必填的编码项，按该字段确定所在分区。
			const issueField = dimension.code_fields?.[0] ?? normalizedFields[0] ?? { field_code: '', scope: 'metadata' };
			issues.push({
				code: `collection_required_${dimension.dimension_code}`,
				tab: issueField.scope === 'core' ? 'basic' : 'specific',
				field: issueField.field_code,
				message: `${dimension.name}至少填写一项。`,
			});
		}
		const dimensionCodes = [];
		for (const codeField of dimension.code_fields ?? []) {
			const value = collectionRuleFieldValue(dimension.dimension_code, codeField);
			const values = (Array.isArray(value) ? value : [value]).filter(hasMeaningfulValue);
			if (!values.length) {
				if (hasDimensionValue) issues.push({
					code: `collection_code_required_${dimension.dimension_code}_${codeField.field_code}`,
					tab: codeField.scope === 'core' ? 'basic' : 'specific',
					field: codeField.field_code,
					message: `${dimension.name}还需填写${humanFieldLabel(codeField.field_code)}。`,
				});
				continue;
			}
			const allowed = new Set((state.dictionary.get(codeField.dictionary_key) ?? []).map((entry) => entry.code));
			for (const code of values) {
				if (!allowed.has(code)) {
					issues.push({
						code: `collection_code_invalid_${dimension.dimension_code}_${codeField.field_code}_${code}`,
						tab: codeField.scope === 'core' ? 'basic' : 'specific',
						field: codeField.field_code,
						message: `${dimension.name}中的“${code}”不是有效选项，请重新选择。`,
					});
					continue;
				}
				const shortCode = toCollectionCodeToken(code);
				if (!dimensionCodes.includes(shortCode)) dimensionCodes.push(shortCode);
			}
		}
		if (dimensionCodes.length) segments.push(dimensionCodes.join('+'));
	}
	return { code: segments.join('_'), issues: filterApprovedMetadataIssues(state.current, issues) };
};

const getCollectionCodeBreakdown = () => (currentCollectionRules()?.required_dimensions ?? [])
	.filter((dimension) => dimension.code_fields?.length)
	.map((dimension) => {
		const fields = dimension.code_fields.map((codeField) => {
			const rawValue = collectionRuleFieldValue(dimension.dimension_code, codeField);
			const values = (Array.isArray(rawValue) ? rawValue : [rawValue]).filter(hasMeaningfulValue);
			const options = state.dictionary.get(codeField.dictionary_key) ?? [];
			const selections = values.map((code) => {
				const option = options.find((candidate) => candidate.code === code);
				return {
					code,
					shortCode: toCollectionCodeToken(code),
					label: option?.label ?? '未匹配代码字典',
					matched: Boolean(option),
				};
			});
			return {
				fieldCode: codeField.field_code,
				fieldName: humanFieldLabel(codeField.field_code),
				dictionaryKey: codeField.dictionary_key,
				selections,
			};
		});
		const codes = [...new Set(fields.flatMap((field) =>
			field.selections.filter((selection) => selection.matched).map((selection) => selection.shortCode)))];
		return {
			dimensionCode: dimension.dimension_code,
			dimensionName: dimension.name,
			segment: codes.join('+'),
			fields,
		};
	});

const renderCollectionCodeLogic = () => {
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

const updateDerivedCollectionCode = () => {
	if (!state.current?.core) return;
	state.current.core.collection_code = getCollectionCodeResult().code;
};

const updateCollectionCodeDisplays = () => {
	const displayValue = state.current?.core?.collection_code || '请先填写收藏品编码组成字段';
	elements.editorSurface?.querySelectorAll('[data-collection-code-output]').forEach((element) => {
		if (element instanceof HTMLInputElement) element.value = displayValue;
		else element.textContent = displayValue;
	});
	elements.editorSurface?.querySelectorAll('[data-collection-code-logic]').forEach((element) => {
		const wasOpen = element.querySelector('details')?.open;
		element.innerHTML = renderCollectionCodeLogic();
		if (wasOpen) element.querySelector('details')?.setAttribute('open', '');
	});
};

let toastTimer;
const showToast = (message, isError = false) => {
	clearTimeout(toastTimer);
	elements.toast.textContent = message;
	elements.toast.classList.toggle('is-error', isError);
	elements.toast.setAttribute('role', isError ? 'alert' : 'status');
	elements.toast.setAttribute('aria-live', isError ? 'assertive' : 'polite');
	elements.toast.classList.add('is-visible');
	toastTimer = setTimeout(() => {
		elements.toast.classList.remove('is-visible');
		elements.toast.setAttribute('role', 'status');
		elements.toast.setAttribute('aria-live', 'polite');
	}, 4200);
};

const setBusy = (busy, title = '正在处理…', detail = '请保持这个窗口打开', options = {}) => {
	elements.busyOverlay.hidden = !busy;
	elements.busyTitle.textContent = title;
	elements.busyDetail.textContent = detail;
	elements.busyCancelButton.hidden = !busy || !options.cancellable;
	elements.busyCancelButton.disabled = Boolean(options.cancelPending);
	elements.busyCancelButton.textContent = options.cancelPending ? '正在取消…' : '取消操作';
};

// 统一的自定义确认弹窗：替代 window.confirm 的系统原生小弹窗，与撤销档案弹窗同一套视觉。
// 返回 Promise<boolean>，确定时 true；取消或按 Esc 关闭时 false。
// 提供 saveLabel 时增加第三个按钮，返回 'save' | 'accept' | 'cancel'。
let confirmDialogResolve = null;
const confirmAction = ({ title = '确认操作', message = '', noticeTitle = '', notice = '', acceptLabel = '确定', danger = false, saveLabel = '' }) =>
	new Promise((resolve) => {
		if (elements.confirmDialog.open) {
			resolve(false);
			return;
		}
		elements.confirmDialogTitle.textContent = title;
		elements.confirmDialogMessage.textContent = message;
		if (notice) {
			elements.confirmDialogNoticeTitle.textContent = noticeTitle || '请注意';
			elements.confirmDialogNoticeText.textContent = notice;
			elements.confirmDialogNotice.hidden = false;
		} else elements.confirmDialogNotice.hidden = true;
		elements.confirmDialogAccept.textContent = acceptLabel;
		elements.confirmDialogAccept.classList.toggle('danger-button', danger);
		elements.confirmDialogAccept.classList.toggle('publish-button', !danger);
		elements.confirmDialogSave.hidden = !saveLabel;
		elements.confirmDialogSave.textContent = saveLabel || '保存草稿并继续';
		elements.confirmDialog.dataset.accepted = 'false';
		elements.confirmDialog.dataset.choice = 'cancel';
		confirmDialogResolve = resolve;
		elements.confirmDialog.showModal();
		requestAnimationFrame(() => (saveLabel ? elements.confirmDialogSave : elements.confirmDialogAccept).focus());
	});

elements.confirmDialogAccept.addEventListener('click', () => {
	elements.confirmDialog.dataset.accepted = 'true';
	elements.confirmDialog.dataset.choice = 'accept';
	elements.confirmDialog.close();
});

elements.confirmDialogSave.addEventListener('click', () => {
	elements.confirmDialog.dataset.choice = 'save';
	elements.confirmDialog.close();
});

elements.confirmDialog.addEventListener('close', () => {
	const resolve = confirmDialogResolve;
	confirmDialogResolve = null;
	if (!resolve) return;
	const accepted = elements.confirmDialog.dataset.accepted === 'true';
	const choice = elements.confirmDialog.dataset.choice;
	resolve(elements.confirmDialogSave.hidden ? accepted : choice === 'save' ? 'save' : accepted ? 'accept' : 'cancel');
});

// 各处“有尚未保存的修改”共用的确认文案。
const confirmUnsavedChanges = (question) => confirmAction({
	title: '当前有尚未保存的修改',
	message: question,
	notice: '确定继续后，这些修改不会被保存；也可以先取消，回到编辑页保存草稿。',
	acceptLabel: '放弃修改并继续',
	danger: true,
});

// 离开编辑页的三选：保存并继续 / 继续编辑 / 放弃本次未保存修改。
const confirmUnsavedChoices = (question) => confirmAction({
	title: '当前有尚未保存的修改',
	message: question,
	notice: '可以先保存草稿再离开；放弃只丢本次未保存的修改，已保存草稿仍会保留。',
	acceptLabel: '放弃修改并继续',
	danger: true,
	saveLabel: '保存草稿并继续',
});

// 统一的离开前处理：返回 true 表示可以离开（已保存或已放弃），false 表示留在当前页面。
const resolveUnsavedBeforeLeave = async (question) => {
	if (!hasUnsavedChanges()) return true;
	if (state.dirty) {
		if (['saving', 'saving-auto'].includes(state.savePhase) || activeOperation) {
			showToast('正在保存，请稍候再离开。', true);
			return false;
		}
		const choice = await confirmUnsavedChoices(question);
		if (choice === 'cancel') return false;
		if (choice === 'accept') {
			state.dirty = false;
			state.translation.dirty = false;
			setSavePhase('');
			return true;
		}
		try {
			await saveDraft();
			return !hasUnsavedChanges();
		} catch (error) {
			showToast(`尚未保存成功：${error.message}；仍在当前页面，输入已保留。`, true);
			return false;
		}
	}
	// 只有译文未保存时保持原有两选：译文独立保存，不混入档案草稿流程。
	return confirmUnsavedChanges(question);
};

let activeOperation = null;
let pendingWriteReview = null;

const operationCancelledError = () => {
	const error = new Error('操作已取消，页面中填写的内容仍然保留。');
	error.name = 'OperationCancelledError';
	error.cancelled = true;
	return error;
};

const throwIfOperationCancelled = (operation) => {
	if (operation?.controller.signal.aborted || operation?.cancelRequested) throw operationCancelledError();
};

const beginCancellableOperation = (kind, title, detail) => {
	if (activeOperation) throw new Error('已有一项操作正在进行，请稍候。');
	activeOperation = {
		// 保存草稿沿用本次编辑会话的父编号：失败重试可以直接沿用仍有效的已暂存图片令牌。
		id: ['save-draft', 'publish'].includes(kind) ? (state.saveOperationId ||= crypto.randomUUID()) : crypto.randomUUID(),
		kind, controller: new AbortController(), cancelRequested: false,
	};
	setBusy(true, title, detail, { cancellable: true });
	return activeOperation;
};

// 自动保存使用的静默操作：同样进入服务端写入保护队列，但不遮挡页面、不打断输入。
const beginQuietOperation = (kind) => {
	if (activeOperation) return null;
	activeOperation = {
		id: kind === 'save-draft' ? (state.saveOperationId ||= crypto.randomUUID()) : crypto.randomUUID(),
		kind, controller: new AbortController(), cancelRequested: false, quiet: true,
	};
	return activeOperation;
};

const updateCancellableOperation = (operation, title, detail) => {
	if (activeOperation !== operation) return;
	setBusy(true, title, detail, { cancellable: true, cancelPending: operation.cancelRequested });
};

const finishCancellableOperation = (operation) => {
	if (activeOperation !== operation) return;
	activeOperation = null;
	setBusy(false);
};

const readApiJson = async (response) => {
	const contentType = response.headers.get('content-type') ?? '';
	if (!contentType.includes('application/json')) {
		if (response.redirected || response.status === 401 || response.status === 403) {
			const error = new Error('登录状态已失效，请重新登录后再核对保存结果。');
			error.code = 'AUTH_EXPIRED';
			throw error;
		}
		throw new Error('管理服务返回了无法识别的内容，请刷新页面重试。');
	}
	return response.json();
};

// —— 保存状态持续显示（第三阶段）——
// 保存结果不再只靠转瞬即逝的提示：状态栏与底部操作栏持续显示当前保存阶段，
// 失败、断网、登录失效和版本冲突都保留文字说明和可执行的下一步。
const saveStatusTimeLabel = () => new Intl.DateTimeFormat('zh-CN', {
	timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit',
}).format(new Date());
const savePhaseIsProblem = () => ['failed', 'offline', 'auth', 'conflict', 'unknown', 'pending-images'].includes(state.savePhase);
const describeSaveState = () => {
	const draftLabel = state.adminMode === 'online' ? '线上草稿' : '本机草稿';
	switch (state.savePhase) {
		case 'saving': return '正在保存草稿…';
		case 'saving-auto': return '正在自动保存…';
		case 'saved': return `已保存到${draftLabel} · ${state.savePhaseDetail}`;
		case 'incomplete': return state.savePhaseDetail;
		case 'pending-images': return state.confirmedPublicationCopies
			? '有图片待上传，保存草稿时一起上传'
			: '有图片待上传，请先确认发布副本';
		case 'failed': return `尚未保存：${state.savePhaseDetail || '保存未完成'}；修改保留在本页，请核对后点“保存草稿”重试`;
		case 'offline': return '尚未保存：网络连接中断；修改保留在本页，网络恢复后需重新核对';
		case 'auth': return '需要重新登录，当前修改尚未保存；请在同一浏览器另开登录页，返回后先核对再保存';
		case 'conflict': return '此档案已在其他页面更新；当前输入已保留，请核对差异，不能直接覆盖';
		case 'unknown': return '请求已发出，正在核对是否保存成功；请先核对结果，不要重复提交';
		case 'unknown-cleared': return '上次保存已确认成功；请刷新或重新打开档案核对最新内容';
		default: return '';
	}
};
const setSavePhase = (phase, detail = '') => {
	state.savePhase = phase;
	state.savePhaseDetail = detail;
	state.savePhaseAt = Date.now();
	updateHeader();
};
// 每次用户实际修改都推进编辑序号：保存只确认当时的快照，保存期间的继续输入不算作已保存。
const noteRecordEdit = () => {
	state.editSequence += 1;
	state.publicationReview = null;
	state.publicationResult = null;
	state.lastInputAt = Date.now();
	if (['saving', 'saving-auto', 'saved', 'failed', 'offline', 'pending-images', 'incomplete'].includes(state.savePhase)) {
		state.savePhase = '';
		state.savePhaseDetail = '';
	}
};

const replayedOperationError = (data) => {
	const error = new Error('这项操作已经执行过，当前输入已保留。请先刷新核对已保存结果，再决定下一步。');
	error.code = 'OPERATION_REPLAYED';
	error.operation = data.operation;
	return error;
};

const apiPost = async (url, payload, options = {}) => {
	const managedWrite = ['/api/save-draft', '/api/publish', '/api/withdraw-record', '/api/restore-withdrawn', '/api/restore-recycle', '/api/restore-history'].includes(url) || /^\/api\/admin\/translations\/.+\/(save|publish)\?/.test(url);
	if (managedWrite && pendingWriteReview) throw new Error(`上次写入结果尚待核对，当前输入已保留，本页不会再次执行。请刷新核对。操作编号：${pendingWriteReview.operationId}`);
	if (managedWrite && state.writeProtocol !== 2) throw new Error('当前管理服务尚未启用写入保护，请更新并重启管理服务，再刷新页面核对。当前输入已保留。');
	if (['/api/save-draft', '/api/publish', '/api/withdraw-record', '/api/restore-withdrawn', '/api/restore-recycle', '/api/restore-history'].includes(url)) {
		if (!(url === '/api/save-draft' && payload.isNew && payload.expectedRevision === 'new') && !/^[a-f0-9]{64}$/.test(payload.expectedRevision ?? '')) {
			throw new Error('当前页面缺少档案版本，已停止保存。请保留输入并刷新核对当前档案。');
		}
	}
	const operationId = options.operation?.id ?? crypto.randomUUID();
	const stepId = options.stepId ?? crypto.randomUUID();
	const recoveryRequest = { operationId, stepId, url, payload: JSON.parse(JSON.stringify(payload)), recovery: options.recovery };
	let response;
	try { response = await fetch(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'X-LJM-Admin-Request': '1',
			'X-LJM-Operation-Id': operationId,
			'X-LJM-Step-Id': stepId,
		},
		body: JSON.stringify(payload),
		...(options.operation ? { signal: options.operation.controller.signal } : {}),
	}); } catch (error) {
		if (!managedWrite) throw error;
		pendingWriteReview = recoveryRequest;
		const message = new Error(`尚未收到写入结果，当前输入已保留，本页不会重新执行。可点“核对保存结果”查询服务器记录。操作编号：${operationId}`);
		message.code = 'RESULT_UNKNOWN';
		throw message;
	}
	let data;
	try { data = await readApiJson(response); }
	catch (error) {
		if (managedWrite) pendingWriteReview = recoveryRequest;
		throw error;
	}
	if (!response.ok) {
		const error = new Error(data.error ?? '管理操作没有完成。');
		error.issues = data.issues ?? [];
		error.cancelled = Boolean(data.cancelled);
		error.code = [401, 403].includes(response.status) ? 'AUTH_EXPIRED' : data.code;
		error.operation = data.operation;
		throw error;
	}
	if (data.replayed) {
		if (managedWrite) pendingWriteReview = recoveryRequest;
		throw replayedOperationError(data);
	}
	if (options.operation && data.operation) options.operation.lastCompleted = data.operation;
	return data;
};

const cancelActiveOperation = async () => {
	const operation = activeOperation;
	if (!operation || operation.cancelRequested) return;
	operation.cancelRequested = true;
	updateCancellableOperation(operation, '正在核对取消结果…', '等待服务确认当前步骤是否已完成，请保留页面');
	try {
		const result = await apiPost('/api/cancel-operation', { operationId: operation.id });
		operation.cancelResult = result;
		const mainStep = [...(result.operations ?? [])].reverse().find((entry) => entry.kind === operation.kind);
		if (mainStep?.status === 'succeeded') showToast('当前步骤已经完成，取消请求没有撤销成功结果。请核对保存或发布状态。');
		else if (mainStep?.status === 'needs_review') showToast('当前步骤的结果需要人工核对，尚不能确认已取消。请保留页面并刷新核对。', true);
	} catch {
		showToast('尚未收到取消结果，不能确认已停止。请保留页面并核对操作结果。', true);
	}
};

const isOperationCancellation = (error, operation = null) =>
	Boolean(error?.cancelled || error?.name === 'OperationCancelledError') &&
	!['succeeded', 'needs_review'].includes(error?.operation?.status);

const operationErrorMessage = (error, operation = null) => {
	if (!isOperationCancellation(error, operation)) return error.message;
	const completed = operation?.lastCompleted;
	if (completed?.kind === 'save-draft' && completed.status === 'succeeded') return '草稿已保存；后续步骤已停止，请核对当前草稿。';
	return '当前步骤已取消，填写内容仍保留在当前页面。';
};

const expectedRecordRevision = (itemId = state.current?.core?.item_id) => {
	const record = state.current?.core?.item_id === itemId ? state.current : state.records.find((entry) => entry.core.item_id === itemId);
	return record?._admin?.revision;
};

const isWithdrawn = () => state.current?.core?.record_status === 'WDR' && !state.current?._admin?.hasDraft;

const refreshInboxPendingBadge = async () => {
	try {
		const [contactsResponse, submissionsResponse] = await Promise.all([
			fetch('/api/admin/contacts', { cache: 'no-store' }),
			fetch('/api/admin/submissions', { cache: 'no-store' }),
		]);
		if (!contactsResponse.ok || !submissionsResponse.ok) return;
		const contactsData = await readApiJson(contactsResponse);
		const submissionsData = await readApiJson(submissionsResponse);
		const pendingContacts = (contactsData.contacts ?? []).filter((record) => record.status === 'received').length;
		const pendingSubmissions = (submissionsData.submissions ?? []).filter((record) => record.status === 'pending').length;
		const parts = [];
		if (pendingContacts > 0) parts.push(`待处理来信 ${pendingContacts}`);
		if (pendingSubmissions > 0) parts.push(`待审核投稿 ${pendingSubmissions}`);
		elements.brandPending.textContent = parts.join(' · ');
		elements.brandPending.hidden = parts.length === 0;
	} catch {
		// 计数读取失败时不影响档案管理主流程，标记保持隐藏。
	}
};
const recordIsWithdrawn = (record) => record?.core?.record_status === 'WDR' && !record?._admin?.hasDraft;
const statusLabel = (record) => {
	return getManagementStatus(record);
};

const recordStatusTone = (record) => {
	if (recordIsWithdrawn(record)) return 'withdrawn';
	if (record._admin?.hasDraft) return 'draft';
	if (record._admin?.issues?.length) return 'attention';
	if (record.core.use_status === 'U3') return 'published';
	return 'neutral';
};

const recordDecade = (record) => {
	return getDecade(record?.core?.date_display) ?? '';
};

const recordsInCurrentStatusTab = () => state.records.filter((record) =>
	state.recordStatusFilter === 'withdrawn' ? recordIsWithdrawn(record) : !recordIsWithdrawn(record));

const filteredRecords = () => {
	const words = state.search.trim().toLocaleLowerCase('zh-CN').split(/\s+/).filter(Boolean);
	let records = recordsInCurrentStatusTab();
	if (state.recordOpenAlbum) {
		records = records.filter((record) => recordAlbumId(record) === state.recordOpenAlbum);
	}
	if (state.recordBrowseMode === 'album-only') records = records.filter((record) => recordAlbumId(record));
	if (state.recordTypeFilter) {
		records = records.filter((record) => record.core.object_type === state.recordTypeFilter);
	}
	if (state.recordDecadeFilter) {
		records = state.recordDecadeFilter === 'unknown'
			? records.filter((record) => !recordDecade(record))
			: records.filter((record) => recordDecade(record) === state.recordDecadeFilter);
	}
	if (state.recordQuickStatus) {
		records = records.filter((record) => statusLabel(record) === state.recordQuickStatus);
	}
	if (state.recordAlbumFilter.trim()) {
		const wantedAlbum = state.recordAlbumFilter.trim();
		records = records.filter((record) => recordAlbumId(record) === wantedAlbum);
	}
	const filters = state.recordFilters;
	const queryById = new Map(state.query.records.map((record) => [record.item_id, record]));
	return records.filter((record) => {
		const core = record.core;
		const category = (state.standards?.archiveCategories?.categories ?? [])
			.find((entry) => entry.object_types.includes(core.object_type));
		if (filters.category && category?.slug !== filters.category) return false;
		if (filters.research && core.research_status !== filters.research) return false;
		if (filters.evidence && core.evidence_level !== filters.evidence) return false;
		if (filters.rights && core.rights_status !== filters.rights) return false;
		if (filters.imageStatus && queryById.get(core.item_id)?.publication_structure_status !== filters.imageStatus) return false;
		const haystack = [core.item_id, core.collection_code, core.batch_id, core.title,
			core.object_type, queryCodeLabel('object_type', core.object_type), category?.label,
			core.date_display, core.country, core.province, core.city, core.district, core.specific_place,
			core.source_name, core.source_place, ...(core.people ?? []), ...(core.organizations ?? []),
			...(core.themes ?? []), ...(core.event_scene ?? [])].filter(Boolean).join(' ').toLocaleLowerCase('zh-CN');
		return words.every((word) => haystack.includes(word));
	});
};

const chineseCollator = new Intl.Collator('zh-CN');

const recordAlbumId = (record) => {
	const value = record?.core?.album_id;
	if (albumAwareObjectTypes.has(record?.core?.object_type) && typeof value === 'string' &&
		!/[\u0000-\u001f\u007f-\u009f]/.test(value) && value.trim()) return value.trim();
	return correspondenceIndex.forRecord(record)?.id || '';
};

const compareAlbumRecords = (left, right) =>
	Number(right.core.object_type === 'ALB') - Number(left.core.object_type === 'ALB') ||
	(left.core.object_type === 'LET' && right.core.object_type === 'LET'
		? String(left.core.date_start || left.core.date_display || '').localeCompare(String(right.core.date_start || right.core.date_display || '')) : 0) ||
	compareAlbumPositions(left.core.original_position, right.core.original_position) ||
	chineseCollator.compare(String(left.core.title ?? ''), String(right.core.title ?? '')) ||
	String(left.core.item_id).localeCompare(String(right.core.item_id));

// 调用者传入正常或撤销分区的记录，绝不把两个分区或正式版、草稿重复相加。
const buildAdminAlbumGroups = (records) => {
	const groups = new Map();
	for (const record of records) {
		const albumId = recordAlbumId(record);
		if (!albumId) continue;
		const group = groups.get(albumId) ?? { albumId, members: [], albums: [], photos: [], letters: [] };
		group.members.push(record);
		if (record.core.object_type === 'ALB') group.albums.push(record);
		else if (record.core.object_type === 'PHO') group.photos.push(record);
		else if (record.core.object_type === 'LET') group.letters.push(record);
		groups.set(albumId, group);
	}
	for (const group of groups.values()) {
		group.members.sort(compareAlbumRecords);
		group.albums.sort(compareAlbumRecords);
		group.photos.sort(compareAlbumRecords);
		group.letters.sort(compareAlbumRecords);
		group.topic = correspondenceIndex.forId(group.albumId);
		group.recordCountLabel = group.topic
			? (group.letters.length === group.members.length ? `${group.members.length} 件信件档案` : `${group.members.length} 件通信档案`)
			: `${group.photos.length} 件照片档案`;
		group.title = group.topic?.title || group.albums[0]?.core.title || `相册 ${group.albumId}`;
	}
	return groups;
};

const recordBrowserEntries = (records, tabRecords) => {
	if (state.recordBrowseMode === 'records' || state.recordOpenAlbum) {
		return records.map((record) => ({ kind: 'record', record }));
	}
	const groups = buildAdminAlbumGroups(tabRecords);
	const matchedGroups = buildAdminAlbumGroups(records);
	const seen = new Set();
	return records.flatMap((record) => {
		const albumId = recordAlbumId(record);
		if (!albumId) return [{ kind: 'record', record }];
		if (seen.has(albumId)) return [];
		seen.add(albumId);
		return [{ kind: 'album', group: groups.get(albumId), matchedCount: matchedGroups.get(albumId).members.length }];
	});
};

const albumUsageMap = () => {
	const usage = new Map();
	for (const [albumId, group] of buildAdminAlbumGroups(state.records.filter((record) => !recordIsWithdrawn(record)))) {
		if (group.topic) continue;
		usage.set(albumId, { count: group.members.length, photoCount: group.photos.length,
			hasAlbumRecord: Boolean(group.albums.length), title: group.albums[0]?.core.title || '' });
	}
	return usage;
};

const albumFieldContext = (value) => {
	const albumId = String(value ?? '').trim();
	const usage = albumUsageMap();
	const currentType = state.current?.core?.object_type;
	if (!albumId) {
		return usage.size ? { message: `已有 ${usage.size} 个相册编号，可从下拉建议沿用，也可直接填写新编号。` } : null;
	}
	const siblings = state.records.filter((record) => record.core.item_id !== state.current?.core?.item_id &&
		!recordIsWithdrawn(record) && albumAwareObjectTypes.has(record.core.object_type) &&
		String(record.core.album_id ?? '').trim() === albumId);
	if (currentType === 'ALB') {
		return { message: siblings.length ? `同册已有 ${siblings.length} 件档案。` : '相册总档案：同册照片填写同一编号后即归入本册。' };
	}
	const hasAlbumRecord = siblings.some((record) => record.core.object_type === 'ALB');
	if (!siblings.length) return { message: '新相册编号；整理时建议再补一条相册（ALB）总档案。' };
	if (!hasAlbumRecord) return { message: `同编号已有 ${siblings.length} 件档案，但还没有相册（ALB）总档案。`, warning: true };
	return { message: `同册已有 ${siblings.length} 件档案。` };
};

const albumIdSuggestionsDatalist = () => {
	const usage = albumUsageMap();
	if (!usage.size) return '';
	const options = [...usage.entries()].sort((left, right) => left[0].localeCompare(right[0]))
		.map(([albumId, entry]) => `<option value="${escapeHtml(albumId)}">${escapeHtml(`${entry.title || '暂无总档案'} · ${entry.photoCount} 件照片档案`)}</option>`)
		.join('');
	return `<datalist id="album-id-suggestions">${options}</datalist>`;
};

const normalizeRecordItemDate = (value) => {
	const match = String(value ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
	return match ? match[0] : '';
};

const recordItemDateSortKey = (record) => {
	const core = record?.core ?? {};
	const dateStart = normalizeRecordItemDate(core.date_start);
	if (dateStart) return dateStart;
	const displayYear = String(core.date_display ?? '').match(/\d{4}/)?.[0];
	if (displayYear) return `${displayYear}-01-01`;
	return normalizeRecordItemDate(core.date_end);
};

const compareRecordsByItemDate = (left, right) => {
	const leftDate = recordItemDateSortKey(left);
	const rightDate = recordItemDateSortKey(right);
	if (leftDate && rightDate && leftDate !== rightDate) return rightDate.localeCompare(leftDate);
	if (leftDate && !rightDate) return -1;
	if (!leftDate && rightDate) return 1;
	return chineseCollator.compare(String(left.core.item_id ?? ''), String(right.core.item_id ?? ''));
};

const sortedRecords = (records) => {
	const sorted = [...records];
	switch (state.recordSort) {
		case 'updated-asc':
			sorted.sort((left, right) => String(left.core.updated_date ?? left.core.created_date ?? '')
				.localeCompare(String(right.core.updated_date ?? right.core.created_date ?? '')));
			break;
		case 'decade-asc':
			sorted.sort((left, right) => String(recordDecade(left) || '9999').localeCompare(String(recordDecade(right) || '9999')));
			break;
		case 'accession-desc':
			sorted.sort((left, right) => String(right.core.accession_date ?? right.core.created_date ?? '')
				.localeCompare(String(left.core.accession_date ?? left.core.created_date ?? '')));
			break;
		case 'item-date-desc':
			sorted.sort(compareRecordsByItemDate);
			break;
		case 'id-asc':
			sorted.sort((left, right) => chineseCollator.compare(String(left.core.item_id ?? ''), String(right.core.item_id ?? '')));
			break;
		case 'title-asc':
			sorted.sort((left, right) => chineseCollator.compare(String(left.core.title ?? ''), String(right.core.title ?? '')));
			break;
		default:
			sorted.sort((left, right) => String(right.core.updated_date ?? right.core.created_date ?? '')
				.localeCompare(String(left.core.updated_date ?? left.core.created_date ?? '')));
	}
	return sorted;
};

const queryCodeLabel = (dictionaryKey, code) => {
	if (!code) return '未填写';
	const resolvedKey = ({ evidence_level: 'evidence', rights_status: 'rights' })[dictionaryKey] ?? dictionaryKey;
	return state.dictionary.get(resolvedKey)?.find((entry) => entry.code === code)?.label ?? code;
};

const queryStatusLabel = (record) => {
	return getManagementStatus(record);
};

const queryStructureLabel = (status) => ({
	complete: '结构完整', warning: '需要检查', missing: '没有发布图片',
})[status] ?? '状态未知';


const queryOptionMarkup = (records, field, currentValue, dictionaryKey) =>
	[...new Set(records.map((record) => record[field]).filter(Boolean))]
		.sort((left, right) => compareReferenceValues(left, right,
			(state.dictionary.get(({ evidence_level: 'evidence', rights_status: 'rights' })[dictionaryKey] ?? dictionaryKey) ?? []).map((entry) => entry.code)))
		.map((value) => `<option value="${escapeHtml(value)}" ${value === currentValue ? 'selected' : ''}>${escapeHtml(queryCodeLabel(dictionaryKey, value))}</option>`)
		.join('');

const renderQueryDetails = (record) => {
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


const loadQueryRecords = async () => {
	if (state.query.loading) return;
	const generation = ++state.query.generation;
	state.query.loading = true;
	state.query.error = '';
	syncRecordReferenceData();
	try {
		const response = await fetch('/api/query-records');
		const data = await readApiJson(response);
		if (!response.ok) throw new Error(data.error ?? '结构化资料读取失败。');
		if (generation !== state.query.generation) return;
		state.query.records = data.records ?? [];
		state.query.loaded = true;
	} catch (error) {
		if (generation === state.query.generation) state.query.error = error.message || '结构化资料读取失败。';
	} finally {
		if (generation === state.query.generation) {
			state.query.loading = false;
			renderRecordList();
			syncRecordReferenceData();
		}
	}
};

// “本组至少一项”不等于每个候选字段必填。已由批次等字段满足的分组，
// 不应再把空的相册号、系列号、关联号全部显示出来；未满足时仍保留填写入口。
const requiredCoreFieldsForVisibility = () => new Set(
	(currentCollectionRules()?.required_dimensions ?? []).flatMap((dimension) => {
		const satisfied = (dimension.fields ?? []).some((field) =>
			hasMeaningfulValue(collectionRuleFieldValue(dimension.dimension_code, field)));
		return [...(dimension.code_fields ?? []), ...(!satisfied ? dimension.fields ?? [] : [])];
	}).map(normalizeRuleField).filter((field) => field.scope === 'core').map((field) => field.field_code),
);

const renderRecordReference = () => {
	if (state.query.loading) return '<p role="status">正在读取资料与图片结构…</p>';
	if (state.query.error) return `<p role="status">${escapeHtml(state.query.error)}</p><button class="quiet-button" data-query-action="refresh" type="button">重新读取</button>`;
	const record = state.query.records.find((entry) => entry.item_id === state.activeId);
	return state.query.loaded ? renderQueryDetails(record) : '<p>展开后读取资料与图片结构，不会修改档案。</p>';
};

const syncRecordReferenceData = () => {
	const imageFilter = document.querySelector('#record-image-filter');
	imageFilter.disabled = !state.query.loaded || state.query.loading;
	elements.recordQueryState.textContent = state.query.loading ? '正在读取图片结构…'
		: state.query.error || (state.query.loaded ? '图片结构已读取，只用于筛选和速览。' : '展开后读取图片结构。');
	elements.recordQueryRefresh.disabled = state.query.loading;
	const reference = elements.editorSurface.querySelector('[data-record-reference-body]');
	if (reference) reference.innerHTML = renderRecordReference();
};

const recordImages = (record) => (record.core.publication_file_path ?? []).map((publicPath, index) => {
	const parts = publicPath.split('/').filter(Boolean);
	const imageItemId = parts.at(-2);
	const filename = parts.at(-1);
	return {
		id: `existing-${index}-${filename}`, kind: 'existing', filename,
		previewUrl: `/api/image/${encodeURIComponent(imageItemId)}/${encodeURIComponent(filename)}?variant=preview`,
		thumbnailUrl: `/api/image/${encodeURIComponent(imageItemId)}/${encodeURIComponent(filename)}?variant=thumb`,
		description: record.public_view?.image_descriptions?.[index] ?? '',
		homepageCover: record.public_view?.homepage_cover?.image === publicPath,
	};
});

// 选图依附于图片本身，重排不改变选择；请求只发送快照索引，由服务端映射正式文件名。
const homepageCoverRequest = (images) => {
	const index = images.findIndex((image) => image.homepageCover);
	return { imageIndex: index < 0 ? null : index, promote: index >= 0 && Boolean(images[index].homepageCoverToken) };
};

const chooseHomepageCover = (imageId) => {
	if (!state.current || isWithdrawn()) return false;
	const selected = imageId === null ? null : state.images.find((image) => image.id === imageId);
	if (imageId !== null && !selected) return false;
	if (!selected && !state.images.some((image) => image.homepageCover)) return false;
	// 用户另选或取消封面后，撤销旧图片的移除不能再带回上次的指定。
	for (const removed of state.pendingRemovedImages) {
		delete removed.homepageCover;
		delete removed.homepageCoverToken;
	}
	for (const image of state.images) {
		image.homepageCover = image === selected;
		delete image.homepageCoverToken;
	}
	// 重新点击同一图片也算本人重新指定；后端使用自己的时间，不能由浏览器填写时间戳。
	if (selected) selected.homepageCoverToken = crypto.randomUUID();
	return true;
};

const acknowledgeHomepageCoverSave = (snapshotImages, savedRecord) => {
	const sent = snapshotImages.find((image) => image.homepageCover);
	const live = state.images.find((image) => image.homepageCover);
	if (sent?.id !== live?.id || sent?.homepageCoverToken !== live?.homepageCoverToken) return;
	if (live) delete live.homepageCoverToken;
	if (savedRecord.public_view?.homepage_cover) state.current.public_view.homepage_cover = deepClone(savedRecord.public_view.homepage_cover);
	else delete state.current.public_view.homepage_cover;
};

const fallbackImageDescription = (record, image, index, total) => {
	const title = record?.core?.title?.trim() || '藏品';
	const filename = (image.filename ?? image.file?.name ?? '').toLocaleLowerCase('en-US');
	if (total === 1) return `${title}的档案图片`;
	if (filename.startsWith('front-')) return `${title}，正面`;
	if (filename.startsWith('back-')) return `${title}，背面`;
	return `${title}，细节图 ${index + 1}`;
};

const displayedImageDescription = (record, image, index, total) =>
	image.description?.trim() || fallbackImageDescription(record, image, index, total);

// 维护任务分三层，对应维护概览的三个分组：
//   urgent  需要立即处理：发布检查失败、图片缺失等会阻止正式发布的问题；
//   fill    现在可以补齐：公开简介、图片说明、备份与复核登记等可以直接填写的内容；
//   longterm 长期研究事项：年代待考、来源待核验等，无法考证是档案工作的正常状态，用于持续跟踪。
// 每条任务都带上 tab 和 field，点击后可直接定位到对应字段。
const maintenanceTasksForRecord = (record) => {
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

const renderRecordOverview = (record) => {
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
	const tasks = maintenanceTasksForRecord(record);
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
			<div data-record-reference-body>${renderRecordReference()}</div>
		</details>
	</div>`;
};

const getMaintenanceOverview = () => {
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

const syncRecordToolOptions = (tabRecords) => {
	const typeLabels = new Map((state.dictionary.get('object_type') ?? []).map((entry) => [entry.code, entry.label]));
	const categories = state.standards?.archiveCategories?.categories ?? [];
	const types = getArchiveTypeOrder(categories).filter((type) => typeLabels.has(type));
	elements.recordTypeFilter.innerHTML = `<option value="">全部精确类型</option>${types
		.map((value) => `<option value="${escapeHtml(value)}" ${value === state.recordTypeFilter ? 'selected' : ''}>${escapeHtml(typeLabels.get(value) ?? value)}（${escapeHtml(value)}）</option>`)
		.join('')}`;
	const decades = getDecadeOptions([...tabRecords.map((record) => record.core.date_display), state.recordDecadeFilter]);
	elements.recordDecadeFilter.innerHTML = `<option value="">全部年代</option>${decades
		.map(({ value, label }) => `<option value="${escapeHtml(value)}" ${value === state.recordDecadeFilter ? 'selected' : ''}>${escapeHtml(label)}</option>`)
		.join('')}`;
	const statuses = managementStatusOrder.filter((status) => status === state.recordQuickStatus || tabRecords.some((record) => statusLabel(record) === status));
	elements.recordQuickStatusFilter.innerHTML = `<option value="">全部状态</option>${statuses
		.map((value) => `<option value="${escapeHtml(value)}" ${value === state.recordQuickStatus ? 'selected' : ''}>${escapeHtml(value)}</option>`)
		.join('')}`;
	const albumGroups = buildAdminAlbumGroups(tabRecords);
	elements.recordAlbumOptions.innerHTML = [...albumGroups.entries()].sort((left, right) => left[0].localeCompare(right[0]))
		.map(([albumId, group]) => `<option value="${escapeHtml(albumId)}">${escapeHtml(`${group.title} · ${group.recordCountLabel}`)}</option>`)
		.join('');
	if (elements.recordAlbumFilter.value !== state.recordAlbumFilter) elements.recordAlbumFilter.value = state.recordAlbumFilter;
	for (const [filter, field, dictionary, emptyLabel] of [
		['research', 'research_status', 'research_status', '全部状态'],
		['evidence', 'evidence_level', 'evidence_level', '全部等级'],
		['rights', 'rights_status', 'rights_status', '全部状态'],
	]) {
		const control = document.querySelector(`[data-record-filter="${filter}"]`);
		const values = tabRecords.map((record) => record.core);
		if (state.recordFilters[filter] && !values.some((core) => core[field] === state.recordFilters[filter])) values.push({ [field]: state.recordFilters[filter] });
		control.innerHTML = `<option value="">${emptyLabel}</option>${queryOptionMarkup(values, field, state.recordFilters[filter], dictionary)}`;
	}
	document.querySelector('#record-category-filter').innerHTML = '<option value="">全部分类</option>' + getArchiveCategoryOptions(categories).map((category) =>
		`<option value="${escapeHtml(category.value)}" ${category.value === state.recordFilters.category ? 'selected' : ''}>${escapeHtml(category.label)}</option>`).join('');
	document.querySelector('#record-image-filter').value = state.recordFilters.imageStatus;
	const advancedCount = [state.recordTypeFilter, ...Object.entries(state.recordFilters).filter(([key]) => key !== 'category').map(([, value]) => value)].filter(Boolean).length;
	elements.recordAdvancedCount.textContent = advancedCount ? `已使用 ${advancedCount} 项` : '精确类型、研究与权利';
};

const refreshAlbumBrowserActions = () => {
	const button = elements.recordAlbumContext.querySelector('[data-album-browser-action="new-photo"]');
	if (button) {
		const duplicateAlbums = (buildAdminAlbumGroups(recordsInCurrentStatusTab()).get(state.recordOpenAlbum)?.albums.length ?? 0) > 1;
		button.disabled = state.recordStatusFilter === 'withdrawn' || state.isNew || hasUnsavedChanges() || duplicateAlbums;
		button.title = duplicateAlbums ? '同编号有多个总档案，请先核对后再新增。' : '先保存当前修改，再新增同册照片';
	}
};

const renderAlbumBrowserContext = (tabRecords) => {
	elements.recordAlbumContext.hidden = !state.recordOpenAlbum;
	if (!state.recordOpenAlbum) {
		elements.recordAlbumContext.innerHTML = '';
		return;
	}
	const group = buildAdminAlbumGroups(tabRecords).get(state.recordOpenAlbum);
	const topic = group?.topic;
	const parent = group?.albums.length === 1 ? group.albums[0] : null;
	elements.recordAlbumContext.innerHTML = `
		<button class="text-button" data-album-browser-action="back" type="button">← 返回总览</button>
		<strong>${escapeHtml(group?.title || `相册 ${state.recordOpenAlbum}`)}</strong>
		<small>${escapeHtml(state.recordOpenAlbum)} · 本册 ${group?.members.length ?? 0} 件档案</small>
		${topic ? `<p>${escapeHtml(topic.description)}</p>` : group?.albums.length > 1 ? '<p>同编号有多个总档案，请逐件核对。</p>' : !parent ? '<p>此分区尚无相册总档案。</p>' : ''}
		<div class="record-album-actions">
			${parent ? `<button class="text-button" data-album-browser-action="parent" data-id="${escapeHtml(parent.core.item_id)}" type="button">查看总档案</button>` : ''}
			${!topic && group?.members.length && state.recordStatusFilter !== 'withdrawn' ? '<button class="text-button" data-album-browser-action="new-photo" title="先保存当前修改，再新增同册照片" type="button">新增同册照片</button>' : ''}
		</div>`;
	refreshAlbumBrowserActions();
};

const renderRecordAlbumCard = (entry) => {
	const { group, matchedCount } = entry;
	const coverRecord = group.members.find((record) => recordImages(record).length);
	const image = coverRecord ? recordImages(coverRecord)[0] : null;
	const draftCount = group.members.filter((record) => record._admin?.hasDraft).length;
	return `<button class="record-card record-album-card" data-open-album="${escapeHtml(group.albumId)}" type="button">
		<span class="record-card-thumb">${image ? `<img src="${escapeHtml(image.thumbnailUrl || image.previewUrl)}" alt="" loading="lazy" decoding="async" />` : '<span aria-hidden="true">▤</span>'}</span>
		<span class="record-card-copy"><span class="record-card-title"><strong>${escapeHtml(group.title)}</strong><em class="record-status-chip">${group.topic ? '通信专题' : '相册'}</em></span>
		<span class="record-card-meta">本册 ${group.members.length} 件 · 当前命中 ${matchedCount} 件</span>
		<span class="record-card-meta">${group.recordCountLabel}${draftCount ? ` · ${draftCount} 件有草稿` : ''}${group.topic ? '' : group.albums.length > 1 ? ' · 总档案重复' : !group.albums.length ? ' · 暂无总档案' : ''}</span>
		<small>${escapeHtml(group.albumId)}</small></span>
	</button>`;
};

const renderRecordList = () => {
	const tabRecords = recordsInCurrentStatusTab();
	syncRecordToolOptions(tabRecords);
	const albumFilterActive = Boolean(state.recordOpenAlbum || state.recordAlbumFilter.trim());
	const records = sortedRecords(filteredRecords());
	if (albumFilterActive) {
		records.sort(compareAlbumRecords);
	}
	const entries = recordBrowserEntries(records, tabRecords);
	renderAlbumBrowserContext(tabRecords);
	elements.recordAlbumFilter.disabled = Boolean(state.recordOpenAlbum);
	elements.recordBrowseModes.querySelectorAll('[data-record-browse]').forEach((button) => {
		const active = button.dataset.recordBrowse === state.recordBrowseMode;
		button.classList.toggle('is-active', active);
		button.setAttribute('aria-pressed', String(active));
	});
	elements.recordBrowserNotice.hidden = !state.recordBrowseNotice;
	elements.recordBrowserNotice.textContent = state.recordBrowseNotice;
	const statusName = state.recordStatusFilter === 'withdrawn' ? '已撤销' : '正常';
	const activeConditions = [state.search.trim(), state.recordTypeFilter, state.recordDecadeFilter, state.recordQuickStatus, state.recordAlbumFilter.trim(), ...Object.values(state.recordFilters)]
		.filter(Boolean).length;
	elements.recordFiltersClear.hidden = !activeConditions;
	const albumCount = entries.filter((entry) => entry.kind === 'album').length;
	const summary = activeConditions
		? `${statusName}档案命中 ${records.length} / ${tabRecords.length} 件 · ${activeConditions} 个条件`
		: `${statusName}档案 ${records.length} 件`;
	elements.recordCount.textContent = state.recordOpenAlbum
		? `本册命中 ${records.length} / ${buildAdminAlbumGroups(tabRecords).get(state.recordOpenAlbum)?.members.length ?? 0} 件`
		: `${summary}${state.recordBrowseMode === 'albums' ? ` · 展示 ${albumCount} 册、${entries.length - albumCount} 件未归册档案` : state.recordBrowseMode === 'album-only' ? ` · 展示 ${albumCount} 册` : ''}`;
	const pageCount = Math.max(1, Math.ceil(entries.length / state.recordPageSize));
	state.recordPage = Math.min(Math.max(1, state.recordPage), pageCount);
	const startIndex = (state.recordPage - 1) * state.recordPageSize;
	const pageEntries = entries.slice(startIndex, startIndex + state.recordPageSize);
	elements.recordList.innerHTML = pageEntries.length ? pageEntries.map((entry) => {
		if (entry.kind === 'album') return renderRecordAlbumCard(entry);
		const { record } = entry;
		const image = recordImages(record)[0];
		const issueCount = maintenanceTasksForRecord(record).length;
		const typeLabel = queryCodeLabel('object_type', record.core.object_type);
		return `<button class="record-card ${record.core.item_id === state.activeId ? 'is-active' : ''}" data-id="${escapeHtml(record.core.item_id)}" type="button" aria-current="${record.core.item_id === state.activeId}">
			<span class="record-card-thumb">${image ? `<img src="${escapeHtml(image.thumbnailUrl || image.previewUrl)}" alt="" loading="lazy" decoding="async" />` : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h5" /></svg>'}</span>
			<span class="record-card-copy"><span class="record-card-title"><strong>${escapeHtml(record.core.title || '未命名藏品')}</strong><em class="record-status-chip is-${recordStatusTone(record)}">${escapeHtml(statusLabel(record))}</em></span>
			<span class="record-card-meta">${escapeHtml(typeLabel)} · ${escapeHtml(record.core.date_display || '年代未知')}${albumFilterActive && record.core.object_type !== 'LET' ? ` · ${escapeHtml(record.core.object_type === 'ALB' ? '整册资料' : String(record.core.original_position ?? '').trim() || '页序未填')}` : ''}</span>
			<small>${escapeHtml(record.core.item_id)}${issueCount ? ` <span class="record-issues">${issueCount} 项待处理</span>` : ''}</small></span>
		</button>`;
	}).join('') : `<div class="record-list-empty">${state.recordBrowseMode === 'album-only' ? '当前没有匹配的相册，可清除条件或切换到按册归集、逐件查看。' : activeConditions ? '当前搜索或筛选没有匹配记录，可以放宽部分条件' : `暂无${statusName}档案`}</div>`;
	elements.recordPagination.hidden = pageCount <= 1;
	elements.recordPagination.innerHTML = pageCount > 1 ? `
		<button class="record-page-button" data-record-page="${state.recordPage - 1}" type="button" ${state.recordPage === 1 ? 'disabled' : ''}>上一页</button>
		<span>第 ${state.recordPage} / ${pageCount} 页 · 每页 ${state.recordPageSize} 个入口</span>
		<button class="record-page-button" data-record-page="${state.recordPage + 1}" type="button" ${state.recordPage === pageCount ? 'disabled' : ''}>下一页</button>` : '';
};

// 相册导航只更新左侧浏览状态，不重开档案，也不触碰尚未保存的表单或译文。
const openRecordAlbum = (albumId, { clearFilters = false, status = state.recordStatusFilter } = {}) => {
	if (typeof albumId !== 'string' || !albumId.trim()) return;
	if (!state.recordOpenAlbum) state.recordAlbumReturnState = {
		search: state.search, recordTypeFilter: state.recordTypeFilter, recordDecadeFilter: state.recordDecadeFilter,
		recordQuickStatus: state.recordQuickStatus, recordAlbumFilter: state.recordAlbumFilter,
		recordFilters: { ...state.recordFilters }, recordSort: state.recordSort,
		recordStatusFilter: state.recordStatusFilter, recordPage: state.recordPage,
	};
	if (clearFilters) {
		state.search = ''; elements.recordSearch.value = '';
		state.recordTypeFilter = ''; state.recordDecadeFilter = ''; state.recordQuickStatus = '';
		state.recordAlbumFilter = '';
		state.recordFilters = { category: '', research: '', evidence: '', rights: '', imageStatus: '' };
	}
	state.recordOpenAlbum = albumId.trim();
	state.recordStatusFilter = status;
	state.recordPage = 1;
	state.recordBrowseNotice = '';
	renderRecordList(); renderWorkspaceNavigation(); setMobileRecordBrowserOpen(true);
};

const returnToRecordOverview = () => {
	if (state.recordAlbumReturnState) Object.assign(state, state.recordAlbumReturnState);
	state.recordOpenAlbum = '';
	state.recordAlbumReturnState = null;
	state.recordBrowseNotice = '';
	elements.recordSearch.value = state.search;
	elements.recordSort.value = state.recordSort;
	renderRecordList(); renderWorkspaceNavigation();
};

const renderWorkspaceNavigation = () => {
	const normalCount = state.records.filter((record) => !recordIsWithdrawn(record)).length;
	const withdrawnCount = state.records.length - normalCount;
	elements.recordsBadge.textContent = String(state.records.length);
	if (elements.homepageBadge) elements.homepageBadge.textContent = homepageDraftDirty() ? '待保存' : '主图';
	elements.maintenanceBadge.textContent = String(getMaintenanceOverview().attentionRecords);
	elements.normalRecordsBadge.textContent = String(normalCount);
	elements.withdrawnRecordsBadge.textContent = String(withdrawnCount);
	elements.draftsBadge.textContent = String(state.drafts.length);
	elements.recoveryBadge.textContent = String(state.recycleBin.length + state.history.length);
	document.querySelectorAll('.desk-nav-button[data-workspace]').forEach((button) => {
		const active = button.dataset.workspace === state.workspaceMode;
		button.classList.toggle('is-active', active);
		if (active) button.setAttribute('aria-current', 'page');
		else button.removeAttribute('aria-current');
	});
	document.body.dataset.workspace = state.workspaceMode;
	document.body.dataset.recordView = state.recordViewMode;
	const recordsWorkspaceActive = state.workspaceMode === 'records';
	elements.recordsPane.hidden = !recordsWorkspaceActive;
	elements.recordStatusNav.hidden = !recordsWorkspaceActive;
	document.querySelectorAll('[data-record-status]').forEach((button) => {
		const active = button.dataset.recordStatus === state.recordStatusFilter;
		button.classList.toggle('is-active', active);
		button.setAttribute('aria-pressed', String(active));
	});
	elements.mobileRecordBrowserToggle.hidden = !recordsWorkspaceActive;
	elements.recordBrowserContent.hidden = !recordsWorkspaceActive;
	if (recordsWorkspaceActive) {
		if (isMobileLayout()) setMobileRecordBrowserOpen(state.mobileScreen === 'list');
		const isCompactLayout = window.matchMedia('(max-width: 900px)').matches;
		elements.recordBrowserContent.setAttribute('aria-hidden', String(isCompactLayout && !elements.recordBrowserContent.classList.contains('is-open')));
	} else setMobileRecordBrowserOpen(false);
	syncMobileLayout();
};

const renderDraftCenter = () => {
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

const renderRecycleCenter = () => {
	if (!state.recycleBin.length) return '<div class="empty-state">图片回收区为空。这里不会永久删除图片。</div>';
	return `<div class="center-grid">${state.recycleBin.map((entry) => `
		<article class="center-card has-thumb"><img class="recycle-thumb" src="${escapeHtml(entry.preview_url)}" alt="回收图片预览" />
		<div><h4>${escapeHtml(entry.filename)}</h4><p>${escapeHtml(entry.item_id)} · 移入回收区于 ${escapeHtml(formatDateTime(entry.removed_at))}</p>
		<div class="issue-summary"><span class="issue-chip">恢复后只会生成草稿，不会直接公开</span></div></div>
		<div class="center-actions"><button class="quiet-button" data-center-action="restore-recycle" data-item-id="${escapeHtml(entry.item_id)}" data-entry-id="${escapeHtml(entry.entry_id)}" type="button">恢复到草稿</button></div>
		</article>`).join('')}</div>`;
};

const renderHistoryCenter = () => {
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

const renderRecoveryCenter = () => `<div class="recovery-workspace">
	<nav class="recovery-tabs" aria-label="历史与回收分区">
		<button type="button" data-recovery-tab="history" class="${state.recoveryTab === 'history' ? 'is-active' : ''}" aria-pressed="${state.recoveryTab === 'history'}">历史版本 <small>${state.history.length}</small></button>
		<button type="button" data-recovery-tab="recycle" class="${state.recoveryTab === 'recycle' ? 'is-active' : ''}" aria-pressed="${state.recoveryTab === 'recycle'}">图片回收区 <small>${state.recycleBin.length}</small></button>
	</nav>
	<section aria-label="${state.recoveryTab === 'history' ? '历史版本' : '图片回收区'}">
		${state.recoveryTab === 'history' ? renderHistoryCenter() : renderRecycleCenter()}
	</section>
</div>`;

const renderMaintenanceCenter = () => {
	const overview = getMaintenanceOverview();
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

const isPublicHomepageRecord = (record) => {
	const core = record?.core;
	if (!core) return false;
	const isPublic = record?._admin && typeof record._admin.officialPublished === 'boolean'
		? record._admin.officialPublished
		: (core.record_status === 'ACT' && core.privacy_level === 'G' && core.use_status === 'U3');
	return isPublic
		&& Array.isArray(core.publication_file_path)
		&& core.publication_file_path.length > 0;
};

const homepageRecordThumb = (record) => {
	const firstPath = record?.public_view?.homepage_cover?.image || record?.core?.publication_file_path?.[0] || '';
	const filename = String(firstPath).split('/').pop();
	if (!filename || !record?.core?.item_id) return '';
	return `/api/image/${encodeURIComponent(record.core.item_id)}/${encodeURIComponent(filename)}?variant=thumb`;
};

const homepageDraftDirty = () => {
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

const syncHomepageDraftFromSaved = (force = false) => {
	if (!force && homepageDraftDirty()) return;
	state.homepageDraft = {
		...state.homepageDraft,
		primaryItemId: state.homepageCurated.primaryItemId,
		selectedItemIds: [...(state.homepageCurated.selectedItemIds ?? [])],
		maxSelections: Number(state.homepageCurated.maxSelections ?? 3),
	};
};

const renderHomepageCenter = () => {
	const candidates = state.records.filter(isPublicHomepageRecord);
	const byId = new Map(candidates.map((record) => [record.core.item_id, record]));
	const draft = state.homepageDraft;
	const dirty = homepageDraftDirty();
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

const saveHomepageCuratedConfig = async () => {
	const payload = {
		primaryItemId: state.homepageDraft.primaryItemId,
		selectedItemIds: [...state.homepageDraft.selectedItemIds],
		maxSelections: Number(state.homepageDraft.maxSelections ?? 3),
	};
	setBusy(true, '正在更新首页封面并重新生成网站…', state.adminMode === 'online' ? '构建通过后将自动切换公开网站，请稍候' : '正在构建本地公开页面，请稍候');
	try {
		const result = await apiPost('/api/homepage-curated', payload);
		if (result.homepageCurated) state.homepageCurated = result.homepageCurated;
		syncHomepageDraftFromSaved(true);
		renderWorkspaceNavigation();
		renderWorkspaceCenter();
		showToast(state.adminMode === 'online' ? '首页封面已更新并正式上线。' : '首页封面已更新并完成本地网站重建。');
	} catch (error) {
		showToast(error.message || '更新首页封面失败。', true);
	} finally {
		setBusy(false);
	}
};

const renderWorkspaceCenter = () => {
	if (state.workspaceMode === 'homepage') elements.editorSurface.innerHTML = renderHomepageCenter();
	else if (state.workspaceMode === 'maintenance') elements.editorSurface.innerHTML = renderMaintenanceCenter();
	else if (state.workspaceMode === 'drafts') elements.editorSurface.innerHTML = renderDraftCenter();
	else if (state.workspaceMode === 'recovery') elements.editorSurface.innerHTML = renderRecoveryCenter();
};

const loadIntegrityReport = async ({ notify = false } = {}) => {
	if (state.integrityLoading) return;
	state.integrityLoading = true;
	if (state.workspaceMode === 'maintenance') renderWorkspaceCenter();
	try {
		const response = await fetch('/api/integrity-report', { cache: 'no-store' });
		const data = await readApiJson(response);
		if (!response.ok) throw new Error(data.error ?? '完整性巡检没有完成。');
		state.integrityReport = data.integrity ?? null;
		if (notify) showToast(state.integrityReport?.status === 'pass'
			? '完整性巡检已完成，发布层结构正常。'
			: '巡检已完成，请查看异常项目。', state.integrityReport?.status !== 'pass');
	} catch (error) {
		if (notify) showToast(error.message, true);
		else console.error(error);
	} finally {
		state.integrityLoading = false;
		if (state.workspaceMode === 'maintenance') renderWorkspaceCenter();
	}
};

const setWorkspaceMode = (mode) => {
	if (!['records', 'homepage', 'maintenance', 'drafts', 'recovery'].includes(mode)) return;
	const previousMode = state.workspaceMode;
	state.workspaceMode = mode;
	if (mode === 'records' && isMobileLayout()) state.mobileScreen = 'list';
	renderWorkspaceNavigation();
	if (mode === 'records') {
		state.recordViewMode = 'overview';
		if (previousMode !== 'records') {
			state.activeId = null;
			state.current = null;
		}
		const visibleRecords = sortedRecords(filteredRecords());
		const targetId = previousMode === 'records' && visibleRecords.some((record) => record.core.item_id === state.activeId)
			? state.activeId
			: null;
		if (targetId) {
			previewRecord(targetId);
			return;
		}
		state.activeId = null;
		state.current = null;
		updateHeader();
		renderEditor();
	} else {
		updateHeader();
		renderWorkspaceCenter();
		if (mode === 'maintenance' && !state.integrityReport && !state.integrityLoading) loadIntegrityReport();
	}
};

const setRecordStatusFilter = (filter) => {
	if (!['normal', 'withdrawn'].includes(filter) || filter === state.recordStatusFilter) return;
	state.recordStatusFilter = filter;
	state.recordOpenAlbum = '';
	state.recordAlbumReturnState = null;
	state.recordBrowseNotice = '';
	state.recordPage = 1;
	state.recordQuickStatus = '';
	renderRecordList();
	renderWorkspaceNavigation();
	const visibleRecords = sortedRecords(filteredRecords());
	const nextRecord = visibleRecords.find((record) => record.core.item_id === state.activeId);
	if (nextRecord) previewRecord(nextRecord.core.item_id);
	else {
		state.activeId = null;
		state.current = null;
		state.recordViewMode = 'overview';
		updateHeader();
		renderEditor();
	}
};

const hideRecordActionDock = () => {
	elements.recordActionDock.hidden = true;
	document.body.classList.remove('has-record-action-dock');
};

const showRecordActionDock = ({ status, disabled }) => {
	elements.recordActionDock.hidden = false;
	document.body.classList.add('has-record-action-dock');
	elements.dockSaveState.textContent = status;
	elements.dockSaveState.classList.toggle('is-dirty', state.dirty || disabled || savePhaseIsProblem());
	elements.dockSaveDraftButton.disabled = disabled;
	elements.dockPublishButton.disabled = disabled;
};

const updateHeader = () => {
	syncMobileLayout();
	syncBatchActions();
	refreshAlbumRelationState();
	refreshAlbumBrowserActions();
	const centerTitles = {
		homepage: ['首页封面与精选', '可视化选择公开首页主封面与精选档案'],
		maintenance: ['维护概览', '质量待办与只读完整性巡检'],
		drafts: ['草稿中心', `${state.drafts.length} 份尚未正式发布的草稿`],
		recovery: ['历史与回收', `${state.history.length} 份历史版本 · ${state.recycleBin.length} 张回收图片`],
	};
	if (state.workspaceMode !== 'records') {
		const [title, detail] = centerTitles[state.workspaceMode];
		elements.recordKicker.textContent = '';
		elements.recordKicker.hidden = true;
		elements.recordTitle.textContent = title;
		elements.recordId.textContent = detail;
		elements.saveState.textContent = state.adminMode === 'online' ? '这些内容保存在私有管理区' : '这些内容只保存在本机';
		elements.saveState.classList.remove('is-dirty');
		elements.saveDraftButton.disabled = true;
		elements.publishButton.disabled = true;
		elements.saveDraftButton.hidden = true;
		elements.publishButton.hidden = true;
		elements.lifecycleButton.hidden = true;
		elements.similarRecordButton.hidden = true;
		elements.recordMoreActions.hidden = true;
		elements.backToLibraryButton.hidden = true;
		hideRecordActionDock();
		elements.taskSummary.hidden = true;
		elements.previewLink.href = publicPreviewUrl('/');
		elements.previewLink.textContent = '查看网站首页';
		elements.tabs.classList.add('is-hidden');
		elements.reloginButton.hidden = true;
		elements.reviewButton.hidden = true;
		return;
	}
	if (state.recordViewMode === 'overview') {
		elements.reloginButton.hidden = true;
		elements.reviewButton.hidden = true;
		const normalCount = state.records.filter((record) => !recordIsWithdrawn(record)).length;
		const withdrawnCount = state.records.length - normalCount;
		elements.recordKicker.textContent = state.adminMode === 'online' ? '线上档案库' : '本地档案库';
		elements.recordKicker.hidden = false;
		elements.recordTitle.textContent = '档案管理';
		elements.recordId.textContent = `${normalCount} 条正常档案${withdrawnCount ? ` · ${withdrawnCount} 条已撤销` : ''}`;
		elements.saveState.textContent = '先在档案列表中查看速览，再打开编辑页';
		elements.saveState.classList.remove('is-dirty');
		elements.saveDraftButton.disabled = true;
		elements.publishButton.disabled = true;
		elements.saveDraftButton.hidden = true;
		elements.publishButton.hidden = true;
		elements.lifecycleButton.hidden = true;
		elements.similarRecordButton.hidden = true;
		elements.recordMoreActions.hidden = true;
		elements.backToLibraryButton.hidden = true;
		hideRecordActionDock();
		elements.taskSummary.hidden = true;
		elements.previewLink.href = publicPreviewUrl('/');
		elements.previewLink.textContent = '查看网站首页';
		elements.tabs.classList.add('is-hidden');
		if (isMobileLayout() && state.current) {
			elements.recordTitle.textContent = state.current.core.title || '档案速览';
			elements.recordId.textContent = state.current.core.item_id;
			elements.backToLibraryButton.hidden = false;
			elements.saveState.textContent = state.current._admin?.hasDraft ? '正在查看草稿 · 尚未发布' : '当前档案速览';
		}
		return;
	}
	if (!state.current) {
		elements.recordKicker.textContent = '';
		elements.recordKicker.hidden = true;
		elements.recordTitle.textContent = state.recordStatusFilter === 'withdrawn' ? '暂无已撤销档案' : '暂无正常档案';
		elements.recordId.textContent = '';
		elements.saveState.textContent = '';
		elements.saveDraftButton.disabled = true;
		elements.publishButton.disabled = true;
		elements.saveDraftButton.hidden = true;
		elements.publishButton.hidden = true;
		elements.lifecycleButton.hidden = true;
		elements.similarRecordButton.hidden = true;
		elements.recordMoreActions.hidden = true;
		elements.backToLibraryButton.hidden = true;
		hideRecordActionDock();
		elements.taskSummary.hidden = true;
		elements.previewLink.href = publicPreviewUrl('/');
		elements.previewLink.textContent = '查看网站首页';
		elements.tabs.classList.add('is-hidden');
		elements.reloginButton.hidden = true;
		elements.reviewButton.hidden = true;
		return;
	}
	elements.backToLibraryButton.hidden = false;
	elements.tabs.classList.remove('is-hidden');
	elements.recordKicker.hidden = false;
	elements.recordKicker.textContent = state.isNew ? '新建藏品' : statusLabel(state.current);
	elements.recordTitle.textContent = state.current.core.title || '未命名藏品';
	elements.recordId.textContent = state.current.core.item_id || '保存草稿时自动生成永久编号';
	const identifier = elements.editorSurface.querySelector('[data-item-id-output]');
	if (identifier && state.current.core.item_id) identifier.textContent = state.current.core.item_id;
	const waitingForExactType = Boolean(state.pendingObjectCategory);
	const phaseText = describeSaveState();
	const saveStateText = waitingForExactType
		? '请先选择精确类型'
		: phaseText
			|| (state.isNew
				? '尚未建立草稿 · 填写后保存'
			: state.dirty
				? '有尚未保存的修改'
				: state.current._admin?.hasDraft
					? `草稿已保存${state.current._admin.savedAt ? ` · ${formatDateTime(state.current._admin.savedAt)}` : ''}`
					: state.current.core.use_status === 'U3' ? '当前为已发布版本' : '当前没有未保存修改');
	elements.saveState.textContent = saveStateText;
	elements.saveState.classList.toggle('is-dirty', state.dirty || waitingForExactType || savePhaseIsProblem());
	elements.reloginButton.hidden = state.savePhase !== 'auth';
	elements.reviewButton.hidden = !pendingWriteReview;
	const readonly = isWithdrawn();
	elements.saveDraftButton.hidden = readonly;
	elements.publishButton.hidden = true;
	elements.saveDraftButton.disabled = readonly || waitingForExactType;
	elements.publishButton.disabled = readonly || waitingForExactType;
	elements.saveDraftButton.title = readonly
		? '撤销追溯记录在第一阶段保持只读'
		: waitingForExactType ? '请先完成精确类型选择' : '';
	elements.publishButton.title = readonly
		? '撤销追溯记录不能直接重新发布'
		: waitingForExactType ? '请先完成精确类型选择' : '';
	const officialStatus = state.current._admin?.officialRecordStatus;
	const canOfferWithdrawal = !state.isNew && officialStatus === 'ACT';
	const canOfferRestore = readonly;
	const canOfferSimilar = !state.isNew && !readonly;
	elements.recordMoreActions.hidden = !canOfferWithdrawal && !canOfferRestore && !canOfferSimilar;
	elements.recordMoreActionsLabel.textContent = canOfferRestore ? '恢复操作' : '更多操作';
	elements.similarRecordButton.hidden = !canOfferSimilar;
	elements.similarRecordButton.disabled = hasUnsavedChanges();
	elements.similarRecordButton.title = hasUnsavedChanges() ? '请先保存或放弃当前修改，再从这条档案新建' : '只复用类型、批次、来源和行政区域';
	elements.lifecycleButton.hidden = !canOfferWithdrawal && !canOfferRestore;
	elements.lifecycleButton.classList.toggle('is-danger', canOfferWithdrawal);
	elements.lifecycleButton.classList.toggle('is-restore', canOfferRestore);
	if (canOfferWithdrawal) {
		elements.lifecycleButton.textContent = '撤销档案';
		const blockedByDraft = Boolean(state.current._admin?.hasDraft || hasUnsavedChanges());
		elements.lifecycleButton.disabled = blockedByDraft;
		elements.lifecycleButton.title = blockedByDraft ? '请先处理当前未发布修改，再撤销已发布档案' : '从公开网站撤下，保留本地档案和图片';
	} else if (canOfferRestore) {
		elements.lifecycleButton.textContent = '恢复为草稿';
		elements.lifecycleButton.disabled = !state.current._admin?.canRestoreWithdrawn;
		elements.lifecycleButton.title = state.current._admin?.canRestoreWithdrawn
			? '生成一份隔离草稿，重新检查后才能发布'
			: state.current._admin?.restoreWithdrawnReason || '这条撤销记录不能恢复为独立草稿';
	}
	const itemId = state.current.core.item_id;
	const hasPublicPage = Boolean(itemId && state.current._admin?.hasOfficial && officialStatus === 'ACT');
	elements.previewLink.href = publicPreviewUrl(hasPublicPage ? `/archive/${encodeURIComponent(itemId)}/` : '/');
	elements.previewLink.textContent = hasPublicPage ? '查看公开档案' : '查看网站首页';
	if (readonly) hideRecordActionDock();
	else showRecordActionDock({
		status: saveStateText,
		disabled: waitingForExactType,
	});
	if (state.activeTab === 'translation') {
		elements.saveDraftButton.hidden = true;
		elements.publishButton.hidden = true;
		hideRecordActionDock();
		elements.saveState.textContent = state.translation.dirty ? '译文有尚未保存的修改' : '译文独立保存；中文内容和隐私权限沿用原档案';
		elements.saveState.classList.toggle('is-dirty', state.translation.dirty);
	}
	updateTaskSummary();
};

const openRecord = (itemId, viewMode = 'editor') => {
	const record = state.records.find((candidate) => candidate.core.item_id === itemId);
	if (!record) return;
	rememberMobileListPosition();
	if (isMobileLayout()) {
		state.mobileScreen = viewMode === 'editor' ? 'editor' : 'detail';
		if (viewMode === 'editor' && state.activeId !== itemId && !recordIsWithdrawn(record)) state.activeTab = 'quick';
	}
	if (state.translation.itemId !== itemId || state.translation.dirty) state.translation = {
		itemId, loading: false, data: null, draft: null, dirty: false, error: '', confirmed: new Set(), previewLocale: 'en', locale:'en',
	};
	state.activeId = itemId;
	state.workspaceMode = 'records';
	state.recordViewMode = viewMode;
	state.recordStatusFilter = recordIsWithdrawn(record) ? 'withdrawn' : 'normal';
	resetSaveSession();
	if (viewMode === 'editor') armReturnGuard();
	state.current = deepClone(record);
	state.officialSnapshot = record._admin?.officialSnapshot
		? deepClone(record._admin.officialSnapshot) : null;
	setMobileRecordBrowserOpen(false);
	elements.recordMoreActions.open = false;
	state.pendingObjectCategory = '';
	updateDerivedCollectionCode();
	state.isNew = false;
	if (record.core.record_status === 'WDR' && !record._admin?.hasDraft) state.activeTab = 'basic';
	state.dirty = false;
	state.images = recordImages(record);
	state.pendingRemovedImages = (record._admin?.pendingRemovedImages ?? []).map((filename) => ({
		filename,
		previewUrl: `/api/image/${encodeURIComponent(record.core.item_id)}/${encodeURIComponent(filename)}`,
		description: record._admin?.pendingRemovedImageDescriptions?.[filename] ?? '',
	}));
	state.validationIssues = record._admin?.issues ?? [];
	state.imagePreflight = [];
	state.confirmedPublicationCopies = false;
	renderRecordList();
	renderWorkspaceNavigation();
	updateHeader();
	renderTabs();
	renderEditor();
	if (isMobileLayout()) window.scrollTo({ top: 0 });
};

const selectRecord = (itemId) => openRecord(itemId, 'editor');
const previewRecord = (itemId) => openRecord(itemId, 'overview');

const enterRecordEditor = (tab = 'basic', targetField = '') => {
	if (!state.current) return;
	state.recordViewMode = 'editor';
	state.mobileScreen = 'editor';
	state.activeTab = isWithdrawn() && !['basic', 'images'].includes(tab) ? 'basic' : tab;
	renderWorkspaceNavigation();
	updateHeader();
	renderTabs();
	renderEditor();
	if (targetField) focusRecordField(targetField);
};

const focusRecordField = (field) => {
	const surface = elements.editorSurface;
	const selector = {
		'publication-copy-confirm': '#publication-copy-confirm',
		'image-input': '#image-input',
		object_type: '.object-type-control',
	}[field];
	const control = (selector && surface.querySelector(selector)) || surface.querySelector(`[data-field="${CSS.escape(field)}"]`);
	if (!control) {
		surface.scrollIntoView({ block: 'start' });
		return;
	}
	for (let parent = control.closest('details'); parent; parent = parent.parentElement?.closest('details')) parent.open = true;
	control.focus({ preventScroll: true });
	(control.closest('.form-field, .confirm-box, .image-dropzone') ?? control).scrollIntoView({ block: 'center' });
};

const similarCoreFieldCodes = [
	'object_type', 'batch_id', 'acquisition_method', 'source_name', 'source_place',
	'country', 'province', 'city', 'district',
];

const resetSaveSession = () => {
	state.savePhase = '';
	state.savePhaseDetail = '';
	state.saveOperationId = '';
	state.editSequence = 0;
	state.lastInputAt = 0;
	state.lastAutoSaveAt = 0;
	state.composing = false;
	state.publicationReview = null;
};
const startNewRecord = (templateRecord = null, sameBatch = false) => {
	rememberMobileListPosition();
	state.mobileScreen = 'editor';
	state.activeId = null;
	state.workspaceMode = 'records';
	state.recordViewMode = 'editor';
	state.isNew = true;
	setMobileRecordBrowserOpen(false);
	resetSaveSession();
	armReturnGuard();
	state.dirty = false;
	state.images = [];
	state.pendingRemovedImages = [];
	state.validationIssues = [];
	state.imagePreflight = [];
	state.confirmedPublicationCopies = false;
	state.pendingObjectCategory = '';
	state.translation = { itemId: '', loading: false, data: null, draft: null, dirty: false, error: '', confirmed: new Set(), previewLocale: 'en', locale:'en' };
	const copyKeys = sameBatch
		? ['object_type', 'accession_date', 'batch_id', 'physical_location', 'acquisition_method', 'source_place']
		: similarCoreFieldCodes;
	state.officialSnapshot = null;
	const reusableCore = templateRecord ? Object.fromEntries(copyKeys
		.filter((fieldCode) => templateRecord.core[fieldCode] !== undefined)
		.map((fieldCode) => [fieldCode, deepClone(templateRecord.core[fieldCode])])) : {};
	const objectType = reusableCore.object_type ?? 'PHO';
	state.current = {
		core: {
			record_status: 'SUS', item_id: '', accession_date: '', object_type: 'PHO', title: '',
			date_display: '', privacy_level: 'Y', rights_status: 'UNK', research_status: 'R0',
			evidence_level: 'D', digitization_status: 'DG0', transcription_status: 'TX0', use_status: 'U0',
			publication_file_path: [], ...reusableCore, object_type: objectType,
		},
		metadata: { schema: schemaForType(objectType), dimensions: {} },
		public_view: { description: '', transcription: '', revision_note: '', tags: [], image_descriptions: [] },
	};
	updateDerivedCollectionCode();
	state.activeTab = isMobileLayout() ? 'quick' : 'basic';
	renderRecordList();
	renderWorkspaceNavigation();
	updateHeader();
	renderTabs();
	renderEditor();
	if (templateRecord && !sameBatch) showToast(`已复用“${templateRecord.core.title || templateRecord.core.item_id}”的类型、批次、来源和行政区域；编号、题名、年代、图片、专属信息与隐私确认均未复制。`);
	if (isMobileLayout()) window.scrollTo({ top: 0 });
	if (sameBatch) {
		const message = '已沿用同批信息，请填新题名';
		elements.dockSaveState.textContent = message;
		elements.saveState.textContent = message;
		focusRecordField('title');
	}
};

const startSimilarRecord = async () => {
	if (!state.current || state.isNew || isWithdrawn() || hasUnsavedChanges()) return;
	const confirmed = await confirmAction({
		title: '以此为模板新建',
		message: '将复用当前藏品的类型、批次、获得方式、来源和省市区。',
		notice: '永久编号、题名、年代、图片、专属信息、公开文字和隐私确认不会复制。',
		acceptLabel: '继续新建',
	});
	if (!confirmed) return;
	const templateRecord = deepClone(state.current);
	elements.recordMoreActions.open = false;
	startNewRecord(templateRecord);
};

const commonDefinition = (fieldCode) => state.commonFields.get(fieldCode);
const dictionaryKeyFor = (definition, fieldCode) => {
	if (specialDictionaryFields[fieldCode]) return specialDictionaryFields[fieldCode];
	const key = (definition?.dictionary_or_multi_value_rule ?? '').split('｜')[0];
	return key && key !== '—' ? key : null;
};
const humanFieldLabel = (fieldCode) => fieldLabelOverrides[fieldCode] ?? commonDefinition(fieldCode)?.name ??
	fieldCode.split('_').map((word) => wordLabels[word] ?? word).join('');
const fieldDataType = (definition, fieldCode) => {
	if (definition?.data_type) return definition.data_type;
	if (dateFields.has(fieldCode)) return '日期';
	if (integerFields.has(fieldCode)) return '整数';
	if (numberFields.has(fieldCode)) return '数值';
	if (longTextFields.has(fieldCode)) return '长文本';
	if (specialDictionaryFields[fieldCode]) return '代码';
	return '文本';
};

const objectTypeCategories = () => state.standards?.archiveCategories?.categories ?? [];

const categoryForObjectType = (objectType) =>
	objectTypeCategories().find((category) => category.object_types.includes(objectType));

const objectTypeOptionsForCategory = (category, options) => {
	const optionByCode = new Map(options.map((option) => [option.code, option]));
	return category ? category.object_types.map((code) => optionByCode.get(code)).filter(Boolean) : [];
};

const renderObjectTypeControl = (options, value, { readonly = false, required = false } = {}) => {
	const currentCategory = categoryForObjectType(value);
	const selectedCategorySlug = state.pendingObjectCategory || currentCategory?.slug || '';
	const selectedCategory = objectTypeCategories().find((category) => category.slug === selectedCategorySlug);
	const exactOptions = objectTypeOptionsForCategory(selectedCategory, options);
	const selectedExactType = exactOptions.some((option) => option.code === value) ? value : '';
	const categoryOptions = objectTypeCategories().map((category) => {
		const selectableTypes = objectTypeOptionsForCategory(category, options);
		return `<option value="${escapeHtml(category.slug)}" ${selectedCategorySlug === category.slug ? 'selected' : ''} ${selectableTypes.length ? '' : 'disabled'}>${escapeHtml(category.label)}</option>`;
	}).join('');
	let exactControl = '<p class="object-type-note">选择一个藏品分类后，系统会自动对应正式类型。</p>';
	if (exactOptions.length > 1) {
		exactControl = `<label class="object-type-detail"><span>精确类型 <small>仅用于内部编号和专属字段</small></span>
			<select class="field-control object-type-control" data-scope="core" data-dimension="" data-field="object_type"${required ? ' aria-required="true" required' : ''}${readonly ? ' disabled' : ''}>
				<option value="">请选择精确类型</option>${exactOptions.map((option) =>
					`<option value="${escapeHtml(option.code)}" ${selectedExactType === option.code ? 'selected' : ''}>${escapeHtml(option.label)}（${escapeHtml(option.code)}）</option>`).join('')}
			</select></label>`;
	} else if (exactOptions.length === 1) {
		const option = exactOptions[0];
		exactControl = `<p class="object-type-note">正式类型已自动对应为 <strong>${escapeHtml(option.label)}（${escapeHtml(option.code)}）</strong>。</p>`;
	} else if (selectedCategorySlug) {
		exactControl = '<p class="object-type-note is-warning">该分类尚无正式对象代码，当前不能新建。</p>';
	}
	return `<div class="object-type-controls">
		<label class="object-category-detail"><span>首页分类</span>
			<select class="object-category-control" data-field="object_type"${required ? ' aria-required="true" required' : ''}${readonly ? ' disabled' : ''}>
				<option value="">请选择藏品分类</option>${categoryOptions}
			</select></label>
		${exactControl}
	</div>`;
};

// 发布后会直接显示在公开档案页上的通用字段（对应 site/src/pages/archive/[id].astro 的展示范围：
// 基本信息、资料状态、档案信息（研究用元数据）、故事与原文）。
// 不在这个清单里的通用字段只用于档案维护，不会显示在公开页面。
// 注意：公开页只显示字段的中文标签，不显示代码值；item_id 仍通过页面地址和
// “引用与分享”区块公开，collection_code 则完全不公开，只用于内部管理。
// 获得方式、研究状态、证据等级、数字化状态、转录状态、隐私等级、权利状态、
// 利用状态、档案状态属于内部工作记录，同样不在公开页展示。
const publicCoreFieldCodes = new Set([
	'object_type', 'title', 'date_display', 'people',
	'country', 'province', 'city', 'district', 'street_town', 'specific_place',
	'item_id', 'source_place',
	'backup_status', 'condition_grade',
	'provenance_notes', 'updated_date', 'publication_file_path',
	'album_id', 'original_position',
]);
const fieldVisibilityBadge = (scope, fieldCode) => {
	// 对象专属字段（metadata）会进入公开页面的“藏品细节 / 档案信息”；
	// 访客内容（public）同样会公开显示。
	const isPublic = scope === 'metadata'
		|| scope === 'public'
		|| (scope === 'core' && publicCoreFieldCodes.has(fieldCode));
	return isPublic
		? '<span class="field-visibility is-public" title="发布会显示在公开档案页">会公开</span>'
		: '<span class="field-visibility is-internal" title="只用于档案维护，不会显示在公开页面">仅用于维护</span>';
};

// 当前编辑页每个字段对应的未解决问题（按 field_code 汇总）。
// renderBasic / renderSpecific 渲染前重建，renderField 直接在字段旁标出对应问题，
// 不再需要发布失败后到“发布前预览”清单里反查字段位置。
let activeFieldIssueMap = new Map();
const buildFieldIssueMap = (tab, issues) => {
	const map = new Map();
	if (!state.current || isWithdrawn()) return map;
	for (const issue of issues ?? currentPreviewIssues()) {
		if (!issue.field || issue.tab !== tab) continue;
		const messages = map.get(issue.field) ?? [];
		messages.push(issue.message);
		map.set(issue.field, messages);
	}
	return map;
};

const briefFieldHelpOverrides = new Map([
	['object_type', '先选首页分类，必要时再选精确类型。'],
	['accession_date', '实际接收或购入日期（YYYY-MM-DD）。'],
	['title', '题名应简明可检索；推测内容注明“约／疑似／未知”。'],
	['batch_id', '同批获得或同一原始组合使用相同编号。'],
	['date_display', '例如“1989”“约1985年”或“年代未知”。'],
	['album_id', '同一本相册使用同一编号；不要填写姓名或私人地址。'],
	['original_position', '例如“第3页右上”；不清楚时留空，不按年代重排。'],
	['physical_location', '填写柜、盒、夹或保护袋等存放位置。'],
	['acquisition_method', '记录藏品如何进入本档案。'],
	['source_name', '填写姓名、摊主代称、机构或平台。'],
	['source_place', '填写市场、家庭、商店或线上平台。'],
	['provenance_notes', '简要记录保存、转手或流传经历。'],
	['notes', '记录其他必要说明。'],
	['description', '用一两句话概括藏品内容。'],
	['transcription', '按原件录入；敏感内容不得公开。'],
	['revision_note', '仅在公开内容有实质变化时简要说明。'],
	['tags', '填写便于检索的关键词。'],
]);

const briefFieldHelp = ({ fieldCode, rawHelp, multi, hasOptions }) => {
	const override = briefFieldHelpOverrides.get(fieldCode);
	if (override) return { text: override, full: String(rawHelp ?? '').trim() };
	const parts = String(rawHelp ?? '').split(/[；;]/).map((part) => part.trim()).filter(Boolean)
		.filter((part) => part !== '规范名称')
		.filter((part) => !/英文分号|分号分隔/.test(part))
		.filter((part) => !(multi && hasOptions && part === '可多选'))
		.filter((part) => !/^所有对象必填$/.test(part));
	if (!parts.length) {
		return { text: multi && !hasOptions ? '多项内容请每行填写一项。' : '', full: '' };
	}
	const selected = [parts[0]];
	const safetyPart = parts.slice(1).find((part) => /隐私|敏感|不得|不要/.test(part));
	if (safetyPart) selected.push(safetyPart);
	else if (parts[1] && `${parts[0]}；${parts[1]}`.length <= 38) selected.push(parts[1]);
	const combined = selected.join('；');
	if (combined.length <= 42) return { text: combined, full: String(rawHelp ?? '').trim() };
	const lead = combined.slice(0, 42);
	const breakAt = Math.max(lead.lastIndexOf('，'), lead.lastIndexOf('、'));
	return {
		text: `${combined.slice(0, breakAt >= 24 ? breakAt : 40)}…`,
		full: String(rawHelp ?? '').trim(),
	};
};

const briefFieldError = (messages) => {
	const message = String(messages[0] ?? '').trim();
	if (/至少填写一项/.test(message)) return '本组至少填写一项。';
	if (/尚未填写|必须填写|还需填写|还缺少/.test(message)) return '请填写此项。';
	return message.length > 48 ? `${message.slice(0, 46)}…` : message;
};

const renderField = ({
	scope = 'core', dimension = '', fieldCode, definition, value, required = false, readonly = false,
	context = '', dictionaryKey = null,
}) => {
	const label = fieldCode === 'object_type' ? '藏品分类' : fieldLabelOverrides[fieldCode] ?? definition?.name ?? humanFieldLabel(fieldCode);
	const type = fieldDataType(definition, fieldCode);
	const options = state.dictionary.get(dictionaryKey ?? dictionaryKeyFor(definition, fieldCode)) ?? [];
	const multi = Array.isArray(value) || arrayFields.has(fieldCode) ||
		(definition?.dictionary_or_multi_value_rule ?? '').includes('是');
	const wide = type === '长文本' || multi;
	const fieldIssues = readonly ? [] : activeFieldIssueMap.get(fieldCode) ?? [];
	const attributes = `data-scope="${scope}" data-dimension="${escapeHtml(dimension)}" data-field="${escapeHtml(fieldCode)}"${required ? ' aria-required="true"' : ''}${fieldIssues.length ? ' aria-invalid="true"' : ''}`;
	const requiredControlAttribute = required && !readonly ? ' required' : '';
	const regionState = administrativeRegionListIds[fieldCode]
		? administrativeRegionFieldState(fieldCode, value)
		: null;
	const albumState = fieldCode === 'album_id' && !readonly && !albumAwareObjectTypes.has(state.current.core.object_type) ? albumFieldContext(value) : null;
	let control;
	if (fieldCode === 'object_type' && options.length) {
		control = renderObjectTypeControl(options, value, { readonly, required });
	} else if (readonly && options.length && !multi) {
		control = `<select ${attributes} disabled>${options.map((option) =>
			`<option value="${escapeHtml(option.code)}" ${value === option.code ? 'selected' : ''}>${escapeHtml(option.label)}（${escapeHtml(option.code)}）</option>`).join('')}</select>`;
	} else if (readonly) {
		const rawValues = Array.isArray(value) ? value : [value];
		const displayValue = rawValues.filter(hasMeaningfulValue).map((entry) => {
			const option = options.find((candidate) => candidate.code === entry);
			return option ? `${option.label}（${option.code}）` : entry;
		}).join('、');
		control = `<input type="text" value="${escapeHtml(displayValue || '自动维护')}" readonly />`;
	} else if (options.length && multi) {
		const selected = new Set(Array.isArray(value) ? value : []);
		control = `<div class="choice-grid" role="group" aria-label="${escapeHtml(label)}">${options.map((option) => `
			<label class="choice-option"><input type="checkbox" class="field-control" ${attributes} value="${escapeHtml(option.code)}" ${selected.has(option.code) ? 'checked' : ''} />
			<span>${escapeHtml(option.label)}（${escapeHtml(option.code)}）</span></label>`).join('')}</div>`;
	} else if (options.length) {
		control = `<select class="field-control" ${attributes}${requiredControlAttribute}><option value="">未填写</option>${options.map((option) =>
			`<option value="${escapeHtml(option.code)}" ${value === option.code ? 'selected' : ''}>${escapeHtml(option.label)}（${escapeHtml(option.code)}）</option>`).join('')}</select>`;
	} else if (multi) {
		control = `<textarea class="field-control" ${attributes}${requiredControlAttribute} data-array="true" placeholder="每行填写一项">${escapeHtml(Array.isArray(value) ? value.join('\n') : value ?? '')}</textarea>`;
	} else if (type === '长文本') {
		control = `<textarea class="field-control" ${attributes}${requiredControlAttribute}>${escapeHtml(value ?? '')}</textarea>`;
	} else if (fieldCode === 'album_id') {
		control = `<input class="field-control" type="text" list="album-id-suggestions" autocomplete="off" ${attributes}${requiredControlAttribute} value="${escapeHtml(value ?? '')}" />${albumIdSuggestionsDatalist()}`;
	} else if (administrativeRegionListIds[fieldCode]) {
		control = `<input class="field-control administrative-region-control${regionState?.warning ? ' is-invalid' : ''}" type="text" list="${administrativeRegionListIds[fieldCode]}" autocomplete="off" placeholder="${escapeHtml(regionState?.placeholder ?? '')}" data-initial-value="${escapeHtml(value ?? '')}" ${attributes}${requiredControlAttribute}${regionState?.warning ? ' aria-invalid="true"' : ''} value="${escapeHtml(value ?? '')}" />`;
	} else {
		// 日期字段改用文本输入 + JS 自定义分段，避免依赖浏览器原生 <input type="date">
		// 的自动跳段行为（部分浏览器不会在年度输满 4 位后自动跳到月份）。
		const isDateInput = type === '日期';
		const inputType = isDateInput ? 'text' : ['整数', '数值'].includes(type) ? 'number' : 'text';
		const dateAttributes = isDateInput
			? ' inputmode="numeric" maxlength="10" autocomplete="off" placeholder="YYYY-MM-DD" data-mask="date"'
			: '';
		const stepAttribute = type === '数值' ? ' step="any"' : '';
		control = `<input class="field-control" type="${inputType}"${stepAttribute}${dateAttributes} ${attributes}${requiredControlAttribute} value="${escapeHtml(value ?? '')}" />`;
	}
	const wrapperTag = fieldCode === 'object_type' ? 'div' : 'label';
	const rawHelp = fieldCode === 'object_type'
		? '首页和管理端共用同一套七类；一个分类对应多个正式类型时，再选择精确类型。'
		: definition?.rule || (multi && !options.length ? '多项内容请每行填写一项。' : '');
	const help = briefFieldHelp({ fieldCode, rawHelp, multi, hasOptions: options.length > 0 });
	// 每个字段最多显示一条提示：有错误时只显示错误；否则依次选择联动提示、
	// 分组提示或简短帮助，避免红色和灰色说明同时堆叠。
	const notes = albumState
			? `<span class="field-context${albumState.warning ? ' is-warning' : ''}">${escapeHtml(albumState.message)}</span>`
			: regionState?.message
			? `<span class="field-context${regionState.warning ? ' is-warning' : ''}">${escapeHtml(regionState.message)}</span>`
			: context
				? `<span class="field-context">${escapeHtml(context)}</span>`
				: help.text
					? `<span class="field-help"${help.full && help.full !== help.text ? ` title="${escapeHtml(help.full)}"` : ''}>${escapeHtml(help.text)}</span>`
					: '';
	return `<${wrapperTag} data-editor-field="${escapeHtml(fieldCode)}" class="form-field ${wide ? 'is-wide' : ''} ${fieldCode === 'object_type' ? 'is-object-type' : ''}${fieldIssues.length ? ' is-invalid' : ''}">
		<span class="field-label">${escapeHtml(label)}${required ? '<span class="required-mark">必填</span>' : ''}${fieldVisibilityBadge(scope, fieldCode)}</span>
		${control}<span class="field-notes"><span class="field-error" role="alert">${escapeHtml(briefFieldError(fieldIssues))}</span>${notes}</span>
	</${wrapperTag}>`;
};

// 只更新有变化的提示。字段联动时同步清掉同组错误，保留光标和正在输入的文字。
const refreshFieldErrors = (issues) => {
	if (!['quick', 'basic', 'specific'].includes(state.activeTab)) return;
	const next = buildFieldIssueMap(state.activeTab === 'quick' ? 'basic' : state.activeTab, issues);
	for (const field of new Set([...activeFieldIssueMap.keys(), ...next.keys()])) {
		const message = briefFieldError(next.get(field) ?? []);
		if (message === briefFieldError(activeFieldIssueMap.get(field) ?? [])) continue;
		for (const row of elements.editorSurface.querySelectorAll(`[data-editor-field="${CSS.escape(field)}"]`)) {
			row.classList.toggle('is-invalid', Boolean(message));
			row.querySelector('.field-error').textContent = message;
			for (const input of row.querySelectorAll('[data-field]')) {
				if (message) input.setAttribute('aria-invalid', 'true');
				else if (!input.classList.contains('is-invalid')) input.removeAttribute('aria-invalid');
			}
		}
	}
	activeFieldIssueMap = next;
};

const albumRelationSummary = () => {
	const albumId = String(state.current?.core.album_id ?? '').trim();
	if (!albumId) return state.current?.core.object_type === 'ALB'
		? '请设置本册关联编号，供册内照片共用。' : '未关联相册；散张照片可以留空。';
	const members = state.records.filter((record) => !recordIsWithdrawn(record) &&
		albumAwareObjectTypes.has(record.core.object_type) && String(record.core.album_id ?? '').trim() === albumId &&
		record.core.item_id !== state.current.core.item_id);
	if (!isWithdrawn()) members.push(state.current);
	const photos = members.filter((record) => record.core.object_type === 'PHO');
	const albums = members.filter((record) => record.core.object_type === 'ALB');
	const positions = new Map();
	let missing = 0, unclear = 0;
	for (const record of photos) {
		const position = String(record.core.original_position ?? '').trim();
		if (!position) { missing += 1; continue; }
		if (!parseAlbumPosition(position).parsed) { unclear += 1; continue; }
		const identity = albumPositionIdentity(position);
		if (!identity) continue;
		positions.set(identity, (positions.get(identity) ?? 0) + 1);
	}
	const duplicated = [...positions.values()].filter((count) => count > 1).length;
	const previousId = state.officialSnapshot?.core.album_id ?? state.records.find((r) => r.core.item_id === state.current.core.item_id)?.core.album_id;
	return [state.current.core.object_type === 'ALB' && previousId && previousId !== albumId ? '本册编号已修改；其他照片的归属不会自动改变，请逐件核对。' : '',
		albums.length > 1 ? '同编号有多个相册总档案，请核对。' : albums.length ? `所属相册：${albums[0].core.title || albumId}` : '尚未录入相册总档案，可以先整理照片。',
		`同册 ${photos.length} 件照片档案`, missing ? `${missing} 件未标位置` : '',
		unclear ? `${unclear} 件位置尚不能确定页序` : '', duplicated ? `${duplicated} 处页内位置重复，请核对` : '']
		.filter(Boolean).join(' · ');
};

const renderAlbumRelations = () => {
	if (!albumAwareObjectTypes.has(state.current.core.object_type)) return '';
	const albumId = String(state.current.core.album_id ?? '').trim();
	const isAlbum = state.current.core.object_type === 'ALB';
	const usage = albumUsageMap();
	const choices = [...usage.entries()].sort((a,b) => chineseCollator.compare(a[1].title || a[0],b[1].title || b[0]));
	return `<section class="form-section album-relation-section">
		<details data-details-key="album-relation" ${isAlbum || albumId ? 'open' : ''}>
		<summary><span>${isAlbum ? '本册关联信息' : '相册归属（可选）'}</span><small data-album-hint>${albumId ? '已填写相册编号' : isAlbum ? '供册内照片共用' : '散张照片可跳过'}</small></summary>
		<p class="album-guidance">${isAlbum ? '总档案记录整本相册；每张照片另建档，并填写相同的相册编号。' : '选择所属相册，再记录这张照片在原册中的位置。照片的年代、地点仍分别填写。'}</p>
		${choices.length && !isAlbum ? `<label class="album-choice-label">从已有相册选择<select data-album-choice><option value="">请选择，也可在下方手动填写</option>${choices.map(([id,entry]) => `<option value="${escapeHtml(id)}"${id === albumId ? ' selected' : ''}>${escapeHtml(entry.title || '尚无总档案')} · ${escapeHtml(id)} · ${entry.photoCount} 件照片档案</option>`).join('')}</select></label>` : ''}
		<div class="form-grid">
		${renderField({fieldCode:'album_id',definition:commonDefinition('album_id'),value:state.current.core.album_id})}
		${!isAlbum || hasMeaningfulValue(state.current.core.original_position) ? renderField({fieldCode:'original_position',definition:commonDefinition('original_position'),value:state.current.core.original_position}) : ''}
		</div>
		${isAlbum && !albumId ? `<p class="album-guidance">新相册可先保存草稿，再用其永久编号作为关联编号；已有相册编号继续沿用。</p><button class="quiet-button" data-album-action="use-record-id" type="button"${state.current.core.item_id && !isWithdrawn() ? '' : ' disabled'}>使用本册永久编号</button>` : ''}
		<p class="album-maintenance-summary" data-album-summary role="status">${escapeHtml(albumRelationSummary())}</p>
		<div class="album-relation-actions">
		<button class="quiet-button" data-album-action="show-members" type="button"${albumId ? '' : ' disabled'}>查看同册档案</button>
		<button class="quiet-button" data-album-action="new-photo" title="先保存当前档案，再新增同册照片" type="button"${!albumId || state.isNew || hasUnsavedChanges() || isWithdrawn() ? ' disabled' : ''}>新增同册照片</button>
		</div></details></section>`;
};

const refreshAlbumRelationState = () => {
	const summary = elements.editorSurface.querySelector('[data-album-summary]');
	if (summary) summary.textContent = albumRelationSummary();
	const albumId = String(state.current?.core.album_id ?? '').trim();
	const hint = elements.editorSurface.querySelector('[data-album-hint]');
	if (hint) hint.textContent = albumId ? '已填写相册编号' : state.current?.core.object_type === 'ALB' ? '供册内照片共用' : '散张照片可跳过';
	const choice = elements.editorSurface.querySelector('[data-album-choice]');
	if (choice) choice.value = albumId;
	const useId = elements.editorSurface.querySelector('[data-album-action="use-record-id"]');
	if (useId) { useId.disabled = !state.current?.core.item_id || Boolean(albumId) || isWithdrawn(); useId.hidden = Boolean(albumId); }
	for (const action of ['show-members','new-photo']) {
		const button = elements.editorSurface.querySelector(`[data-album-action="${action}"]`);
		if (button) button.disabled = !albumId || (action === 'new-photo' && (state.isNew || hasUnsavedChanges() || isWithdrawn()));
	}
};

// 快捷页直接绑定已完整加载的同一条记录；未展示字段不参与裁剪或重建。
const letterTranscriptionDefinition = {
	name: '信件电子文字',
	rule: '按原件逐字录入并保留称呼、段落、换行、落款和日期；无法辨认写〔不清〕，缺失文字写□。私人地址、电话、证件号码和清晰签名等敏感内容不得进入公开文字。',
};

const renderQuick = () => {
	activeFieldIssueMap = buildFieldIssueMap('basic');
	const coreField = (fieldCode) => {
		const definition = commonDefinition(fieldCode);
		return renderField({ fieldCode, definition, value: state.current.core[fieldCode],
			required: definition?.required || basicFieldRule(fieldCode).required });
	};
	return `<section class="form-section quick-editor"><div class="section-heading"><div><h3>常用信息</h3>
		<p>首次保存按分类和实际入藏日期分配永久编号。之后修改资料，编号保持不变。</p></div></div>
		<div class="form-grid">${coreField('object_type')}${coreField('accession_date')}</div>
		${state.isNew ? '<p class="quick-date-help"><button class="text-button" data-use-today type="button">使用今天</button></p>' : ''}
		<div class="form-grid quick-fields">${coreField('title')}${coreField('date_display')}
		<div class="quick-field-action"><button class="text-button" data-date-unknown type="button">年代未知</button></div>
		${coreField('batch_id')}${coreField('physical_location')}
		${renderField({ scope: 'public', fieldCode: 'description', value: state.current.public_view.description })}
		${state.current.core.object_type === 'LET' ? renderField({ scope: 'public', fieldCode: 'transcription', definition: letterTranscriptionDefinition, value: state.current.public_view.transcription }) : ''}
		${renderField({ scope: 'public', fieldCode: 'tags', value: state.current.public_view.tags ?? [] })}</div>
		<button class="quiet-button" data-mobile-tab="basic" type="button">编辑完整资料</button>
	</section>`;
};

const renderBasic = () => {
	activeFieldIssueMap = buildFieldIssueMap('basic');
	const primaryDefinitions = primaryCoreFields.map((fieldCode) => commonDefinition(fieldCode)).filter(Boolean)
		.filter((definition) => definition.field_code !== 'object_type')
		.sort((left, right) => Number(Boolean(right.required)) - Number(Boolean(left.required)));
	const objectTypeDefinition = commonDefinition('object_type');
	const objectTypeField = objectTypeDefinition ? renderField({
		fieldCode: objectTypeDefinition.field_code,
		definition: objectTypeDefinition,
		value: state.current.core.object_type,
		required: objectTypeDefinition.required,
	}) : '';
	const primary = primaryDefinitions
		.map((definition) => {
			const rule = basicFieldRule(definition.field_code);
			return renderField({ fieldCode: definition.field_code, definition,
				value: state.current.core[definition.field_code], required: definition.required || rule.required,
				context: rule.context });
		}).join('');
	const remainingBySection = new Map();
	const coreCanonical = coreCanonicalFieldCodes();
	const dimensionFields = dimensionFieldCodes();
	const requiredCoreFields = requiredCoreFieldsForVisibility();
	for (const definition of state.standards.commonFields.fields) {
		if (albumAwareObjectTypes.has(state.current.core.object_type) && albumRelationFieldCodes.has(definition.field_code)) continue;
		if (managedCoreFields.has(definition.field_code) ||
			primaryCoreFields.includes(definition.field_code) || definition.data_type === '公式' ||
			(dimensionFields.has(definition.field_code) && !coreCanonical.has(definition.field_code) &&
				!(hiddenCommonFieldCodes.has(definition.field_code) && hasMeaningfulValue(state.current.core[definition.field_code])))) continue;
		const section = commonFieldSectionFor(definition, {
			required: basicFieldRule(definition.field_code).required || requiredCoreFields.has(definition.field_code) || activeFieldIssueMap.has(definition.field_code),
			value: state.current.core[definition.field_code],
			objectType: state.current.core.object_type,
		});
		if (!section) continue;
		if (!remainingBySection.has(section)) remainingBySection.set(section, []);
		remainingBySection.get(section).push(definition);
	}
	// 历史低频值固定放在末尾，让常用分组的位置稳定。
	if (remainingBySection.has('已保存的扩展字段')) {
		const retainedFields = remainingBySection.get('已保存的扩展字段');
		remainingBySection.delete('已保存的扩展字段');
		remainingBySection.set('已保存的扩展字段', retainedFields);
	}
	const moreFieldGroups = [...remainingBySection.entries()].map(([section, definitions], originalIndex) => {
		const fields = definitions.map((definition) => {
			const rule = basicFieldRule(definition.field_code);
			return { definition, rule, required: Boolean(definition.required || rule.required) };
		}).sort((left, right) => Number(right.required) - Number(left.required));
		const requiredCount = fields.filter((field) => field.required).length;
		const sectionFieldCodes = new Set(definitions.map((definition) => definition.field_code));
		const groupRequirements = (currentCollectionRules()?.required_dimensions ?? []).filter((dimension) => {
			const dimensionFields = (dimension.fields ?? []).map(normalizeRuleField);
			return dimensionFields.length > 0 &&
				dimensionFields.every((field) => field.scope === 'core') &&
				dimensionFields.some((field) => sectionFieldCodes.has(field.field_code)) &&
				!dimensionFields.some((field) => !sectionFieldCodes.has(field.field_code) &&
					hasMeaningfulValue(collectionRuleFieldValue(dimension.dimension_code, field))) &&
				!(dimension.code_fields ?? []).length;
		});
		return { section, fields, requiredCount, groupRequirements, originalIndex };
	}).sort((left, right) =>
		Number(right.requiredCount > 0 || right.groupRequirements.length > 0) -
			Number(left.requiredCount > 0 || left.groupRequirements.length > 0) ||
		left.originalIndex - right.originalIndex);
	const moreFields = moreFieldGroups.map(({ section, fields, requiredCount, groupRequirements }) => {
		const filledCount = fields.filter(({ definition }) => hasMeaningfulValue(state.current.core[definition.field_code])).length;
		const missingRequired = fields.some(({ definition, required }) => required && !hasMeaningfulValue(state.current.core[definition.field_code])) ||
			groupRequirements.some((dimension) => !(dimension.fields ?? []).some((field) => hasMeaningfulValue(collectionRuleFieldValue(dimension.dimension_code, field))));
		const hasIssues = fields.some(({ definition }) => activeFieldIssueMap.has(definition.field_code));
		const requiredBadge = groupRequirements.length
			? `<strong class="more-fields-required" title="${escapeHtml(groupRequirements.map((rule) => rule.name).join('；'))}">${missingRequired ? '必填 · 至少一项' : '必填 · 已完成'}</strong>`
			: requiredCount
			? `<strong class="more-fields-required">${missingRequired ? `必填 ${requiredCount} 项` : '必填 · 已完成'}</strong>`
			: '';
		return `
		<details data-details-key="common-${escapeHtml(section)}" class="more-fields ${requiredCount || groupRequirements.length ? 'is-required-group' : ''}" ${missingRequired || hasIssues ? 'open' : ''}><summary><span class="more-fields-summary-title">${escapeHtml(section)}${filledCount ? ` · 已填 ${filledCount} 项` : ''}</span>${requiredBadge}</summary><div class="form-grid">
		${fields.map(({ definition, rule, required }) => renderField({
			fieldCode: definition.field_code,
			definition,
			value: state.current.core[definition.field_code],
			required,
			context: rule.context,
		})).join('')}</div></details>`;
	}).join('');
	const isLetter = state.current.core.object_type === 'LET';
	const publicSupplementFields = [
		...(!isLetter ? [{ fieldCode: 'transcription' }] : []),
		{ fieldCode: 'tags' },
		...(!state.isNew || hasMeaningfulValue(state.current.public_view.revision_note) ? [{
			fieldCode: 'revision_note',
			definition: { name: '公开修订说明', rule: '只有公开内容发生实质变化时填写，一两句话说明改了什么。' },
		}] : []),
	];
	const publicSupplementFilled = publicSupplementFields.filter(({ fieldCode }) => hasMeaningfulValue(state.current.public_view[fieldCode])).length;
	return `<section class="form-section">
		<div class="section-heading"><div><h3>常用档案信息</h3><p>先填写以下六项；来源、尺寸和研究记录可在补充信息中展开。</p></div></div>
		<div class="record-identifiers"><div><span>永久编号</span><output data-item-id-output>${escapeHtml(state.current.core.item_id || '首次保存后分配')}</output></div>
		<div><span>收藏品编码 · 自动生成</span><output data-collection-code-output>${escapeHtml(state.current.core.collection_code || '待填写编码组成字段')}</output></div></div>
	<div class="form-grid common-info-grid">${objectTypeField}${primary}</div>
	<p class="quick-date-help">${state.isNew ? '<button class="text-button" data-use-today type="button">今天入藏</button>' : ''}
		<button class="text-button" data-date-unknown type="button">年代未知</button></p>
	</section>
	${renderAlbumRelations()}
	<section class="basic-code-logic-panel" aria-label="编码生成逻辑">
		<aside class="collection-code-logic is-inline" data-collection-code-logic>${renderCollectionCodeLogic()}</aside>
	</section>
	<section class="form-section"><div class="section-heading"><div><h3>访客看到的内容</h3><p>这些文字会进入公开页面，请不要填写敏感信息。</p></div></div>
		<div class="form-grid">${renderField({ scope: 'public', fieldCode: 'description', value: state.current.public_view.description })}
		${isLetter ? renderField({ scope: 'public', fieldCode: 'transcription', definition: letterTranscriptionDefinition, value: state.current.public_view.transcription }) : ''}</div>
		<details class="more-fields" data-details-key="public-supplement"><summary><span class="more-fields-summary-title">公开文字补充${publicSupplementFilled ? ` · 已填 ${publicSupplementFilled} 项` : ''}</span></summary>
		<div class="form-grid">${publicSupplementFields.map(({ fieldCode, definition }) => renderField({ scope: 'public', fieldCode, definition, value: state.current.public_view[fieldCode] })).join('')}</div></details>
	</section>
	<section class="form-section"><div class="section-heading"><div><h3>补充档案信息</h3><p>通用信息只填写一次；尚未完成的必填组自动展开，其余按需填写。</p></div></div>${moreFields}</section>`;
};

// 逐张图片的保存状态：已选择未保存 / 已暂存 / 已保存到草稿 / 失败，与保存流程逐张核对的结果一致。
const imageSaveStateLabel = (image) => {
	if (image.kind === 'existing') {
		return state.current._admin?.hasDraft ? '已保存到草稿' : '当前公开图片';
	}
	switch (image.upload?.state) {
		case 'staging': return '正在上传…';
		case 'staged': return '已暂存，将随草稿保存';
		case 'failed': return `上传失败：${image.upload.error ?? '请重试'}；下次保存只重试这张`;
		case 'saved': return '已保存到草稿';
		default: return '已选择，未保存';
	}
};
const renderImages = () => {
	const newImages = state.images.filter((image) => image.kind === 'new');
	const hasUnsavedImages = newImages.length > 0;
	const pendingBytes = newImages.reduce((total, image) => total + (image.file?.size ?? 0), 0);
	const formatSize = (bytes) => bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
	const available = state.adminMode === 'online' ? ` · 本次还可添加约 ${formatSize(Math.max(0, 60 * 1024 * 1024 - pendingBytes))}` : '';
	const needsPublicationCopyConfirmation = hasUnsavedImages && !state.confirmedPublicationCopies;
	const coverIndex = state.images.findIndex((image) => image.homepageCover);
	const categoryLabel = categoryForObjectType(state.current.core.object_type)?.label ?? '本分类';
	const imageCards = state.images.map((image, index) => {
		const altText = displayedImageDescription(state.current, image, index, state.images.length);
		return `
	<article class="image-card ${image.homepageCover ? 'is-homepage-cover' : ''}"><div class="image-preview"><button class="image-preview-open" type="button" data-image-lightbox="${escapeHtml(image.id)}" aria-label="放大查看第 ${index + 1} 张图片：${escapeHtml(altText)}"><img loading="lazy" decoding="async" src="${escapeHtml(image.previewUrl)}" alt="${escapeHtml(altText)}" />
		<span class="image-preview-hint">放大查看</span></button></div>
		<div class="image-meta"><strong>${escapeHtml(image.filename ?? image.file?.name ?? '新图片')}</strong>
		<span class="image-order-label">第 ${index + 1} 张${index === 0 ? ' · 详情首图' : ''}${image.homepageCover ? ' <em class="homepage-cover-badge">首页封面</em>' : ''}</span>
		<span class="image-save-label ${image.upload?.state === 'failed' ? 'is-upload-failed' : image.upload?.state === 'staged' ? 'is-upload-staged' : ''}">${escapeHtml(imageSaveStateLabel(image))}</span>
		<label class="image-description-field"><span>图片说明 <small>访客和屏幕阅读器可见</small></span>
		<textarea data-image-description data-image-id="${escapeHtml(image.id)}" maxlength="180" rows="3" placeholder="例如：明信片正面，富士山风景图">${escapeHtml(image.description ?? '')}</textarea>
		<small class="image-description-counter"><output data-image-counter="${escapeHtml(image.id)}">${(image.description ?? '').length}/180</output></small></label>
		<div class="image-actions">
		<button class="small-button homepage-cover-button" data-image-action="homepage-cover" data-image-id="${escapeHtml(image.id)}" type="button" aria-pressed="${Boolean(image.homepageCover)}" title="${image.homepageCover ? '再次指定，优先于同分类其他已指定档案' : '用于本分类首页封面，不改变详情页图片顺序'}">${image.homepageCover ? '首页封面 · 已选' : '设为首页封面'}</button>
		<button class="small-button" data-image-action="first" data-image-id="${escapeHtml(image.id)}" type="button" ${index === 0 ? 'disabled title="当前已是首图"' : ''}>设为首图</button>
		${state.images.length >= 4 ? `<select class="small-button image-position" data-image-position data-image-id="${escapeHtml(image.id)}" aria-label="将第 ${index + 1} 张移至指定位置"><option value="">移至第…</option></select>` : ''}
		<button class="small-button" data-image-action="up" data-image-id="${escapeHtml(image.id)}" type="button" ${index === 0 ? 'disabled' : ''}>向前</button>
		<button class="small-button" data-image-action="down" data-image-id="${escapeHtml(image.id)}" type="button" ${index === state.images.length - 1 ? 'disabled' : ''}>向后</button>
		${image.kind === 'existing' ? `<label class="replacement-label">替换<input class="replacement-input" data-image-id="${escapeHtml(image.id)}" type="file" accept="image/jpeg,image/png,image/webp" /></label>` : ''}
		<button class="small-button is-danger" data-image-action="remove" data-image-id="${escapeHtml(image.id)}" type="button">移除</button>
		</div></div></article>`;}).join('');
	const pendingRemoval = state.pendingRemovedImages.length ? `<div class="pending-removal-list">
		${state.pendingRemovedImages.map((image) => `<div class="pending-removal"><span>${escapeHtml(image.filename)} · 正式发布后进入本地回收区</span>
		<button class="small-button" data-image-action="undo-remove" data-image-filename="${escapeHtml(image.filename)}" type="button">${image.homepageCover && coverIndex < 0 ? '撤销移除并恢复封面' : '撤销移除'}</button></div>`).join('')}
	</div>` : '';
	const passed = state.imagePreflight.filter((entry) => entry.accepted);
	const blocked = state.imagePreflight.filter((entry) => !entry.accepted);
	const preflight = state.imagePreflight.length ? `<section class="image-preflight ${blocked.length ? 'has-blocked' : 'is-clear'}" aria-label="图片上传前检查结果">
		<div><strong>本次选图</strong><span>${passed.length} 张通过，${blocked.length} 张已拦截</span></div>
		${blocked.length ? `<ul>${blocked.map((entry) => `<li class="is-blocked"><strong>${escapeHtml(entry.name)}</strong><span>${escapeHtml(entry.messages.join('；'))}</span></li>`).join('')}</ul>` : ''}
		${passed.length ? `<details data-details-key="image-check-passed"><summary>核对通过的文件名</summary><ul>${passed.map((entry) => `<li class="is-accepted"><strong>${escapeHtml(entry.name)}</strong></li>`).join('')}</ul></details>` : ''}
	</section>` : '';
	return `<section class="form-section"><div class="section-heading"><div><h3>发布图片${state.images.length ? ` · ${state.images.length} 张` : ''}</h3></div></div>
		<label class="image-dropzone"><strong>${state.images.length ? '继续添加' : '选择'} JPG、PNG 或 WebP 发布副本</strong>
		<span>每次最多选择 50 张，单张不超过 30 MB${state.adminMode === 'online' ? '，每次保存新图共 60 MB 以内' : ''}。不接收 TIFF、RAW、PSD、DNG 或名称含“主档 / 原始”的文件。</span>
		<input id="image-input" type="file" accept="image/jpeg,image/png,image/webp" multiple /></label>
		${preflight}
		${hasUnsavedImages ? `<label class="confirm-box ${needsPublicationCopyConfirmation ? 'is-required' : ''}"><input id="publication-copy-confirm" type="checkbox" ${state.confirmedPublicationCopies ? 'checked' : ''} />
		<span><strong class="image-batch-size">待保存 ${newImages.length} 张 · ${formatSize(pendingBytes)}${available}</strong>
		我确认新选择的图片是从原始档案中另行制作、经过筛选并完成必要脱敏的发布副本，不是唯一主档或原始扫描件。
		<strong class="confirm-save-note">${needsPublicationCopyConfirmation ? '请先核对并勾选，保存草稿时才会上传。' : '已确认，保存草稿时将一并上传。'}</strong></span></label>` : ''}
		${state.images.length ? `<section class="homepage-cover-setting" aria-label="首页封面设置">
			<div><strong>首页封面 <span>${escapeHtml(categoryLabel)}</span></strong><p>${coverIndex >= 0 ? `本件指定第 ${coverIndex + 1} 张` : '本件未指定，保留自动挑选'}<small> · 正式发布后生效</small></p>
			<small>不改变详情页顺序。同类多件指定时，采用最近指定并正式发布的一件。</small></div>
			${coverIndex >= 0 ? '<button class="text-button" data-homepage-cover-clear type="button">取消本件指定</button>' : ''}
		</section><p class="image-caption-help">图片说明可留空，默认使用题名和图片位置。只描述能确认的内容，不推断人物身份。</p>` : ''}
		${state.images.length ? `<div class="image-list">${imageCards}</div>` : '<div class="empty-state">还没有图片。草稿可以暂时无图保存，但正式发布前至少需要一张。</div>'}
		${pendingRemoval}
		<div class="privacy-warning">已保存图片的“移除”和“替换”会先记录在草稿中。只有正式发布成功后，旧发布副本才会进入本地回收区；不会永久删除，也不会影响原始档案主文件。</div>
	</section>`;
};

const renderWithdrawnImages = () => {
	const imageCards = state.images.map((image, index) => `
		<figure class="withdrawn-image-card"><img src="${escapeHtml(image.previewUrl)}" alt="${escapeHtml(displayedImageDescription(state.current, image, index, state.images.length))}" />
		<figcaption><strong>${escapeHtml(image.filename ?? `图片 ${index + 1}`)}</strong><span>${escapeHtml(displayedImageDescription(state.current, image, index, state.images.length))} · 原发布顺序 ${index + 1}</span></figcaption></figure>`).join('');
	return `<section class="form-section"><div class="section-heading"><div><h3>撤销前的发布图片</h3>
		<p>这里只读显示撤销时保留的发布副本，不提供替换、移除或重新公开操作。</p></div></div>
		${imageCards ? `<div class="withdrawn-image-grid">${imageCards}</div>` : '<div class="empty-state">这条撤销记录没有可显示的发布图片。</div>'}</section>`;
};

const translationStateLabel = (value) => ({
	missing: '未翻译', draft: '草稿', review: '待审核', published: '已审核有效',
	partial: '部分需复核', stale: '需复核', invalid: '需修正', ineligible: '不能公开',
}[value] ?? '未翻译');

const adoptTranslationData = (data) => {
	state.translation.locale = data.locale ?? state.translation.locale ?? 'en';
	state.translation.data = data;
	state.translation.draft = deepClone(data.translation ?? {
		fields: {}, image_descriptions: {}, transcription_kind: 'none',
	});
	// 中文已删除的项不再出现于编辑表单；旧正式译文仍保留在私有版本/历史中。
	state.translation.draft.fields = Object.fromEntries(Object.entries(state.translation.draft.fields ?? {})
		.filter(([key]) => Object.hasOwn(data.source.fields, key)));
	state.translation.draft.image_descriptions = Object.fromEntries(Object.entries(state.translation.draft.image_descriptions ?? {})
		.filter(([key]) => Object.hasOwn(data.source.image_descriptions, key)));
	state.translation.dirty = false;
	state.translation.confirmed = new Set();
	state.translation.error = '';
};

const loadTranslation = async () => {
	const view = state.translation;
	if (view.loading) return;
	view.loading = true;
	view.error = '';
	try {
		const response = await fetch(`/api/admin/translations/${encodeURIComponent(view.itemId)}?locale=${view.locale ?? 'en'}`, { cache: 'no-store' });
		const data = await readApiJson(response);
		if (!response.ok) throw new Error(data.error ?? '译文内容暂时无法读取。');
		if (state.translation !== view) return;
		adoptTranslationData(data);
	} catch (error) { if (state.translation === view) view.error = error.message; }
	finally {
		view.loading = false;
		if (state.translation === view && state.activeTab === 'translation') { renderEditor(); updateHeader(); }
	}
};

const translationFieldLabel = (key) => {
	const field = key.split('.').at(-1);
	const labels = { title: '题名', description: '公开简介', date_display: '年代说明', tags: '检索标签',
		transcription: '原文译文', source_note: '来源说明', collector_note: '收藏者补充',
		image_descriptions: '图片说明', physical_location: '保管位置' };
	return labels[field] ?? fieldLabelOverrides[field] ?? commonDefinition(field)?.name ?? humanFieldLabel(field);
};

const translationSourceDisplay = (value) => Array.isArray(value) ? value.join('\n') : String(value ?? '');

const renderTranslationDraftPreview = () => {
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
		${Object.entries(fields).filter(([key]) => !['core.title', 'core.date_display', 'public_view.description', 'public_view.tags'].includes(key)).map(([key, value]) => `<dl><dt>${escapeHtml(translationFieldLabel(key))}</dt><dd>${escapeHtml(translationSourceDisplay(value))}</dd></dl>`).join('')}
	</div>`;
};

const renderTranslationBody = () => {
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
		const label = isImage ? `图片说明 · ${key.split('/').at(-1)}` : translationFieldLabel(key);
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
		<details class="form-section"><summary>查看译文草稿预览</summary><p>预览仅供维护核对；未审核草稿不会进入网站。</p><div class="translation-actions"><button class="quiet-button" type="button" data-translation-preview="zh-CN">中文</button><button class="quiet-button" type="button" data-translation-preview="${view.locale ?? 'en'}">${view.locale === 'th' ? 'ไทย' : 'English'}</button><button class="quiet-button" type="button" data-translation-action="refresh-preview">刷新预览</button></div>${renderTranslationDraftPreview()}</details>
		<section class="form-section"><h3>审核并发布译文</h3><label class="translation-reconfirm"><input type="checkbox" data-translation-publish-confirm/> 我已逐项对照公开原文，核对事实、不确定性、脱敏范围，并确认这些译文可以公开。</label><p>先保存草稿，再审核发布。系统仍须完成正式构建和安全发布，失败会恢复上次有效译文。</p><button type="button" class="publish-button" data-translation-action="publish">审核并发布译文</button></section>
	</div>`;
};

const saveEnglishTranslation = async (status = 'draft') => {
	const view = state.translation;
	if (!view.data || !view.draft) return;
	const nonemptyFields = Object.fromEntries(Object.entries(view.draft.fields ?? {}).filter(([, value]) =>
		Array.isArray(value) ? value.some((part) => part.trim()) : String(value).trim()));
	const nonemptyImages = Object.fromEntries(Object.entries(view.draft.image_descriptions ?? {}).filter(([, value]) => String(value).trim()));
	for (const [key, value] of Object.entries(nonemptyFields)) {
		const original = view.data.source.fields[key];
		if (Array.isArray(original) && (!Array.isArray(value) || value.length !== original.length || value.some((part) => !part.trim()))) {
			showToast(`${translationFieldLabel(key)}需要与原文逐项对应，请每行填写一项，共 ${original.length} 项。`, true); return;
		}
	}
	setBusy(true, '正在保存译文…', '译文草稿与正式档案数据分开保存');
	try {
		const data = await apiPost(`/api/admin/translations/${encodeURIComponent(view.itemId)}/save?locale=${view.locale ?? 'en'}`, {
			revision: view.data.revision, source_hash: view.data.source_hash, status,
			fields: nonemptyFields, image_descriptions: nonemptyImages,
			transcription_kind: view.draft.transcription_kind,
			confirmed_fields: [...view.confirmed],
		});
		adoptTranslationData(data); renderEditor(); updateHeader();
		showToast(status === 'review' ? '译文已保存并标记待审核，尚未公开。' : '译文草稿已保存，尚未公开。');
	} catch (error) { showToast(error.message, true); }
	finally { setBusy(false); }
};

elements.editorSurface.addEventListener('input', (event) => {
	const control = event.target;
	if (!control.matches('[data-translation-field]')) return;
	const draft = state.translation.draft;
	if (!draft) return;
	const key = control.dataset.translationField;
	const value = control.dataset.translationArray === 'true' ? control.value.split(/\r?\n/).map((part) => part.trim()) : control.value;
	if (control.dataset.translationImage === 'true') draft.image_descriptions[key] = value;
	else draft.fields[key] = value;
	state.translation.dirty = true;
	updateHeader(); updateTabCompletionBadges();
});

elements.editorSurface.addEventListener('change', async (event) => {
	const control = event.target;
	if (control.matches('[data-translation-confirm]')) {
		if (control.checked) state.translation.confirmed.add(control.dataset.translationConfirm);
		else state.translation.confirmed.delete(control.dataset.translationConfirm);
		state.translation.dirty = true; updateHeader();
	}
	if (control.matches('[data-translation-kind]')) {
		state.translation.draft.transcription_kind = control.value;
		state.translation.dirty = true; updateHeader();
	}
});

elements.editorSurface.addEventListener('click', async (event) => {
	const locale = event.target.closest('[data-translation-preview]');
	if (locale) { state.translation.previewLocale = locale.dataset.translationPreview; renderEditor(); return; }
	const button = event.target.closest('[data-translation-action]');
	if (!button) return;
	const action = button.dataset.translationAction;
	if (action === 'refresh-preview') { renderEditor(); return; }
	if (action === 'save' || action === 'review') { await saveEnglishTranslation(action === 'review' ? 'review' : 'draft'); return; }
	if (action === 'reload') {
		if (state.translation.dirty && !await confirmUnsavedChanges('刷新会放弃尚未保存的译文修改，确定刷新吗？')) return;
		state.translation.data = null; state.translation.error = ''; state.translation.dirty = false;
		void loadTranslation(); renderEditor(); return;
	}
	if (action === 'publish') {
		if (state.translation.dirty) { showToast('请先保存当前译文修改，再审核发布。', true); return; }
		const confirmed = elements.editorSurface.querySelector('[data-translation-publish-confirm]')?.checked === true;
		if (!confirmed) { showToast('请先勾选译文审核确认。', true); return; }
		const view = state.translation;
		const operation = beginCancellableOperation('publish-translation', '正在审核发布译文…', '执行正式构建与安全发布；中文档案和权限保持原有口径');
		try {
			const data = await apiPost(`/api/admin/translations/${encodeURIComponent(view.itemId)}/publish?locale=${view.locale ?? 'en'}`, { revision: view.data.revision, confirmed }, { operation });
			adoptTranslationData(data); renderEditor(); updateHeader(); showToast('译文审核与正式构建完成。');
		} catch (error) { showToast(error.message, true); }
		finally { finishCancellableOperation(operation); }
	}
});

const renderTranslation = () => `<section class="form-section"><label>译文语言 <select data-translation-locale><option value="en" ${state.translation.locale==='en'?'selected':''}>英语 English</option><option value="th" ${state.translation.locale==='th'?'selected':''}>泰语 ไทย</option><option value="ja" ${state.translation.locale==='ja'?'selected':''}>日语 日本語</option><option value="ko" ${state.translation.locale==='ko'?'selected':''}>韩语 한국어</option><option value="zh-Hant" ${state.translation.locale==='zh-Hant'?'selected':''}>繁體中文</option></select></label></section>`+renderTranslationBody();

const renderSpecific = () => {
	activeFieldIssueMap = buildFieldIssueMap('specific');
	const schema = state.current.metadata.schema;
	if (schema === 'common') {
		const typeCode = state.current.core.object_type;
		const typeOption = (state.dictionary.get('object_type') ?? []).find((option) => option.code === typeCode);
		const typeDisplay = typeOption ? `${typeOption.label}（${typeCode}）` : typeCode;
		return `<div class="empty-state">${escapeHtml(typeDisplay)}当前只使用通用管理元数据，不建立不存在的专属 21 维。</div>`;
	}
	const standard = state.standards.dimensions[schema];
	const coreCanonical = coreCanonicalFieldCodes();
	const requiredDimensions = currentCollectionRules()?.required_dimensions ?? [];
	const requiredByCode = new Map(requiredDimensions.map((dimension) => [dimension.dimension_code, dimension]));
	const collectionCodeFields = requiredDimensions.flatMap((dimension) =>
		(dimension.code_fields ?? []).map((codeField) => ({ dimension, codeField })));
	const collectionCodeFieldNames = new Map(requiredDimensions.map((dimension) => [
		dimension.dimension_code,
		new Set((dimension.code_fields ?? []).map((field) => field.field_code)),
	]));
	const globalCollectionCodeFieldNames = new Set(
		(state.standards.collectionCodeRules.global_code_fields ?? []).map((field) => field.field_code),
	);
	const localCollectionCodeFields = collectionCodeFields.filter(({ codeField }) =>
		codeField.scope !== 'core' && !coreCanonical.has(codeField.field_code));
	const encodingFields = localCollectionCodeFields.map(({ dimension, codeField }) => renderField({
		scope: codeField.scope === 'core' ? 'core' : 'metadata',
		dimension: dimension.dimension_code,
		fieldCode: codeField.field_code,
		definition: commonDefinition(codeField.field_code),
		value: collectionRuleFieldValue(dimension.dimension_code, codeField),
		required: true,
		readonly: codeField.scope === 'core',
		dictionaryKey: codeField.dictionary_key,
	})).join('');
	const orderedDimensions = [...standard.dimensions].sort((left, right) => {
		const leftRule = requiredByCode.get(left.dimension_code);
		const rightRule = requiredByCode.get(right.dimension_code);
		const leftRequiredWithoutCode = Boolean(leftRule && !leftRule.code_fields?.length);
		const rightRequiredWithoutCode = Boolean(rightRule && !rightRule.code_fields?.length);
		return Number(rightRequiredWithoutCode) - Number(leftRequiredWithoutCode);
	});
	const referenceFields = [];
	const cards = orderedDimensions.map((dimension) => {
		const values = state.current.metadata.dimensions[dimension.dimension_code] ?? {};
		const requiredRule = requiredByCode.get(dimension.dimension_code);
		const codeFieldNames = collectionCodeFieldNames.get(dimension.dimension_code) ?? new Set();
		const requiredFieldNames = new Set((requiredRule?.fields ?? []).map(normalizeRuleField).map((field) => field.field_code));
		const dimensionFieldCodesWithHistory = [...new Set([...dimension.fields,
			...Object.keys(values).filter((fieldCode) => hiddenSpecificFieldCodes.has(fieldCode) || hiddenCommonFieldCodes.has(fieldCode)),
		])];
		const visibleFieldCodes = dimensionFieldCodesWithHistory.filter((fieldCode) => {
			if (['master_file_path', 'access_file_path', 'publication_file_path', 'signatures', 'fingerprints'].includes(fieldCode) ||
				coreCanonical.has(fieldCode) || codeFieldNames.has(fieldCode) || globalCollectionCodeFieldNames.has(fieldCode)) return false;
			const retainedValue = hasMeaningfulValue(values[fieldCode]);
			if ((hiddenSpecificFieldCodes.has(fieldCode) || hiddenCommonFieldCodes.has(fieldCode)) &&
				!retainedValue && !requiredFieldNames.has(fieldCode) && !activeFieldIssueMap.has(fieldCode)) return false;
			if (referenceOnlyFieldCodes.has(fieldCode) && !requiredFieldNames.has(fieldCode) && !activeFieldIssueMap.has(fieldCode)) {
				referenceFields.push({ dimension, fieldCode, value: values[fieldCode] });
				return false;
			}
			return true;
		});
		const fields = visibleFieldCodes
			.map((fieldCode) => {
				const configuredField = (requiredRule?.fields ?? []).map(normalizeRuleField)
					.find((field) => field.field_code === fieldCode);
				const scope = configuredField?.scope === 'core' ? 'core' : 'metadata';
				const value = requiredRule
					? collectionRuleFieldValue(dimension.dimension_code, configuredField ?? fieldCode)
					: values[fieldCode];
				return renderField({
					scope,
					dimension: dimension.dimension_code,
					fieldCode,
					definition: commonDefinition(fieldCode),
					value,
					required: dimension.dimension_code === 'CD21' && fieldCode === 'redaction_status',
				});
			}).join('');
		if (!fields) return '';
		const filled = visibleFieldCodes.filter((fieldCode) => hasMeaningfulValue(
			requiredRule ? collectionRuleFieldValue(dimension.dimension_code, fieldCode) : values[fieldCode],
		)).length;
		const localRequiredFields = (requiredRule?.fields ?? []).map(normalizeRuleField)
			.filter((field) => field.scope !== 'core' && !coreCanonical.has(field.field_code) &&
				!globalCollectionCodeFieldNames.has(field.field_code));
		const satisfiedByBasicField = Boolean(requiredRule &&
			(requiredRule.fields ?? []).map(normalizeRuleField).some((field) =>
				(field.scope === 'core' || coreCanonical.has(field.field_code)) &&
				hasMeaningfulValue(collectionRuleFieldValue(dimension.dimension_code, field))));
		const hasRequiredValue = Boolean(requiredRule && (requiredRule.fields ?? []).some((field) =>
			hasMeaningfulValue(collectionRuleFieldValue(dimension.dimension_code, field))));
		const requiresOneField = Boolean(requiredRule && !requiredRule.code_fields?.length && localRequiredFields.length && !satisfiedByBasicField);
		const localCodeFieldCount = (requiredRule?.code_fields ?? []).map(normalizeRuleField)
			.filter((field) => field.scope !== 'core' && !coreCanonical.has(field.field_code)).length;
		const badge = requiresOneField
			? `<span class="dimension-required">${hasRequiredValue ? '必填 · 已填' : '必填 · 至少一项'}</span>`
			: localCodeFieldCount ? '<span class="dimension-code-moved">编码字段已前置</span>'
				: satisfiedByBasicField ? '<span class="dimension-code-moved">必填 · 由基本信息满足</span>' : '';
		const guidance = [dimension.rule, dimension.uncertainty_rule]
			.map((text) => String(text ?? '').trim()).filter(Boolean)
			.filter((text, index, entries) => entries.findIndex((entry) =>
				entry.replace(/[\s，。；：、]/g, '') === text.replace(/[\s，。；：、]/g, '')) === index)
			.join('；');
		const hasIssues = visibleFieldCodes.some((fieldCode) => activeFieldIssueMap.has(fieldCode));
		return `<details data-details-key="dimension-${escapeHtml(dimension.dimension_code)}" class="dimension-card ${requiresOneField ? 'is-required' : ''}" ${requiresOneField && !hasRequiredValue || hasIssues ? 'open' : ''}><summary><span>${escapeHtml(dimension.name)}${filled ? ` · 已填 ${filled} 项` : ''}</span>${badge}</summary>
		<div class="dimension-content">${guidance ? `<p class="field-help">${escapeHtml(guidance)}</p>` : ''}
		<div class="form-grid">${fields}</div></div></details>`;
	}).join('');
	const referenceFilled = referenceFields.filter(({ value }) => hasMeaningfulValue(value)).length;
	const referenceMarkup = referenceFields.length ? `<details class="more-fields" data-details-key="specific-references"><summary><span class="more-fields-summary-title">关联编号与地点代码（选填）${referenceFilled ? ` · 已填 ${referenceFilled} 项` : ''}</span></summary>
		<div class="form-grid">${referenceFields.map(({ dimension, fieldCode, value }) => renderField({
			scope: 'metadata', dimension: dimension.dimension_code, fieldCode, definition: commonDefinition(fieldCode), value,
			context: `${dimension.name}；仅在已有对应关联记录时填写。`,
		})).join('')}</div></details>` : '';
	return `<section class="form-section"><div class="section-heading"><div><h3>${escapeHtml(specificSchemaLabels[schema] ?? standard.system)}</h3><p>这里只填写当前类型独有的信息，通用信息不再重复显示。</p></div></div>
		<section class="collection-code-fields"><div class="collection-code-heading"><div><h4>收藏品编码组成字段</h4><p>以下字段全部必填，修改后会立即重新生成编码。</p></div><output data-collection-code-output>${escapeHtml(state.current.core.collection_code || '请先填写收藏品编码组成字段')}</output></div>
		<div class="form-grid">${encodingFields}</div><aside class="collection-code-logic is-inline" data-collection-code-logic>${renderCollectionCodeLogic()}</aside></section>
		<div class="section-heading secondary"><div><h4>其他属性字段</h4><p>待补的必填组自动展开；已填内容保留在分组中，关联编号集中在末尾。</p></div></div>${cards}${referenceMarkup}</section>`;
};

// 人工确认只属于当前图文版本。null 表示尚未勾选，false 表示维护者主动取消、需要单独核对。
const currentPrivacyReview = () => {
	const review = state.publicationReview;
	if (!review?.reviewId || state.dirty || state.pendingObjectCategory || review.itemId !== state.current?.core.item_id
		|| review.revision !== expectedRecordRevision() || !(review.expiresAt > Date.now())) return null;
	return review;
};

const privacyProgress = () => {
	const review = currentPrivacyReview();
	const count = review?.checked.filter(Boolean).length ?? 0;
	return { count, complete: count === privacyChecks.length, label: review ? `${count}/${privacyChecks.length}` : '待确认' };
};

const updatePrivacyControls = () => {
	const review = currentPrivacyReview();
	const surface = elements.editorSurface;
	const action = surface.querySelector('[data-privacy-bulk]');
	if (!review || !action) {
		updateTaskSummary();
		return;
	}
	const held = review.checked.filter(value => value === false).length;
	const available = review.checked.filter(value => value === null).length;
	const { label } = privacyProgress();
	surface.querySelector('[data-privacy-progress]').textContent = `已确认 ${label}${held ? ` · ${held} 项须单独确认` : ''}`;
	action.hidden = !available;
	action.textContent = held ? `我已核对，勾选其余 ${available} 项` : '我已逐项核对，一键全选';
	surface.querySelector('[data-privacy-undo]').hidden = !review.bulk.size;
	updateTabCompletionBadges();
	updateTaskSummary();
};

const changePrivacySelection = (control) => {
	const review = currentPrivacyReview();
	if (!review) {
		state.publicationReview = null;
		renderEditor();
		showToast('清单已失效，请为当前图文重新生成检查清单。', true);
		return;
	}
	if (control.matches('[data-privacy-index]')) {
		const index = Number(control.dataset.privacyIndex);
		review.checked[index] = control.checked;
		review.bulk.delete(index);
	} else {
		const undo = control.matches('[data-privacy-undo]');
		for (const input of elements.editorSurface.querySelectorAll('[data-privacy-index]')) {
			const index = Number(input.dataset.privacyIndex);
			if (input.disabled || (undo ? !review.bulk.has(index) : review.checked[index] !== null)) continue;
			input.checked = !undo;
			review.checked[index] = undo ? null : true;
			if (undo) review.bulk.delete(index);
			else review.bulk.add(index);
		}
	}
	updatePrivacyControls();
	if (control.hidden) {
		const next = elements.editorSurface.querySelector('[data-privacy-bulk]:not([hidden]), [data-privacy-undo]:not([hidden])');
		next?.focus({ preventScroll: true });
	}
};

const currentVersionPublished = () => !state.dirty && !state.isNew && !state.pendingObjectCategory &&
	state.current?._admin?.hasOfficial && !state.current._admin.hasDraft && pvIsPublished(state.current);

const renderPrivacy = () => {
	const core = state.current.core;
	if (currentVersionPublished()) {
		const message = state.publicationResult?.itemId === core.item_id ? state.publicationResult.message : '当前公开版本没有待发布修改。';
		return `<section class="form-section"><h3>已发布</h3>
			<p class="publication-result" role="status">${escapeHtml(message)}
			<a href="${escapeHtml(publicPreviewUrl(`/archive/${encodeURIComponent(core.item_id)}/`))}">查看当前公开页</a></p>
			<p>修改资料或图片后，可再次预览并核对新版本。</p></section>`;
	}
	const review = currentPrivacyReview();
	const ready = Boolean(review);
	const qualityWarnings = contentQualityWarnings();
	const officialForCompare = state.officialSnapshot && pvIsPublished(state.officialSnapshot)
		? state.officialSnapshot : null;
	const changeCount = officialForCompare ? publicationChangeEntries().length : 0;
	const changeSummaryMarkup = officialForCompare ? `<div class="publication-change-summary ${changeCount ? 'has-changes' : ''}">
		<span>${changeCount
		? `相对当前已发布版本修改了 ${changeCount} 项，正式发布前请在“发布前预览”最后扫一眼对照。`
		: '当前内容与已发布版本一致，没有需要对照的修改。'}</span>
		<button class="issue-button" data-issue-tab="preview" type="button">查看发布前预览</button></div>` : '';
	return `<section class="form-section"><div class="section-heading"><div><h3>隐私与正式发布</h3><p>核对这件档案的文字和图片。任何一项有疑问，请先留空。</p></div></div>
		<div class="status-grid"><div class="status-card"><span>档案状态</span><strong>${escapeHtml(core.record_status === 'ACT' ? '有效' : core.record_status === 'WDR' ? '已撤销' : '草稿／暂停')}</strong></div>
		<div class="status-card"><span>隐私等级</span><strong>${escapeHtml(core.privacy_level === 'G' ? '可公开' : core.privacy_level === 'R' ? '限制' : '待判断')}</strong></div>
		<div class="status-card"><span>使用状态</span><strong>${escapeHtml(core.use_status === 'U3' ? '已发布' : '未发布')}</strong></div></div>
		${renderContentQualityPanel(qualityWarnings, '发布前内容质量提示')}
		${changeSummaryMarkup}
		${ready ? `<div class="privacy-bulk">
			<strong role="status" data-privacy-progress></strong>
			<button class="quiet-button" type="button" data-privacy-bulk hidden>我已逐项核对，一键全选</button>
			<button class="quiet-button" type="button" data-privacy-undo hidden>撤销一键勾选</button>
			<small>只确认本次清单。手动取消的项目需单独勾选，修改图文后需重新核对。</small>
		</div>` : '<button class="quiet-button" type="button" data-prepare-publication>保存并生成本次检查清单</button>'}
		<ol class="privacy-list">${privacyChecks.map((text, index) => `<li><label class="privacy-item"><input type="checkbox" data-privacy-index="${index}" ${ready && review.checked?.[index] ? 'checked' : ''} ${ready ? '' : 'disabled'} /><span>${index + 1}. ${escapeHtml(text)}</span></label></li>`).join('')}</ol>
		<div class="privacy-warning">${ready ? '全部确认后，点击“检查并发布”才会提交。' : '生成清单后才能勾选。保存和核对均不会公开档案。'}</div>
	</section>`;
};

let privacyExpiryTimer;
const schedulePrivacyExpiry = () => {
	clearTimeout(privacyExpiryTimer);
	const review = currentPrivacyReview();
	if (!review) return;
	privacyExpiryTimer = setTimeout(() => {
		if (state.publicationReview !== review || activeOperation) return;
		state.publicationReview = null;
		if (state.activeTab === 'privacy' || state.activeTab === 'preview') {
			renderEditor();
			showToast('本次清单已过期，请重新生成并核对。', true);
		} else updateTabCompletionBadges();
		updateTaskSummary();
	}, review.expiresAt - Date.now());
};

const preparePublicationReview = async () => {
	if (activeOperation) { showToast('当前操作仍在进行，请稍候。', true); return; }
	try {
		if (state.pendingObjectCategory || !state.current?.core?.object_type || state.dirty || state.isNew || !state.current?._admin?.hasDraft) {
			await saveDraft({ reload: false, silent: true });
		}
		if (state.pendingObjectCategory || state.dirty) throw new Error('保存期间又有新输入，请先保存这些修改，再逐项确认。');
		const record = state.current, sequence = state.editSequence;
		setBusy(true, '正在生成本次检查清单…', '核对当前草稿、图片内容和顺序');
		const review = await apiPost('/api/publication-review', { itemId: record.core.item_id, expectedRevision: expectedRecordRevision() });
		if (state.current !== record || state.editSequence !== sequence || state.dirty || state.pendingObjectCategory) throw new Error('生成期间内容已改变，请重新生成清单。');
		state.publicationReview = review.reviewId && !review.issues?.length
			? { ...review, itemId: record.core.item_id, checked: privacyChecks.map(() => null), bulk: new Set() }
			: null;
		schedulePrivacyExpiry();
		state.validationIssues = review.issues ?? [];
		if (state.validationIssues.length) {
			state.activeTab = 'preview';
			showToast('仍有待补项目，请按清单定位并补齐，当前不会发布。', true);
		} else if (state.publicationReview) state.activeTab = 'privacy';
		else throw new Error('未能生成有效清单，请重新核对。');
		renderTabs(); renderEditor(); updateHeader();
		const action = elements.editorSurface.querySelector('[data-privacy-bulk], .check-panel .issue-button');
		action?.focus({ preventScroll: true });
		action?.scrollIntoView({ block: 'center' });
	} catch (error) { showToast(error.message, true); }
	finally { setBusy(false); }
};
elements.editorSurface.addEventListener('click', event => {
	if (event.target.closest('[data-prepare-publication]')) void preparePublicationReview();
	const action = event.target.closest('[data-privacy-bulk], [data-privacy-undo]');
	if (action && !action.hidden && !activeOperation) changePrivacySelection(action);
});

const isAccessionDate = (value) => {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
	const day = new Date(`${value}T00:00:00Z`);
	return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
};

const currentPreviewIssues = () => {
	const issues = [];
	const add = (code, tab, message, field = '') => issues.push({ code, tab, message, field });
	if (state.pendingObjectCategory) add('exact_type', 'basic', '请选择精确类型。', 'object_type');
	for (const definition of state.standards.commonFields.fields.filter((candidate) => candidate.required)) {
		if (['record_status', 'item_id', 'privacy_level', 'created_date'].includes(definition.field_code)) continue;
		const value = state.current.core[definition.field_code];
		if (!hasMeaningfulValue(value) || (typeof value === 'string' && !value.trim())) {
			add(`required_${definition.field_code}`, 'basic', `${definition.name}尚未填写。`, definition.field_code);
		}
	}
	const date = state.current.core.accession_date;
	if (date && !isAccessionDate(date)) add('date_format', 'basic', '请填有效入藏日期，例如 2001-02-03。', 'accession_date');
	if (state.current.metadata.schema !== schemaForType(state.current.core.object_type)) {
		add('schema', 'specific', '藏品类型与对象专属信息结构不一致。');
	}
	if (state.current.core.object_type === 'CRD' &&
		!['RD-CLEAR', 'RD-MASK', 'RD-PART'].includes(state.current.metadata.dimensions?.CD21?.redaction_status)) {
		add('card_redaction_status', 'specific', '请核对卡片并选择实际遮盖情况。', 'redaction_status');
	}
	for (const issue of getCollectionCodeResult().issues) {
		// 显示年代等字段同时参与必填和编码校验，同一缺项只需处理一次。
		if (issue.field && issues.some(entry => entry.tab === issue.tab && entry.field === issue.field)) continue;
		issues.push(issue);
	}
	if (!state.images.length) add('images_empty', 'images', '正式发布前至少需要一张发布图片。');
	if (state.images.some((image) => image.kind === 'new') && !state.confirmedPublicationCopies) {
		add('publication_copy_confirmation', 'images', '请先确认新增图片是经过筛选、压缩并完成必要脱敏的发布副本；确认后才能保存草稿。', 'publication-copy-confirm');
	}
	if (!currentVersionPublished() && !privacyProgress().complete) add('privacy_confirmation', 'privacy', '正式发布前，请完成本次隐私检查。');
	const serverIssues = state.validationIssues.filter((issue) => issue.code !== 'privacy_confirmation' &&
		!issues.some((candidate) => candidate.code === issue.code ||
			(candidate.field && candidate.field === issue.field && candidate.tab === issue.tab)));
	// 按录入顺序定位，避免从图片返回时先跳到批次，再回头找入藏日期。
	const order = isMobileLayout() && state.activeTab !== 'basic'
		? ['object_type', 'accession_date', 'title', 'date_display', 'batch_id', 'physical_location'] : primaryCoreFields;
	const rank = (issue) => issue.tab === 'basic' && order.includes(issue.field) ? order.indexOf(issue.field) : order.length;
	return [...issues, ...serverIssues].sort((a, b) => rank(a) - rank(b));
};

const draftSavePrerequisiteIssues = () => {
	const issues = [];
	const add = (code, tab, message, field = '') => issues.push({ code, tab, message, field });
	if (state.pendingObjectCategory || !state.current?.core?.object_type) {
		add('draft_object_type', 'basic', state.pendingObjectCategory
			? '草稿未保存：请先选择当前分类下的精确类型。'
			: '草稿未保存：请先选择正式的藏品类型。', 'object_type');
	}
	if (!isAccessionDate(state.current?.core?.accession_date)) {
		add('draft_accession_date', 'basic', '草稿未保存：请先填写正确的入藏日期。', 'accession_date');
	}
	if (!state.current?.core?.title?.trim()) {
		add('draft_title', 'basic', '草稿未保存：请先填写题名。', 'title');
	}
	if (state.images.some((image) => image.kind === 'new') && !state.confirmedPublicationCopies) {
		add('publication_copy_confirmation', 'images', '草稿未保存：请先确认新增图片是经过筛选、压缩并完成必要脱敏的发布副本。', 'publication-copy-confirm');
	}
	return issues;
};

// 底栏只做导航和生成清单。勾选与正式发布始终由两个独立的操作完成。
const nextRecordStep = (issues) => {
	const { activeTab } = state;
	if (activeTab === 'translation' || isWithdrawn()) return null;
	if (currentVersionPublished()) {
		return activeTab === 'privacy' ? null : { action: 'view', label: '查看公开页' };
	}
	const image = issues.find(issue => issue.tab === 'images');
	const basic = issues.find(issue => issue.tab === 'basic');
	const specific = issues.find(issue => issue.tab === 'specific');
	const exact = issues.find(issue => issue.code === 'exact_type');
	const first = exact ?? (activeTab === 'images' ? image : null) ?? basic ?? image ?? specific;
	if (first) {
		if (first.code === 'images_empty') return { tab: 'images', field: 'image-input', label: '选择图片' };
		if (first.code === 'publication_copy_confirmation') return { tab: 'images', field: first.field, label: '核对发布副本' };
		const quick = first.tab === 'basic' && isMobileLayout() && activeTab !== 'basic' && primaryCoreFields.includes(first.field);
		const labels = { accession_date: '核对入藏日期', title: '填写题名', date_display: '填写年代',
			batch_id: '填写批次编号', physical_location: '填写存放位置', country: '补充地点', themes: '选择主题',
			condition_grade: '选择保存等级', condition_details: '核对保存情况', redaction_status: '核对遮盖情况' };
		return { tab: quick ? 'quick' : first.tab, field: first.field,
			label: exact ? '选择精确类型' : labels[first.field] ?? ({ basic: '补基本信息', images: '检查图片', specific: '补专属信息' })[first.tab] };
	}
	if (activeTab !== 'preview' && activeTab !== 'privacy') return { tab: 'preview', label: '发布前预览' };
	if (!currentPrivacyReview()) return { action: 'review',
		label: state.dirty || state.isNew || !state.current._admin?.hasDraft ? '保存并生成清单' : '生成隐私清单' };
	if (activeTab === 'preview') return { tab: 'privacy', label: '回到隐私清单' };
	const { count, complete } = privacyProgress();
	return complete ? null : { action: 'check', label: `继续核对 ${count}/${privacyChecks.length}` };
};

const syncRecordActions = (issues) => {
	if (state.recordViewMode !== 'editor' || isWithdrawn() || state.activeTab === 'translation') return;
	const step = nextRecordStep(issues);
	const next = document.querySelector('#mobile-next-button');
	next.hidden = !step;
	if (step) next.textContent = step.label;
	const showPublish = state.activeTab === 'privacy' && !step && !currentVersionPublished() && privacyProgress().complete;
	elements.publishButton.hidden = !showPublish;
	elements.dockPublishButton.hidden = !showPublish;
	if (currentVersionPublished() && state.activeTab === 'privacy') {
		elements.saveDraftButton.hidden = true;
		hideRecordActionDock();
	}
};

const updateTaskSummary = () => {
	if (!state.current || state.workspaceMode !== 'records') {
		elements.taskSummary.hidden = true;
		return;
	}

	const readonly = isWithdrawn();
	const issues = readonly ? [] : currentPreviewIssues().filter((issue) => issue.code !== 'privacy_confirmation');
	syncRecordActions(issues);
	const tabOrder = ['basic', 'images', 'specific'];
	const tabLabels = { basic: '基本资料', images: '发布图片', specific: '专属资料', privacy: '隐私确认' };
	const counts = new Map(tabOrder.map((tab) => [tab, issues.filter((issue) => issue.tab === tab).length]));
	const waitingForExactType = Boolean(state.pendingObjectCategory);
	const privacy = privacyProgress();
	let title = privacy.complete ? '隐私检查已确认' : '完成隐私检查并发布';
	let detail = privacy.complete ? '请核对预览，确认无误后可正式发布。' : '资料与发布图片已齐备，请确认本次图文的隐私检查清单。';

	if (readonly) {
		title = state.current._admin?.canRestoreWithdrawn ? '如需修改，先恢复为草稿' : '保留为只读撤销记录';
		detail = state.current._admin?.canRestoreWithdrawn
			? '恢复不会直接公开；完成内容、图片和隐私检查后才可以重新发布。'
			: state.current._admin?.restoreWithdrawnReason || '当前记录仅用于本地追溯。';
	} else if (waitingForExactType) {
		title = '先选择精确资料类型';
		detail = '完成精确类型后，系统才能套用正确的专属字段和编码规则。';
	} else if (currentVersionPublished()) {
		title = '当前档案已发布';
		detail = '修改资料或图片后，再检查新版本。';
	} else if (issues.length) {
		const firstTab = tabOrder.find((tab) => (counts.get(tab) ?? 0) > 0) ?? issues[0].tab;
		title = `继续完善${tabLabels[firstTab] ?? '档案资料'}`;
		detail = `目前还有 ${issues.length} 个发布前待补项目，先从最靠前的一组开始。`;
	} else if (!currentPrivacyReview()) {
		title = state.activeTab === 'preview' || state.activeTab === 'privacy' ? '生成隐私检查清单' : '预览档案';
		detail = '请核对公开文字和图片顺序。生成清单时会保存草稿，尚不会公开。';
	}

	elements.taskSummaryTitle.textContent = title;
	elements.taskSummaryDetail.textContent = detail;
	if (readonly) {
		elements.taskChips.innerHTML = '<span class="task-chip is-muted">基本资料 · 只读</span><span class="task-chip is-muted">发布图片 · 只读</span>';
	} else if (currentVersionPublished()) {
		elements.taskChips.innerHTML = '<span class="task-chip is-complete">无待发布修改</span>';
	} else {
		elements.taskChips.innerHTML = `${tabOrder.map((tab) => {
			const count = counts.get(tab) ?? 0;
			return `<button class="task-chip ${count ? 'is-warning' : 'is-complete'}" type="button" data-task-tab="${tab}">${tabLabels[tab]} · ${count ? `待处理 ${count} 项` : '完成'}</button>`;
		}).join('')}<button class="task-chip ${privacy.complete ? 'is-complete' : 'is-pending'}" type="button" data-task-tab="privacy">隐私确认 · ${privacy.label}</button>`;
	}
	elements.taskSummary.hidden = false;
};

const contentQualityWarnings = () => {
	if (!state.current) return [];
	const record = state.current;
	const title = record.core.title?.trim() ?? '';
	const description = record.public_view.description?.trim() ?? '';
	const warnings = [];
	const add = (code, tab, field, message) => warnings.push({ code, tab, field, message });
	if (title && (title.length < 4 || /^(未命名|无题|老照片|照片|明信片|信件|证件|档案)$/.test(title))) {
		add('quality_title_generic', 'basic', 'title', '题名较宽泛，建议加入人物、地点、物件或事件线索，便于以后识别。');
	}
	if (title && state.records.some((candidate) =>
		candidate.core.item_id !== record.core.item_id && candidate.core.title?.trim() === title)) {
		add('quality_title_duplicate', 'basic', 'title', '题名与另一条档案完全相同，建议核对是否需要增加区分信息。');
	}
	if (description && description.length < 30) {
		add('quality_description_short', 'basic', 'description', '公开简介较短，建议补充资料内容、来源或仍待确认的线索。');
	}
	if (title && description && description.replace(/[，。；：、\s]/g, '') === title.replace(/\s/g, '')) {
		add('quality_description_repeats_title', 'basic', 'description', '公开简介与题名基本重复，建议补充题名之外的信息。');
	}
	const missingDescriptions = state.images.filter((image) => !image.description?.trim()).length;
	if (missingDescriptions) {
		add('quality_image_descriptions_missing', 'images', '', `${missingDescriptions} 张图片尚未填写人工说明；建议区分正面、背面或细节。`);
	}
	const filledDescriptions = state.images.map((image) => image.description?.trim()).filter(Boolean);
	if (filledDescriptions.length > 1 && new Set(filledDescriptions).size === 1) {
		add('quality_image_descriptions_duplicate', 'images', '', '多张图片使用了完全相同的说明，建议分别说明正反面或画面差异。');
	}
	const uncertaintyWords = /未知|不详|疑似|可能|约|待考|尚未|无法确认|暂不能确认/;
	if (record.core.evidence_level === 'D' && description.length >= 20 && !uncertaintyWords.test(description)) {
		add('quality_uncertainty_tone', 'basic', 'description', '证据等级仍为“未知”，但公开简介没有不确定性提示；请核对是否把推测写成了确定事实。');
	}
	return warnings;
};

const renderContentQualityPanel = (warnings, title = '内容质量提示') => `<section class="content-quality-panel ${warnings.length ? 'has-warning' : 'is-complete'}">
	<div><strong>${escapeHtml(title)}</strong><span>这些提示帮助人工复核，不会自动改写资料，也不阻止保存草稿。</span></div>
	${warnings.length ? `<ul>${warnings.map((warning) => `<li><button class="issue-button" data-issue-tab="${escapeHtml(warning.tab)}" data-issue-field="${escapeHtml(warning.field)}" type="button">${escapeHtml(warning.message)}</button></li>`).join('')}</ul>` : '<p>当前未发现明显的题名、简介或图片说明质量问题。</p>'}
</section>`;

// —— 发布前真实预览 ————————————————————————————————————————————
// 以下函数逐条对应正式网站的实现，保证预览与访客页面一致：
//   site/src/data/archive-view.ts       → pvCreateRecordView / pvSpecificMetadataFacts / pvDisplayCode
//   site/src/data/archive-rights.ts     → pvPublicUsagePolicy
//   site/src/data/archive-categories.ts → pvCategorySlug
//   site/src/pages/archive/[id].astro   → renderPreview 输出的页面结构与样式
// 正式页面的展示规则变化时，需要同步修改这里。

const pvHasText = (value) => typeof value === 'string' && value.trim().length > 0;
const pvUniqueText = (values) => [...new Set(values.filter(pvHasText).map((value) => value.trim()))];

let pvCodeIndex = null;
const pvCodeEntry = (code) => {
	if (!pvHasText(code)) return undefined;
	if (!pvCodeIndex) {
		pvCodeIndex = new Map();
		for (const entries of state.dictionary.values()) {
			for (const entry of entries) if (!pvCodeIndex.has(entry.code)) pvCodeIndex.set(entry.code, entry);
		}
	}
	return pvCodeIndex.get(code.trim());
};
const pvCodeLabel = (code) => pvCodeEntry(code)?.label ?? code;
const pvDisplayCode = (code) => (pvHasText(code) ? `${pvCodeLabel(code)}（${code.trim()}）` : '');
const pvTypeLabel = (type) => pvCodeLabel(type);
const pvIsPublished = (record) =>
	record.core.record_status === 'ACT' && record.core.use_status === 'U3' && record.core.privacy_level === 'G';
const pvDecade = (dateDisplay) => {
	return getDecade(dateDisplay);
};

// 对应 createArchiveRecordView；gallery 传入时用编辑器当前图片（含未保存草稿图）替代正式发布路径。
const pvCreateRecordView = (record, gallery = null) => {
	const core = record.core;
	const publicView = record.public_view ?? {};
	const dateDisplay = core.date_display?.trim() ?? '';
	// 地点只有 core 结构化字段一个填写位置，展示文字和筛选值都由它推导。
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
		typeLabel: pvTypeLabel(core.object_type),
		dateDisplay,
		decade: pvDecade(dateDisplay),
		placeDisplay,
		placeFilters,
		description: publicView.description?.trim() ?? '',
		transcription: publicView.transcription?.trim() ?? '',
		tags: pvUniqueText(publicView.tags ?? []),
		images,
		imageDescriptions,
	};
};

const pvFormatValue = (value, includeCodes) => {
	if (Array.isArray(value)) {
		return value.map((entry) => pvFormatValue(entry, includeCodes)).filter(Boolean).join('、');
	}
	if (typeof value === 'number') return String(value);
	if (typeof value !== 'string' || value.trim() === '') return '';
	const trimmed = value.trim();
	const entry = pvCodeEntry(trimmed);
	return entry ? (includeCodes ? `${entry.label}（${entry.code}）` : entry.label) : trimmed;
};

const pvSpecificMetadataFacts = (record, { includeCodes = false } = {}) => {
	const definitions = state.standards?.dimensions?.[record.metadata?.schema]?.dimensions ?? [];
	const visitorFirstFields = new Set(['people', 'body_transcription', 'message_transcription', 'transcription']);
	const values = record.metadata?.dimensions ?? {};
	return definitions.flatMap((definition) => {
		const dimensionValue = values[definition.dimension_code];
		if (!dimensionValue) return [];
		const formattedValues = (definition.fields ?? [])
			.map((field) => (visitorFirstFields.has(field) ? '' : pvFormatValue(dimensionValue[field], includeCodes)))
			.filter(Boolean);
		if (!formattedValues.length) return [];
		return [{
			label: definition.name,
			value: formattedValues.join('；'),
			code: includeCodes ? definition.dimension_code : undefined,
		}];
	});
};

// 对应 archive-rights.ts 的公开使用政策。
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
const pvPublicUsagePolicy = (rightsStatus) => {
	const normalizedStatus = rightsStatus?.trim() || 'UNK';
	const policy = pvUsagePolicies[normalizedStatus] ?? pvUsagePolicies.UNK;
	return { statusLabel: pvCodeEntry(normalizedStatus)?.label ?? '权利不明', ...policy };
};

const pvCategorySlug = (objectType) =>
	objectTypeCategories().find((category) => (category.object_types ?? []).includes(objectType))?.slug;
const pvCategoryLabel = (slug) =>
	objectTypeCategories().find((category) => category.slug === slug)?.label ?? '';
const pvImageRole = (description, index) =>
	['正面', '背面', '封面', '内页', '全景', '细节'].find((role) => description.includes(role)) ?? `图片 ${index + 1}`;
const pvFormatDisplayDate = (value) => {
	const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	return match ? `${match[1]}年${Number(match[2])}月${Number(match[3])}日` : value?.trim() ?? '';
};
const pvNormalizePlaceLabel = (value) => value.trim().replace(/[省市区县]$/, '');

// —— 发布前变更对照 ————————————————————————————————————————————
// 只对照编辑器实际维护的字段：发布时服务器派生的地点显示文字、地点筛选值
// （public_view.place_display / place_filters）不在草稿中维护，跳过不比。
// 草稿隔离状态在发布时统一恢复；图片在专门的清单中对照，避免重复计数。
const compareSkipCoreFields = new Set(['updated_date', 'record_status', 'privacy_level', 'use_status', 'id_check', 'required_check', 'publication_file_path']);
const comparePublicViewFields = [
	['description', '公开简介'],
	['transcription', '公开转录'],
	['revision_note', '修订说明'],
	['tags', '标签'],
];
const compareValueFilled = (value) => Array.isArray(value)
	? value.some((entry) => compareValueFilled(entry))
	: value !== null && value !== undefined && String(value).trim() !== '';
const sameCompareValue = (left, right) => {
	const leftEmpty = !compareValueFilled(left);
	const rightEmpty = !compareValueFilled(right);
	if (leftEmpty || rightEmpty) return leftEmpty === rightEmpty;
	return JSON.stringify(left) === JSON.stringify(right);
};
const compareValueText = (value) => {
	if (Array.isArray(value)) {
		const entries = value.filter(compareValueFilled);
		return entries.length ? entries.map((entry) => compareValueText(entry)).join('、') : '（未填写）';
	}
	if (!compareValueFilled(value)) return '（未填写）';
	const text = String(value).trim();
	const entry = pvCodeEntry(text);
	return entry ? `${entry.label}（${text}）` : text;
};
const compareImageFilename = (publicPath) => String(publicPath ?? '').split('/').filter(Boolean).at(-1) ?? '';
const dimensionNameMap = (schema) => new Map(
	(state.standards?.dimensions?.[schema]?.dimensions ?? [])
		.map((dimension) => [dimension.dimension_code, dimension.name]));

const publicationChangeEntries = () => {
	const official = state.officialSnapshot;
	const current = state.current;
	if (!official || !current || !pvIsPublished(official)) return [];
	const entries = [];
	const append = (group, label, code, from, to) => entries.push({ group, label, code, from, to });
	const officialCore = official.core ?? {};
	const currentCore = current.core ?? {};
	for (const fieldCode of new Set([...Object.keys(officialCore), ...Object.keys(currentCore)])) {
		if (compareSkipCoreFields.has(fieldCode)) continue;
		if (!sameCompareValue(officialCore[fieldCode], currentCore[fieldCode])) {
			append('basic', humanFieldLabel(fieldCode), fieldCode, officialCore[fieldCode], currentCore[fieldCode]);
		}
	}
	const officialDimensions = official.metadata?.dimensions ?? {};
	const currentDimensions = current.metadata?.dimensions ?? {};
	const dimensionNames = dimensionNameMap(current.metadata?.schema ?? official.metadata?.schema ?? '');
	for (const dimensionCode of new Set([...Object.keys(officialDimensions), ...Object.keys(currentDimensions)])) {
		const officialFields = officialDimensions[dimensionCode] ?? {};
		const currentFields = currentDimensions[dimensionCode] ?? {};
		for (const fieldCode of new Set([...Object.keys(officialFields), ...Object.keys(currentFields)])) {
			if (sameCompareValue(officialFields[fieldCode], currentFields[fieldCode])) continue;
			const dimensionName = dimensionNames.get(dimensionCode);
			const fieldLabel = humanFieldLabel(fieldCode);
			append('specific',
				dimensionName && dimensionName !== fieldLabel ? `${fieldLabel}（${dimensionName}）` : fieldLabel,
				`${dimensionCode}.${fieldCode}`, officialFields[fieldCode], currentFields[fieldCode]);
		}
	}
	const officialPublicView = official.public_view ?? {};
	const currentPublicView = current.public_view ?? {};
	for (const [fieldCode, label] of comparePublicViewFields) {
		if (!sameCompareValue(officialPublicView[fieldCode], currentPublicView[fieldCode])) {
			append('public', label, fieldCode, officialPublicView[fieldCode], currentPublicView[fieldCode]);
		}
	}
	// 图片以编辑器当前状态（state.images，含尚未保存的调整）对照已发布清单与说明。
	const officialImages = officialCore.publication_file_path ?? [];
	const currentImageNames = state.images.map((image) => image.filename ?? '');
	if (!sameCompareValue(officialImages.map(compareImageFilename), currentImageNames)) {
		append('images', '发布图片清单', 'publication_file_path',
			officialImages.map(compareImageFilename), currentImageNames);
	}
	const officialDescriptions = officialPublicView.image_descriptions ?? [];
	const descriptionCount = Math.max(officialDescriptions.length, state.images.length);
	for (let index = 0; index < descriptionCount; index += 1) {
		const currentDescription = state.images[index]?.description ?? '';
		if (sameCompareValue(officialDescriptions[index], currentDescription)) continue;
		append('images', `第 ${index + 1} 张图片说明`, `image_descriptions.${index + 1}`,
			officialDescriptions[index] ?? '', currentDescription);
	}
	return entries;
};

const publicationChangeGroups = [
	['basic', '基本信息'],
	['specific', '专属资料'],
	['public', '公开内容'],
	['images', '发布图片'],
];

const renderPublicationChangeReview = (title = '本次修改对照') => {
	const official = state.officialSnapshot;
	if (!official || !pvIsPublished(official)) return '';
	const entries = publicationChangeEntries();
	const groups = publicationChangeGroups
		.filter(([group]) => entries.some((entry) => entry.group === group));
	return `<section class="publication-change-review ${entries.length ? 'has-changes' : 'is-identical'}" aria-labelledby="publication-change-heading">
		<div class="publication-change-heading"><div><h2 id="publication-change-heading">${escapeHtml(title)}</h2>
			<p>${entries.length
		? `相对当前已发布版本共修改 ${entries.length} 项；正式发布前请最后扫一眼。`
		: '当前内容与已发布版本一致，没有发现修改。'}</p></div>
			<span class="publication-change-mark">管理端对照 · 不进入公开页面</span></div>
		${entries.length ? `<table class="publication-change-table">
			<thead><tr><th scope="col">字段</th><th scope="col">已发布版本</th><th scope="col">本次修改</th></tr></thead>
			<tbody>${groups.map(([group, label]) => `
				<tr class="publication-change-group"><td colspan="3">${escapeHtml(label)}</td></tr>
				${entries.filter((entry) => entry.group === group).map((entry) => `
				<tr><th scope="row">${escapeHtml(entry.label)}</th>
					<td data-compare-label="已发布版本">${escapeHtml(compareValueText(entry.from))}</td>
					<td data-compare-label="本次修改">${escapeHtml(compareValueText(entry.to))}</td></tr>`).join('')}`).join('')}
			</tbody></table>` : ''}
	</section>`;
};

const renderPreview = () => {
	const record = state.current;
	const issues = currentPreviewIssues();
	const qualityWarnings = contentQualityWarnings();
	const isLetter = record.core.object_type === 'LET';
	const view = pvCreateRecordView(record, state.images);
	const currentCategorySlug = pvCategorySlug(view.objectType);
	const currentCategoryLabel = pvCategoryLabel(currentCategorySlug);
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
	// “地点”行的同地点链接取最能定位的一层结构化地点（优先市级），含“未知”的层级跳过。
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
		const entry = pvCodeEntry(code);
		return { label, value: entry?.label ?? code, description: entry?.definition ?? '以当前档案记录为准。' };
	};
	const recordStatusFacts = [
		codeStatusFact('研究状态', record.core.research_status),
		codeStatusFact('证据等级', record.core.evidence_level),
		record.core.updated_date
			? { label: '最后更新', value: pvFormatDisplayDate(record.core.updated_date), description: '公开档案最近一次修改的日期。' }
			: undefined,
	].filter(Boolean);
	const specificFacts = pvSpecificMetadataFacts(record);
	const researchManagementFacts = compactFacts([
		{ label: '永久编号', value: view.id },
		{ label: '收藏品编码', value: view.collectionCode },
		{ label: '对象类型', value: view.typeLabel, code: record.core.object_type },
		{ label: '获得方式', value: pvDisplayCode(record.core.acquisition_method) },
		{ label: '来源地点', value: record.core.source_place ?? '' },
		{ label: '研究状态', value: pvDisplayCode(record.core.research_status) },
		{ label: '证据等级', value: pvDisplayCode(record.core.evidence_level) },
		{ label: '数字化状态', value: pvDisplayCode(record.core.digitization_status) },
		{ label: '转录状态', value: pvDisplayCode(record.core.transcription_status) },
		{ label: '备份状态', value: pvDisplayCode(record.core.backup_status) },
		{ label: '保存等级', value: pvDisplayCode(record.core.condition_grade) },
		{ label: '隐私等级', value: pvDisplayCode(record.core.privacy_level) },
		{ label: '权利状态', value: pvDisplayCode(record.core.rights_status) },
		{ label: '利用状态', value: pvDisplayCode(record.core.use_status) },
		{ label: '档案状态', value: pvDisplayCode(record.core.record_status) },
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
	const usagePolicy = pvPublicUsagePolicy(record.core.rights_status);
	const downloadableImages = usagePolicy.canDownloadPublicationCopy
		? view.images.map((source, index) => ({
			source,
			description: view.imageDescriptions[index],
			filename: `${view.id || 'draft'}-${String(index + 1).padStart(2, '0')}.jpg`,
		}))
		: [];
	// 对应正式页面“沿着线索继续看”：共同标签 4 分、共同地点 3 分、同年代 2 分、同分类 2 分、跨类型 0.25 分，取前 3 条。
	const relatedRecords = state.records
		.filter(pvIsPublished)
		.filter((candidate) => candidate.core.item_id !== view.id)
		.map((candidate) => {
			const candidateView = pvCreateRecordView(candidate);
			const sharedTags = candidateView.tags.filter((tag) => view.tags.includes(tag));
			const sharedPlaces = candidateView.placeFilters.filter((place) => view.placeFilters.includes(place));
			const sameDecade = Boolean(view.decade && candidateView.decade === view.decade);
			const sameCategory = Boolean(currentCategorySlug && pvCategorySlug(candidateView.objectType) === currentCategorySlug);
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
				${record.core.transcription_status && record.core.transcription_status !== 'TX0' ? `<span>${escapeHtml(pvCodeLabel(record.core.transcription_status))}</span>` : ''}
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
		${renderPublicationChangeReview()}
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
const previewGallerySelect = (gallery, index) => {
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

const startAlbumPhoto = (sourceRecord, albumId) => {
	if (!sourceRecord || !albumId || recordIsWithdrawn(sourceRecord) || state.isNew || hasUnsavedChanges()) return;
	const source = deepClone(sourceRecord);
	// 只沿用本册关联与入藏来源；不把相册整体年代、画面地点和隐私确认套给新照片。
	for (const key of ['country', 'province', 'city', 'district']) delete source.core[key];
	source.core.object_type = 'PHO';
	startNewRecord(source);
	state.current.core.album_id = albumId;
	state.current.core.accession_date = source.core.accession_date || today();
	state.dirty = true;
	noteRecordEdit();
	renderEditor(); updateHeader();
	showToast('已新建同册照片。请分别填写题名、年代、位置和图片，再保存草稿。');
};

const handleAlbumAction = (action) => {
		const albumId = String(state.current?.core.album_id ?? '').trim();
		if (isWithdrawn() && action !== 'show-members') return;
		if (action === 'use-record-id' && !albumId && state.current?.core.item_id) {
			setFieldValue('core','','album_id',state.current.core.item_id);
			renderEditorPreservingViewport(() => elements.editorSurface.querySelector('[data-field="album_id"]'));
		} else if (action === 'show-members' && albumId) {
			openRecordAlbum(albumId, { clearFilters: true, status: isWithdrawn() ? 'withdrawn' : 'normal' });
		} else if (action === 'new-photo' && albumId && !state.isNew && !hasUnsavedChanges()) {
			startAlbumPhoto(state.current, albumId);
		}
};

// 预览区域的事件：设备切换、信件阅读方式、画廊灯箱和引用复制，不影响编辑器其他功能。
elements.editorSurface.addEventListener('click', async (event) => {
	const albumAction = event.target.closest('[data-album-action]');
	if (albumAction) { handleAlbumAction(albumAction.dataset.albumAction); return; }
	const viewportButton = event.target.closest('[data-preview-viewport]');
	if (viewportButton) {
		const shell = viewportButton.closest('.preview-main')?.querySelector('[data-preview-viewport-shell]');
		const isMobile = viewportButton.dataset.previewViewport === 'mobile';
		shell?.classList.toggle('is-mobile', isMobile);
		shell?.classList.toggle('is-desktop', !isMobile);
		viewportButton.parentElement?.querySelectorAll('[data-preview-viewport]').forEach((button) =>
			button.setAttribute('aria-pressed', String(button === viewportButton)));
		return;
	}
	const letterButton = event.target.closest('[data-letter-mode-select]');
	if (letterButton) {
		const reader = letterButton.closest('[data-letter-reader]');
		if (!reader) return;
		reader.dataset.letterMode = letterButton.dataset.letterModeSelect ?? 'text';
		reader.querySelectorAll('[data-letter-mode-select]').forEach((button) =>
			button.setAttribute('aria-pressed', String(button === letterButton)));
		return;
	}
	const galleryAction = event.target.closest('[data-gallery-thumbnail], [data-gallery-open], [data-gallery-close], [data-gallery-previous-inline], [data-gallery-next-inline], [data-gallery-previous], [data-gallery-next]');
	if (galleryAction) {
		const gallery = galleryAction.closest('[data-record-gallery]');
		if (!gallery) return;
		const current = Number(gallery.dataset.galleryIndex ?? '0');
		if (galleryAction.hasAttribute('data-gallery-thumbnail')) {
			previewGallerySelect(gallery, (Number(galleryAction.dataset.galleryIndex) || 1) - 1);
		} else if (galleryAction.hasAttribute('data-gallery-previous-inline') || galleryAction.hasAttribute('data-gallery-previous')) {
			previewGallerySelect(gallery, current - 1);
		} else if (galleryAction.hasAttribute('data-gallery-next-inline') || galleryAction.hasAttribute('data-gallery-next')) {
			previewGallerySelect(gallery, current + 1);
		} else if (galleryAction.hasAttribute('data-gallery-open')) {
			gallery.querySelector('[data-gallery-lightbox]')?.showModal();
		} else if (galleryAction.hasAttribute('data-gallery-close')) {
			gallery.querySelector('[data-gallery-lightbox]')?.close();
		}
		return;
	}
	const copyButton = event.target.closest('[data-copy-record-link], [data-copy-record-citation]');
	if (copyButton) {
		const citation = copyButton.closest('[data-record-citation]');
		const feedback = citation?.querySelector('[data-citation-feedback]');
		const link = citation?.dataset.recordUrl ?? '';
		const isLinkCopy = copyButton.hasAttribute('data-copy-record-link');
		const accessDate = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date());
		const text = isLinkCopy ? link
			: `《${citation?.dataset.recordTitle ?? ''}》（${citation?.dataset.recordIdentifier ?? ''}），老旧默片，${link}，访问日期：${accessDate}。`;
		try {
			await navigator.clipboard.writeText(text);
			if (feedback) feedback.textContent = isLinkCopy ? '页面链接已复制（预览地址，正式发布后生效）。' : '规范引用已复制。';
		} catch {
			if (feedback) feedback.textContent = '复制失败，请手工选择上方引用信息。';
		}
	}
});

// 记录编辑器内所有折叠区（<details>）当前的展开状态。
// 仅在同标签页内重新渲染时使用，避免切到其他标签页后把旧展开状态误恢复。
const captureEditorDetailsOpenState = () => new Map([...elements.editorSurface.querySelectorAll('details')]
	.map((details, index) => [details.dataset.detailsKey ?? `position-${index}`, details.open]));
// 图片排序、移除等只影响局部内容的操作：重画编辑区后恢复页面滚动位置，
// 并可通过 focusTarget 取回新的焦点元素，避免长列表里每次操作都要重新找回位置。
const renderEditorPreservingViewport = (focusTarget) => {
	const scrollY = window.scrollY;
	renderEditor();
	window.scrollTo({ top: scrollY });
	const target = typeof focusTarget === 'function' ? focusTarget() : focusTarget;
	target?.focus();
};
const restoreEditorDetailsOpenState = (previousOpen) => {
	elements.editorSurface.querySelectorAll('details').forEach((details, index) => {
		if (previousOpen.get(details.dataset.detailsKey ?? `position-${index}`)) details.setAttribute('open', '');
	});
};

function renderEditor() {
	if (state.workspaceMode !== 'records') {
		renderWorkspaceCenter();
		return;
	}
	if (state.recordViewMode === 'overview') {
		elements.editorSurface.innerHTML = renderRecordOverview(state.current);
		elements.editorSurface.dataset.renderedTab = 'overview';
		return;
	}
	if (!state.current) {
		elements.editorSurface.innerHTML = '<div class="empty-state">点击“新建藏品”开始建立草稿。</div>';
		refreshAdministrativeRegionOptions();
		return;
	}
	updateTabCompletionBadges();
	const previousTab = elements.editorSurface.dataset.renderedTab ?? '';
	const recordKey = `${state.current.core.item_id ?? ''}:${state.current.core.object_type}`;
	const preserveDetailsOpen = previousTab === state.activeTab && elements.editorSurface.dataset.recordKey === recordKey;
	elements.editorSurface.dataset.recordKey = recordKey;
	const previousDetailsOpen = preserveDetailsOpen ? captureEditorDetailsOpenState() : new Map();
	if (isWithdrawn()) {
		const reason = state.current._admin?.withdrawalReason;
		const restoreMessage = state.current._admin?.canRestoreWithdrawn
			? '如需重新维护，请使用右上角“恢复为草稿”，重新完成检查后才能发布。'
			: state.current._admin?.restoreWithdrawnReason || '这条记录继续作为只读追溯记录保留。';
		elements.editorSurface.innerHTML = `<div class="withdrawn-record-notice"><strong>这是一条已撤销的只读档案</strong>
			<span>${reason ? `撤销原因：${escapeHtml(reason)}。` : ''}${escapeHtml(restoreMessage)}</span></div>${state.activeTab === 'images' ? renderWithdrawnImages() : renderBasic()}`;
		elements.editorSurface.querySelectorAll('input, textarea, select').forEach((control) => { control.disabled = true; });
		elements.editorSurface.dataset.renderedTab = state.activeTab;
		restoreEditorDetailsOpenState(previousDetailsOpen);
		refreshAdministrativeRegionOptions();
		return;
	}
	if (state.activeTab === 'quick') elements.editorSurface.innerHTML = renderQuick();
	else if (state.activeTab === 'images') elements.editorSurface.innerHTML = renderImages();
	else if (state.activeTab === 'specific') elements.editorSurface.innerHTML = renderSpecific();
	else if (state.activeTab === 'translation') elements.editorSurface.innerHTML = renderTranslation();
	else if (state.activeTab === 'preview') elements.editorSurface.innerHTML = renderPreview();
	else if (state.activeTab === 'privacy') {
		elements.editorSurface.innerHTML = renderPrivacy();
		updatePrivacyControls();
	}
	else elements.editorSurface.innerHTML = renderBasic();
	elements.editorSurface.dataset.renderedTab = state.activeTab;
	restoreEditorDetailsOpenState(previousDetailsOpen);
	refreshAdministrativeRegionOptions();
}

const updateTabCompletionBadges = (refreshFields = false) => {
	const tabs = [...document.querySelectorAll('.tab')];
	if (!state.current) {
		tabs.forEach((tab) => { tab.querySelector('[data-tab-status]').textContent = ''; });
		return;
	}
	if (isWithdrawn()) {
		tabs.forEach((tab) => {
			const badge = tab.querySelector('[data-tab-status]');
			badge.textContent = ['basic', 'images'].includes(tab.dataset.tab) ? '只读' : '';
			badge.className = badge.textContent ? 'is-muted' : '';
		});
		return;
	}

	const issues = currentPreviewIssues();
	if (refreshFields) refreshFieldErrors(issues);
	const actionableIssues = issues.filter((issue) => issue.code !== 'privacy_confirmation');
	const counts = new Map(['basic', 'images', 'specific', 'privacy'].map((tab) => [
		tab,
		actionableIssues.filter((issue) => issue.tab === tab).length,
	]));

	tabs.forEach((tab) => {
		const badge = tab.querySelector('[data-tab-status]');
		const tabName = tab.dataset.tab;
		if (tabName === 'translation') {
			badge.textContent = state.translation.dirty ? '未保存' : translationStateLabel(state.translation.data?.state ?? 'missing');
			badge.className = ['stale', 'partial'].includes(state.translation.data?.state) ? 'is-warning' : 'is-pending';
			return;
		}
		const missingCount = tabName === 'preview'
			? actionableIssues.length
			: counts.get(tabName) ?? 0;
		if (missingCount > 0) {
			badge.textContent = `${missingCount} 项`;
			badge.className = 'is-warning';
		} else if (tabName === 'privacy') {
			const privacy = privacyProgress();
			badge.textContent = currentVersionPublished() ? '已发布' : privacy.label;
			badge.className = currentVersionPublished() || privacy.complete ? 'is-complete' : 'is-pending';
		} else if (tabName === 'preview') {
			badge.textContent = '可预览';
			badge.className = 'is-complete';
		} else {
			badge.textContent = '完成';
			badge.className = 'is-complete';
		}
	});
};

const renderTabs = () => {
	document.querySelectorAll('.tab').forEach((tab) => {
		const unavailableForWithdrawn = isWithdrawn() && !['basic', 'images'].includes(tab.dataset.tab);
		const isActive = tab.dataset.tab === state.activeTab;
		tab.classList.toggle('is-active', isActive);
		tab.disabled = unavailableForWithdrawn;
		tab.setAttribute('aria-selected', String(isActive));
		tab.tabIndex = isActive ? 0 : -1;
		tab.title = unavailableForWithdrawn ? '撤销追溯记录只提供基本信息和原发布图片查看' : '';
	});
	elements.editorSurface.setAttribute('aria-labelledby', state.activeTab === 'quick' ? 'mobile-tab-quick' : `tab-${state.activeTab}`);
	updateTabCompletionBadges();
};

const cleanValue = (control) => {
	if (control.type === 'number') return control.value === '' ? undefined : Number(control.value);
	if (control.dataset.array === 'true') {
		const values = control.value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
		return values.length ? values : undefined;
	}
	return control.value.trim() || undefined;
};

// 日期字段（data-mask="date"）的实时格式化：把任何非数字字符过滤掉，
// 按 4/2/2 自动加 -，让用户输完 4 位年份自动跳到月份、输满月份 2 位自动跳到日。
// 不依赖浏览器原生 <input type="date"> 的自动跳段行为（部分浏览器不支持）。
const formatDateMaskInput = (input) => {
	if (input?.dataset?.mask !== 'date') return;
	const oldValue = input.value;
	const oldCursorStart = input.selectionStart ?? oldValue.length;
	const digits = oldValue.replace(/\D/g, '').slice(0, 8);
	let formatted;
	if (digits.length <= 4) formatted = digits;
	else if (digits.length <= 6) formatted = `${digits.slice(0, 4)}-${digits.slice(4)}`;
	else formatted = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
	if (oldValue === formatted) return;
	const digitsBeforeCursor = oldValue.slice(0, oldCursorStart).replace(/\D/g, '').length;
	let newCursor = digitsBeforeCursor;
	if (digitsBeforeCursor > 4) newCursor += 1;
	if (digitsBeforeCursor > 6) newCursor += 1;
	input.value = formatted;
	try {
		input.setSelectionRange(newCursor, newCursor);
	} catch (_error) {
		// 某些浏览器/场景下 setSelectionRange 不可用，忽略即可
	}
};

const setFieldValue = (scope, dimension, fieldCode, value) => {
	let target;
	if (scope === 'public') target = state.current.public_view;
	else if (scope === 'metadata') {
		state.current.metadata.dimensions[dimension] ??= {};
		target = state.current.metadata.dimensions[dimension];
	} else target = state.current.core;
	if (value === undefined || (Array.isArray(value) && value.length === 0)) delete target[fieldCode];
	else target[fieldCode] = value;
	if (scope === 'metadata' && Object.keys(target).length === 0) delete state.current.metadata.dimensions[dimension];
	updateDerivedCollectionCode();
	updateCollectionCodeDisplays();
	state.dirty = true;
	noteRecordEdit();
	state.validationIssues = [];
	updateTabCompletionBadges(true);
	updateHeader();
	scheduleAutoSaveDraft();
};

const handleAdministrativeRegionCommit = (control) => {
	const fieldCode = control.dataset.field;
	if (!administrativeRegionListIds[fieldCode]) return false;
	const previousValue = control.dataset.initialValue ?? '';
	handleFieldChange(control);
	const value = state.current.core[fieldCode] ?? '';
	if (value === previousValue) {
		refreshAdministrativeRegionOptions();
		return true;
	}

	let changedChildren = false;
	let nextField = fieldCode === 'province' ? 'city' : 'district';
	if (fieldCode === 'province') {
		const provinceEntry = currentAdministrativeProvince();
		if (provinceEntry) {
			const allowedCities = administrativeCitiesForProvince(provinceEntry);
			if (municipalityNames.has(provinceEntry.province)) {
				if (state.current.core.city !== provinceEntry.province) {
					state.current.core.city = provinceEntry.province;
					changedChildren = true;
				}
				nextField = 'district';
			} else if (state.current.core.city && !allowedCities.includes(state.current.core.city)) {
				delete state.current.core.city;
				delete state.current.core.district;
				changedChildren = true;
			}
			const allowedDistricts = administrativeDistrictsForSelection(provinceEntry, state.current.core.city ?? '');
			if (state.current.core.district && allowedDistricts.length && !allowedDistricts.includes(state.current.core.district)) {
				delete state.current.core.district;
				changedChildren = true;
			}
		}
	} else if (fieldCode === 'city') {
		const provinceEntry = currentAdministrativeProvince();
		const allowedDistricts = administrativeDistrictsForSelection(provinceEntry, value);
		if (state.current.core.district && allowedDistricts.length && !allowedDistricts.includes(state.current.core.district)) {
			delete state.current.core.district;
			changedChildren = true;
		}
	}

	if (changedChildren) {
		updateDerivedCollectionCode();
		updateCollectionCodeDisplays();
		state.validationIssues = [];
	}
	renderEditor();
	requestAnimationFrame(() => elements.editorSurface
		.querySelector(`.administrative-region-control[data-field="${nextField}"]`)?.focus());
	if (changedChildren) showToast('已根据上级行政区更新后续选项，原有的不匹配值已清空。');
	return true;
};

const applyObjectTypeChange = async (value) => {
	const previousObjectType = state.current.core.object_type;
	if (value === previousObjectType) return true;
	if (Object.keys(state.current.metadata.dimensions).length &&
		!await confirmAction({
			title: '更换藏品类型',
			message: '更换藏品类型后，原来的对象专属字段会从这份草稿中清空。',
			notice: '通用字段和图片不会受影响；如需保留专属信息，请先保存草稿再从历史版本恢复。',
			acceptLabel: '确定继续',
			danger: true,
		})) {
		return false;
	}
	state.current.metadata = { schema: schemaForType(value), dimensions: {} };
	setFieldValue('core', '', 'object_type', value);
	return true;
};

const finishObjectTypeSelection = () => {
	const wasPending = Boolean(state.pendingObjectCategory);
	state.pendingObjectCategory = '';
	state.validationIssues = state.validationIssues.filter((issue) => issue.code !== 'draft_object_type');
	renderEditor();
	updateHeader();
	// 等待精确类型时暂停了自动保存，完成选择或退回原分类后接着保存已有修改。
	if (wasPending) scheduleAutoSaveDraft();
};

const handleObjectCategoryChange = async (control) => {
	const category = objectTypeCategories().find((candidate) => candidate.slug === control.value);
	const dictionaryOptions = state.dictionary.get('object_type') ?? [];
	const exactOptions = objectTypeOptionsForCategory(category, dictionaryOptions);
	const currentCategory = categoryForObjectType(state.current.core.object_type);
	if (!category || category.slug === currentCategory?.slug) {
		finishObjectTypeSelection();
		return;
	}
	if (exactOptions.length === 1) {
		await applyObjectTypeChange(exactOptions[0].code);
		finishObjectTypeSelection();
		return;
	}
	state.pendingObjectCategory = category.slug;
	renderEditor();
	updateHeader();
	requestAnimationFrame(() => elements.editorSurface.querySelector('.object-type-control')?.focus());
};

const handleFieldChange = async (control) => {
	const { scope, dimension, field: fieldCode } = control.dataset;
	if (!fieldCode) return;
	if (control.type === 'checkbox') {
		const selector = `.field-control[type="checkbox"][data-scope="${scope}"][data-dimension="${dimension}"][data-field="${fieldCode}"]`;
		const values = [...elements.editorSurface.querySelectorAll(selector)].filter((input) => input.checked).map((input) => input.value);
		setFieldValue(scope, dimension, fieldCode, values.length ? values : undefined);
		return;
	}
	const value = cleanValue(control);
	if (scope === 'core' && fieldCode === 'object_type') {
		if (value) await applyObjectTypeChange(value);
		finishObjectTypeSelection();
		return;
	}
	setFieldValue(scope, dimension, fieldCode, value);
	if (scope === 'core' && ['album_id','original_position'].includes(fieldCode)) refreshAlbumRelationState();
};

const stageImageUpload = async (image, operation, position, total) => {
	throwIfOperationCancelled(operation);
	if (state.writeProtocol !== 2 || pendingWriteReview) throw new Error('请先刷新并核对管理服务与上次操作结果；当前图片和输入已保留。');
	const imageStepCandidate = String(image.id ?? '').replace(/^new-/, '');
	if (image.uploadStepId) {
		const checkResponse = await fetch(`/api/operations/${operation.id}`, { cache: 'no-store' });
		const checked = await readApiJson(checkResponse);
		if (!checkResponse.ok) throw Object.assign(new Error(checked.error ?? '尚不能核对图片上传结果，请保留页面。'), { code: [401, 403].includes(checkResponse.status) ? 'AUTH_EXPIRED' : checked.code });
		const previous = checked.operations?.find(entry => entry.stepId === image.uploadStepId);
		if (previous?.status === 'succeeded') {
			const token = previous.result?.upload?.token;
			const status = await apiPost('/api/staged-uploads/status', { tokens: [token] });
			if (status.statuses?.[token] === 'available') return { kind: 'staged', uploadToken: token, originalName: image.file.name };
			if (status.statuses?.[token] === 'consumed') throw new Error('这张图片已随草稿保存，请先核对保存结果。');
			image.uploadStepId = crypto.randomUUID();
		} else if (previous && ['failed', 'cancelled'].includes(previous.status)) image.uploadStepId = crypto.randomUUID();
		else if (previous) throw new Error('这张图片仍在处理或待核对，请稍后核对后再试。');
	}
	image.uploadStepId ??= /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(imageStepCandidate)
		? imageStepCandidate : crypto.randomUUID();
	updateCancellableOperation(
		operation,
		`正在上传图片 ${position} / ${total}…`,
		`${image.file.name} · 图片按原始二进制传输，不再转成超大文本`,
	);
	const response = await fetch('/api/stage-image', {
		method: 'POST',
		headers: {
			'Content-Type': image.file.type,
			'X-LJM-Admin-Request': '1',
			'X-LJM-Operation-Id': operation.id,
			'X-LJM-Step-Id': image.uploadStepId,
			'X-LJM-File-Name': encodeURIComponent(image.file.name),
			'X-LJM-File-Sha256': image.sha256,
		},
		body: image.file,
		signal: operation.controller.signal,
	});
	const data = await readApiJson(response);
	if (!response.ok) {
		const error = new Error(data.error ?? `图片上传失败：${image.file.name}`);
		error.cancelled = Boolean(data.cancelled);
		error.code = [401, 403].includes(response.status) ? 'AUTH_EXPIRED' : data.code;
		error.operation = data.operation;
		throw error;
	}
	// 服务端已核对同一步骤的实际字节，重放可继续使用其仍有效的原暂存令牌。
	return {
		kind: 'staged', uploadToken: data.upload.token, originalName: image.file.name,
	};
};

const validateSelectedImage = (file) => {
	if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return `不支持图片格式：${file.name}`;
	if (file.size > 30 * 1024 * 1024) return `图片超过 30 MB：${file.name}`;
	if (/(master|original|raw|主档|原始)/i.test(file.name)) return `文件名疑似主档或原始文件，已停止接收：${file.name}`;
	return '';
};

const fileSha256 = async (file) => {
	const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
	return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
};

const createNewImage = (file, description = '', sha256 = '') => ({
	id: `new-${crypto.randomUUID()}`, kind: 'new', file, previewUrl: URL.createObjectURL(file), description, sha256,
});

// 位置与封面只存于当前编辑会话。按包含已移除图片的顺序记录，同批多张可任意顺序撤销。
const rememberRemovedImage = (image, index) => {
	if (state.pendingRemovedImages.some((candidate) => candidate.filename === image.filename)) return;
	const restoreIndex = state.pendingRemovedImages.map((entry) => entry.restoreIndex)
		.filter(Number.isInteger).sort((a, b) => a - b)
		.reduce((position, removed) => removed <= position ? position + 1 : position, index);
	state.pendingRemovedImages.push({
		filename: image.filename, previewUrl: image.previewUrl, description: image.description ?? '',
		restoreIndex, homepageCover: image.homepageCover, homepageCoverToken: image.homepageCoverToken,
	});
};

const preflightSelectedImages = async (files) => {
	const results = [];
	const candidates = [];
	const pendingHashes = new Set(state.images.filter((image) => image.kind === 'new' && image.sha256).map((image) => image.sha256));
	let pendingUploadBytes = state.images
		.filter((image) => image.kind === 'new')
		.reduce((total, image) => total + (image.file?.size ?? 0), 0);
	const selectedHashes = new Set();
	for (const file of files) {
		const validationMessage = validateSelectedImage(file);
		if (validationMessage) {
			results.push({ name: file.name, accepted: false, messages: [validationMessage] });
			continue;
		}
		const sha256 = await fileSha256(file);
		if (pendingHashes.has(sha256) || selectedHashes.has(sha256)) {
			results.push({ name: file.name, accepted: false, messages: ['内容与当前尚未保存的图片相同。'] });
			continue;
		}
		if (state.adminMode === 'online' && pendingUploadBytes + file.size > 60 * 1024 * 1024) {
			results.push({
				name: file.name,
				accepted: false,
				messages: ['线上模式每次保存最多包含约 60 MB 新图片；请先保存已经选择的图片，再继续添加。'],
			});
			continue;
		}
		selectedHashes.add(sha256);
		pendingUploadBytes += file.size;
		candidates.push({ client_id: crypto.randomUUID(), file, name: file.name, type: file.type, size: file.size, sha256 });
	}
	if (!candidates.length) return { results, accepted: [] };
	const response = await apiPost('/api/preflight-images', {
		files: candidates.map(({ client_id, name, type, size, sha256 }) => ({ client_id, name, type, size, sha256 })),
	});
	const serverResults = new Map(response.files.map((entry) => [entry.client_id, entry]));
	const accepted = [];
	for (const candidate of candidates) {
		const serverResult = serverResults.get(candidate.client_id) ?? {
			name: candidate.name, accepted: false, messages: ['未取得上传前检查结果。'],
		};
		results.push(serverResult);
		if (serverResult.accepted) accepted.push(candidate);
	}
	return { results, accepted };
};

// —— 自动保存草稿（第三阶段调整）——
// 纯文字修改：停止输入约 5 秒保存一次；连续输入时约每 30 秒保存一次完整快照。
// 中文输入法组词期间不打断；有待上传的新图片时暂停自动保存，由用户点“保存草稿”统一提交。
// 自动保存不遮挡页面；成功不打断输入，失败保留持续状态和重试入口。
const AUTO_SAVE_IDLE_MS = 5000;
const AUTO_SAVE_INTERVAL_MS = 30000;
let autoSaveTimer = null;
const autoSaveTimeLabel = () => new Intl.DateTimeFormat('zh-CN', {
	timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit',
}).format(new Date());
const hasPendingImageUploads = () =>
	state.images.some((image) => image.kind !== 'existing');
const scheduleAutoSaveDraft = () => {
	clearTimeout(autoSaveTimer);
	autoSaveTimer = null;
	if (!state.dirty || !state.current || isWithdrawn() || state.pendingObjectCategory) return;
	if (pendingWriteReview || ['conflict', 'auth', 'unknown'].includes(state.savePhase)) return;
	if (hasPendingImageUploads()) {
		// 新增／替换图片不随自动保存发出，避免移动网络下意外开始大批传输或只保存一半图文状态。
		setSavePhase('pending-images');
		return;
	}
	const sinceInput = Date.now() - state.lastInputAt;
	if (!state.lastAutoSaveAt) state.lastAutoSaveAt = state.lastInputAt || Date.now();
	const sinceSave = Date.now() - state.lastAutoSaveAt;
	const delay = sinceSave >= AUTO_SAVE_INTERVAL_MS ? 250 : Math.max(AUTO_SAVE_IDLE_MS - sinceInput, 250);
	autoSaveTimer = setTimeout(() => {
		autoSaveTimer = null;
		void autoSaveDraft();
	}, delay);
};
const classifySaveError = (error) => {
	if (!error) return ['failed', ''];
	if (error.code === 'AUTH_EXPIRED') return ['auth', ''];
	if (error.code === 'REVISION_CONFLICT') return ['conflict', ''];
	if (error.code === 'SAVE_BUSY') return ['busy', ''];
	if (pendingWriteReview || error.code === 'OPERATION_NEEDS_REVIEW') return ['unknown', ''];
	// 浏览器网络失败是 TypeError；跨上下文时 instanceof 不可靠，同时按名称判断。
	if (error.name === 'TypeError' || error instanceof TypeError || error.code === 'OFFLINE') return ['offline', ''];
	return ['failed', error.message ?? ''];
};
const autoSaveDraft = async () => {
	if (!state.dirty || !state.current || isWithdrawn() || state.pendingObjectCategory) return;
	// 中文输入法组词期间不保存，等组词结束后的修改事件重新安排。
	if (state.composing) { scheduleAutoSaveDraft(); return; }
	if (hasPendingImageUploads()) { setSavePhase('pending-images'); return; }
	if (typeof navigator !== 'undefined' && navigator.onLine === false) { setSavePhase('offline'); return; }
	// 正在执行其他操作或确认弹窗打开时先等一等，避免与“放弃修改”确认、撤销等流程相互穿插。
	if (activeOperation || elements.confirmDialog.open || elements.withdrawDialog.open) {
		state.lastAutoSaveAt = 0;
		scheduleAutoSaveDraft();
		return;
	}
	state.lastAutoSaveAt = Date.now();
	try {
		await saveDraft({ reload: false, silent: true, autoSave: true });
	} catch (error) {
		const [phase, detail] = classifySaveError(error);
		if (phase === 'busy') {
			state.lastAutoSaveAt = 0;
			scheduleAutoSaveDraft();
			return;
		}
		// 已有更具体的登录失效或版本冲突提示时，不被自动保存的通用待核对覆盖。
		if (['auth', 'conflict'].includes(state.savePhase) && phase === 'unknown') return;
		setSavePhase(phase, detail);
		console.error('[auto-save] 草稿自动保存失败', error);
	}
};

const saveDraft = async ({ reload = true, silent = false, operation = null, autoSave = false } = {}) => {
	if (!state.current) throw new Error('请先选择或新建一条记录。');
	if (state.writeProtocol !== 2 || pendingWriteReview) throw new Error('请先刷新并核对管理服务与上次操作结果；当前输入已保留。');
	const prerequisiteIssues = draftSavePrerequisiteIssues();
	if (prerequisiteIssues.length) {
		const first = prerequisiteIssues[0];
		// 暂停输入或切到后台时只提示缺项，保留当前分区、光标和未完成的输入。
		if (autoSave) {
			setSavePhase('incomplete', first.message);
			return;
		}
		state.validationIssues = [
			...prerequisiteIssues,
			...state.validationIssues.filter((issue) =>
				!prerequisiteIssues.some((candidate) => candidate.code === issue.code)),
		];
		const inQuick = state.activeTab === 'quick' && first.tab === 'basic';
		enterRecordEditor(inQuick ? 'quick' : first.tab, first.field);
		const error = new Error(first.message);
		error.code = 'DRAFT_PREREQUISITE';
		throw error;
	}
	const wasNewRecord = state.isNew;
	const ownsOperation = !operation;
	let currentOperation = operation;
	if (!currentOperation) {
		if (autoSave) {
			currentOperation = beginQuietOperation('save-draft');
			if (!currentOperation) {
				const error = new Error('已有操作进行中');
				error.code = 'SAVE_BUSY';
				throw error;
			}
		} else {
			currentOperation = beginCancellableOperation(
				'save-draft', '正在保存草稿…', '图片只会进入私有待入站区；可以随时取消',
			);
		}
	}
	// 固定本次保存的内容快照与编辑序号：保存期间的继续输入只能由下一次保存确认。
	const snapshotSequence = state.editSequence;
	const recordAtStart = state.current;
	const snapshotRecord = deepClone(state.current);
	const snapshotImages = state.images.map(image => ({ ...image, upload: image.upload ? { ...image.upload } : undefined }));
	const snapshotRemoved = deepClone(state.pendingRemovedImages);
	const snapshotRevision = state.isNew ? 'new' : expectedRecordRevision();
	const snapshotCopiesConfirmed = state.confirmedPublicationCopies;
	setSavePhase(autoSave ? 'saving-auto' : 'saving');
	try {
		throwIfOperationCancelled(currentOperation);
		const imageDescriptions = snapshotImages.map((image) => image.description?.trim() ?? '');
		if (imageDescriptions.some(Boolean)) snapshotRecord.public_view.image_descriptions = imageDescriptions;
		else delete snapshotRecord.public_view.image_descriptions;
		const newImages = snapshotImages.filter((image) => image.kind !== 'existing');
		// 重试前先核对已暂存令牌：仍有效的直接沿用，已失效的回到待上传并重新上传。
		const stagedImages = newImages.filter((image) => image.upload?.state === 'staged' && image.upload.token);
		if (stagedImages.length) {
			const status = await apiPost('/api/staged-uploads/status', {
				tokens: stagedImages.map((image) => image.upload.token),
			});
			for (const image of stagedImages) {
				const tokenState = status.statuses?.[image.upload.token];
				if (tokenState === 'available') continue;
				if (tokenState === 'consumed') {
					const info = status.uploads?.[image.upload.token];
					if (info?.itemId !== snapshotRecord.core.item_id || !info.filename) throw new Error('图片已被保存，请先核对所属草稿。');
					image.kind = 'existing'; image.filename = info.filename;
					image.upload = { state: 'saved' };
					continue;
				}
				image.upload = { state: 'selected' };
			}
		}
		const images = [];
		const sentImages = [];
		const failures = [];
		let uploadIndex = 0;
		for (const image of snapshotImages) {
			if (image.kind === 'existing') images.push({ kind: 'existing', filename: image.filename });
			else if (image.upload?.state === 'staged' && image.upload.token) {
				uploadIndex += 1;
				images.push({ kind: 'staged', uploadToken: image.upload.token, originalName: image.upload.originalName ?? image.file?.name });
				sentImages.push(image);
			} else if (image.upload?.state === 'saved' && image.filename) {
				images.push({ kind: 'existing', filename: image.filename });
			} else if (image.upload?.state === 'saved') {
				failures.push(image);
			} else {
				uploadIndex += 1;
				image.upload = { state: 'staging' };
				try {
					if (!image.sha256) image.sha256 = await fileSha256(image.file);
					const staged = await stageImageUpload(image, currentOperation, uploadIndex, newImages.length);
					image.upload = { state: 'staged', token: staged.uploadToken, originalName: staged.originalName };
					images.push({ kind: 'staged', uploadToken: staged.uploadToken, originalName: staged.originalName });
					sentImages.push(image);
				} catch (error) {
					if (isOperationCancellation(error, currentOperation)) throw error;
					image.upload = { state: 'failed', error: error.message };
					failures.push(image);
				}
			}
		}
		for (const image of snapshotImages) {
			const live = state.images.find(candidate => candidate.id === image.id);
			if (live && live.file === image.file) { live.upload = image.upload; live.uploadStepId = image.uploadStepId; }
		}
		// 某张失败时保留页面和每张处理结果：不提交半成品草稿，重试只传失败的图片。
		if (failures.length) {
			setSavePhase('failed', `${failures.length} 张图片上传失败`);
			if (state.activeTab === 'images' && !autoSave) renderEditorPreservingViewport(null);
			const error = new Error(`${failures.length} 张图片上传失败，其余已暂存的内容保留；点“保存草稿”只重试失败的图片。`);
			error.code = 'IMAGE_UPLOAD_FAILED';
			throw error;
		}
		throwIfOperationCancelled(currentOperation);
		if (!currentOperation.quiet) {
			updateCancellableOperation(currentOperation, '正在写入草稿…', '正在核对编号和隐私规则，原表单内容会一直保留');
		}
		const data = await apiPost('/api/save-draft', {
			record: snapshotRecord, images, isNew: wasNewRecord,
			homepageCover: homepageCoverRequest(snapshotImages),
			expectedRevision: snapshotRevision,
			confirmedPublicationCopies: snapshotCopiesConfirmed,
			removedImages: snapshotRemoved.map((image) => image.filename),
			removedImageDescriptions: Object.fromEntries(snapshotRemoved
				.filter((image) => image.description?.trim())
				.map((image) => [image.filename, image.description.trim()])),
		}, { operation: currentOperation, recovery: { recordAtStart, snapshotSequence, snapshotRecord, snapshotImages } });
		const assignedItemId = data.draft?.record?.core?.item_id ?? '';
		if (!itemIdPattern.test(assignedItemId)) {
			throw new Error('草稿没有返回有效的永久编号，已停止继续处理。');
		}
		const returnedPaths = data.draft.record.core.publication_file_path ?? [];
		if (recordAtStart !== state.current) return data.draft;
		const concurrentEdits = state.editSequence !== snapshotSequence;
		if (!concurrentEdits) {
			// 保存期间没有新输入：以服务器确认的草稿为准更新页面。
			const previousAdmin = state.current._admin ?? {};
			state.current = data.draft.record;
			state.current._admin = { ...previousAdmin, ...(state.current._admin ?? {}), revision: data.revision,
				hasDraft: true, savedAt: data.draft.saved_at,
				pendingRemovedImages: data.draft.removed_images ?? [],
				pendingRemovedImageDescriptions: data.draft.removed_image_descriptions ?? {} };
			state.activeId = assignedItemId;
			state.isNew = false;
			state.dirty = false;
			state.autoSaveNotice = '';
			// 自动保存不重画编辑区。按文件名保留当前按钮和图注引用的 id，尤其是重排后。
			const savedIds = new Map(snapshotImages.filter((image) => image.kind === 'existing').map((image) => [image.filename, image.id]));
			state.images = recordImages(data.draft.record).map((image) => ({
				...image, id: savedIds.get(image.filename) ?? image.id,
			}));
			for (const image of newImages) {
				if (image.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(image.previewUrl);
			}
			const removedByName = new Map(snapshotRemoved.map((image) => [image.filename, image]));
			state.pendingRemovedImages = (data.draft.removed_images ?? []).map((filename) => ({
				...removedByName.get(filename),
				filename,
				previewUrl: `/api/image/${encodeURIComponent(data.draft.record.core.item_id)}/${encodeURIComponent(filename)}?variant=preview`,
				description: data.draft.removed_image_descriptions?.[filename] ?? '',
			}));
			state.imagePreflight = [];
			state.confirmedPublicationCopies = false;
			setSavePhase('saved', autoSaveTimeLabel());
		} else {
			// 保存期间用户继续输入：旧响应只确认旧快照的版本信息，不覆盖新输入、不标成全部已保存。
			acknowledgeHomepageCoverSave(snapshotImages, data.draft.record);
			state.current._admin = { ...(state.current._admin ?? {}), revision: data.revision,
				hasDraft: true, savedAt: data.draft.saved_at };
			state.activeId = assignedItemId;
			state.isNew = false;
			// 已随旧快照写入的图片按服务器返回的文件名转为已保存引用；说明和顺序的新修改保留。
			let sentIndex = 0;
			for (const [payloadIndex, entry] of images.entries()) {
				if (entry.kind !== 'staged') continue;
				const filename = returnedPaths[payloadIndex]?.split('/').pop() ?? '';
				const image = sentImages[sentIndex];
				sentIndex += 1;
				const position = image ? state.images.findIndex(candidate => candidate.id === image.id) : -1;
				if (position < 0 || !filename) continue;
				URL.revokeObjectURL(image.previewUrl);
				state.images[position] = {
					...state.images[position], kind: 'existing', filename,
					previewUrl: `/api/image/${encodeURIComponent(assignedItemId)}/${encodeURIComponent(filename)}?variant=preview`,
					file: undefined, upload: { state: 'saved' },
				};
			}
			state.current.core.item_id = assignedItemId;
			state.current.core.publication_file_path = state.images.filter(image => image.kind === 'existing').map(image => `/archive/${assignedItemId}/${image.filename}`);
			state.dirty = true;
			setSavePhase('');
			showToast('上一次保存已确认；之后的新修改尚未保存。');
			scheduleAutoSaveDraft();
		}
		if (reload && !concurrentEdits) {
			if (!currentOperation.quiet) {
				updateCancellableOperation(currentOperation, '草稿已保存，正在刷新…', '正在重新读取轻量档案列表');
			}
			await loadBootstrap(state.activeId, { operation: currentOperation, keepSelectedRecord: true });
		} else {
			if (!concurrentEdits && state.records) syncSavedDraftLists();
			updateHeader();
		}
		if (!silent) showToast(wasNewRecord
			? `草稿已保存，永久编号 ${assignedItemId} 已生成。`
			: `草稿已保存，永久编号 ${assignedItemId} 保持不变。`);
		return data.draft;
	} catch (error) {
		if (!isOperationCancellation(error, currentOperation)) {
			const [phase, detail] = classifySaveError(error);
			if (phase !== 'busy' && error.code !== 'DRAFT_PREREQUISITE') setSavePhase(phase, detail);
		}
		if (state.activeTab === 'images' && !autoSave) renderEditorPreservingViewport(null);
		throw error;
	} finally {
		if (ownsOperation) finishCancellableOperation(currentOperation);
	}
};

// 自动保存或生成清单前的静默保存不会重新载入整页。列表只保留已确认快照，后续输入不能串回列表。
const syncSavedDraftLists = () => {
	const saved = deepClone(state.current);
	const { core, _admin: admin } = saved;
	const index = state.records.findIndex((entry) => entry.core.item_id === core.item_id);
	const previous = state.records[index];
	if (!state.officialSnapshot && previous?._admin?.hasOfficial && !previous._admin.hasDraft) {
		const { _admin, ...official } = previous;
		state.officialSnapshot = deepClone(official);
	}
	admin.officialSnapshot = state.officialSnapshot;
	admin.issues = currentPreviewIssues().filter((issue) => issue.code !== 'exact_type');
	if (index < 0) state.records.unshift(saved);
	else state.records[index] = saved;
	state.drafts = [{
		item_id: core.item_id, title: core.title, object_type: core.object_type,
		saved_at: admin.savedAt, issues: admin.issues, pending_removed_count: admin.pendingRemovedImages.length,
	}, ...state.drafts.filter((draft) => draft.item_id !== core.item_id)];
	renderRecordList();
	renderWorkspaceNavigation();
};

const publishCurrent = async () => {
	if (state.activeTab !== 'privacy') {
		enterRecordEditor('privacy');
		showToast('请先逐项完成 13 项隐私与发布检查。', true);
		return;
	}
	const review = currentPrivacyReview();
	if (!review) {
		state.publicationReview = null;
		renderEditor();
		elements.editorSurface.querySelector('[data-prepare-publication]')?.focus();
		showToast('请先生成当前版本的检查清单，再逐项确认。', true);
		return;
	}
	const confirmations = privacyChecks.map((_, index) =>
		review.checked[index] === true && Boolean(elements.editorSurface.querySelector(`[data-privacy-index="${index}"]`)?.checked));
	if (confirmations.some((value) => !value)) {
		const first = elements.editorSurface.querySelector('[data-privacy-index]:not(:checked)');
		first?.focus({ preventScroll: true });
		first?.scrollIntoView({ block: 'center' });
		showToast(`还有 ${confirmations.filter(value => !value).length} 项待确认，请先核对。`, true);
		return;
	}
	let operation;
	try {
		operation = beginCancellableOperation('publish', '正在提交已确认的档案…', '仅发布刚才逐项确认的图文版本');
		throwIfOperationCancelled(operation);
		updateCancellableOperation(operation, '正在检查并构建网站…', '取消时须等当前构建结束并核对回滚结果，请保留页面');
		const result = await apiPost('/api/publish', { itemId: state.current.core.item_id, confirmations, expectedRevision: expectedRecordRevision(), reviewId: review.reviewId }, { operation, recovery: { recordAtStart: state.current, snapshotSequence: state.editSequence } });
		state.publicationReview = null;
		state.publicationResult = { itemId: state.current.core.item_id, message: '发布已完成，公开网站使用本次已确认的版本。' };
		setBusy(true, '发布已完成，正在刷新…', '公开版本已经安全切换，请稍候');
		await loadBootstrap(state.current.core.item_id, { keepSelectedRecord: true });
		showToast(result.warnings?.length
			? `发布已完成，但有提示：${result.warnings.join('；')}`
			: result.deployment?.releaseName
				? `发布完成：线上网站已切换到新版本 ${result.deployment.releaseName}。`
				: '发布完成：字段、隐私、图片路径和网站构建均已通过。', Boolean(result.warnings?.length));
	} catch (error) {
		if (error.code === 'AUTH_EXPIRED') setSavePhase('auth');
		else if (pendingWriteReview) setSavePhase('unknown');
		if (error.code === 'PUBLICATION_REVIEW_REQUIRED') {
			state.publicationReview = null;
			renderEditor();
			updateTaskSummary();
		}
		if (error.issues?.length) {
			state.validationIssues = error.issues;
			// 发布失败时直接切到第一个出错的分区，并滚动定位到第一个出错的字段；
			// 字段旁也会直接标红说明，不必再去“发布前预览”清单里反查。
			const firstFieldIssue = error.issues.find((issue) => issue.field && issue.tab !== 'privacy');
			const targetIssue = firstFieldIssue ?? error.issues[0];
			state.activeTab = targetIssue?.tab ?? 'preview';
			enterRecordEditor(state.activeTab, targetIssue?.field);
		}
		showToast(operationErrorMessage(error, operation),
			!isOperationCancellation(error, operation));
	} finally {
		if (operation) finishCancellableOperation(operation);
	}
};

const openWithdrawalDialog = () => {
	if (!state.current || state.current._admin?.officialRecordStatus !== 'ACT' || state.current._admin?.hasDraft || hasUnsavedChanges()) {
		showToast('请先处理当前未发布修改，再撤销已发布档案。', true);
		return;
	}
	elements.withdrawRecordLabel.textContent = `${state.current.core.title} · ${state.current.core.item_id}`;
	elements.withdrawReason.value = '';
	elements.withdrawConfirmation.checked = false;
	elements.withdrawDialog.showModal();
	requestAnimationFrame(() => elements.withdrawReason.focus());
};

const withdrawCurrent = async () => {
	const itemId = state.current?.core?.item_id;
	const reason = elements.withdrawReason.value.trim();
	if (reason.length < 2) {
		showToast('请填写明确的撤销原因。', true);
		elements.withdrawReason.focus();
		return;
	}
	if (!elements.withdrawConfirmation.checked) {
		showToast('请先确认本次撤销的影响。', true);
		elements.withdrawConfirmation.focus();
		return;
	}
	elements.withdrawDialog.close();
	setBusy(true, '正在安全撤销档案…', '保存历史版本并重新构建公开网站');
	try {
		const result = await apiPost('/api/withdraw-record', { itemId, reason, confirmed: true, expectedRevision: expectedRecordRevision(itemId) });
		state.recordStatusFilter = 'withdrawn';
		state.activeTab = 'basic';
		await loadBootstrap(itemId);
		showToast(result.warnings?.length
			? `档案已撤销，但有提示：${result.warnings.join('；')}`
			: result.deployment?.releaseName
				? `撤销完成：线上网站已切换到新版本 ${result.deployment.releaseName}，档案和历史均已保留。`
				: '档案已从公开网站撤下；本地记录、历史版本和图片均已保留。', Boolean(result.warnings?.length));
	} catch (error) {
		showToast(error.message, true);
	} finally {
		setBusy(false);
	}
};

const restoreWithdrawnCurrent = async () => {
	if (!state.current?._admin?.canRestoreWithdrawn) {
		showToast(state.current?._admin?.restoreWithdrawnReason || '这条撤销记录不能恢复为独立草稿。', true);
		return;
	}
	if (!await confirmAction({
		title: '恢复为草稿',
		message: '确定把这条撤销记录恢复为草稿吗？',
		notice: '这不会直接重新公开，仍需重新检查并正式发布。',
		acceptLabel: '恢复为草稿',
	})) return;
	const itemId = state.current.core.item_id;
	setBusy(true, '正在恢复为草稿…', '撤销记录仍保持只读，恢复内容不会直接公开');
	try {
		await apiPost('/api/restore-withdrawn', { itemId, expectedRevision: expectedRecordRevision(itemId) });
		state.recordStatusFilter = 'normal';
		state.activeTab = 'basic';
		await loadBootstrap(itemId);
		showToast('已生成恢复草稿；请检查内容、图片和隐私后再发布。');
	} catch (error) {
		showToast(error.message, true);
	} finally {
		setBusy(false);
	}
};

let standardsRequestPromise = null;
const loadAdminStandards = async (signal) => {
	if (state.standards) return state.standards;
	if (!standardsRequestPromise) {
		standardsRequestPromise = (async () => {
			const response = await fetch('/api/admin-standards', { signal });
			const data = await readApiJson(response);
			if (!response.ok) throw new Error(data.error ?? '无法读取档案填写标准。');
			return data;
		})();
	}
	try {
		return await standardsRequestPromise;
	} catch (error) {
		standardsRequestPromise = null;
		throw error;
	}
};

const loadBootstrap = async (selectedId = state.activeId, options = {}) => {
	const signal = options.operation?.controller.signal;
	const [response, separatelyLoadedStandards] = await Promise.all([
		fetch('/api/bootstrap?format=split-v1', { ...(signal ? { signal } : {}) }),
		loadAdminStandards(signal).catch(() => null),
	]);
	const data = await readApiJson(response);
	if (!response.ok) throw new Error(data.error ?? '无法读取档案。');
	state.writeProtocol = data.writeProtocol;
	if (data.writeProtocol !== 2) throw new Error('当前管理服务尚未启用写入保护，请更新并重启管理服务后刷新；当前输入已保留。');
	const standards = separatelyLoadedStandards ?? data.standards;
	if (!standards?.commonFields?.fields || !standards?.codeDictionary?.entries) {
		throw new Error('档案填写标准没有完整加载，请刷新页面后重试。');
	}
	refreshInboxPendingBadge();
	state.records = data.records;
	state.drafts = data.drafts ?? [];
	state.history = data.history ?? [];
	state.recycleBin = data.recycle_bin ?? [];
	if (data.homepageCurated) {
		state.homepageCurated = data.homepageCurated;
		syncHomepageDraftFromSaved(false);
	}
	state.integrityReport = data.maintenance?.integrity ?? null;
	state.adminMode = data.paths?.adminMode ?? 'local';
	if (elements.adminAccessNotice) {
		const accessMode = data.paths?.adminMode;
		elements.adminAccessNotice.textContent = accessMode === 'online'
			? '管理员专用 · 受保护访问'
			: accessMode === 'local' ? '仅本机可访问 · 未公开' : '管理工作区 · 访问受限';
	}
	for (const link of [elements.manualsManagerLink, elements.mobileManualsManagerLink]) {
		if (link) link.hidden = data.capabilities?.manualsDraftMaintenanceVersion !== 1 && data.capabilities?.manualsMaintenanceVersion !== 1;
	}
	for (const link of [elements.mergePlannerLink, elements.mobileMergePlannerLink]) {
		if (link) link.hidden = state.adminMode !== 'local' && !data.paths?.archiveMergeEnabled;
	}
	state.publicSiteUrl = (data.paths?.previewUrl ?? '').replace(/\/+$/, '');
	state.query.loaded = false;
	state.query.loading = false;
	state.query.generation += 1;
	state.query.records = [];
	state.query.error = '';
	state.recordFilters.imageStatus = '';
	state.standards = standards;
	state.commonFields = new Map(standards.commonFields.fields.map((field) => [field.field_code, field]));
	state.dictionary = new Map();
	for (const entry of sortDictionaryEntries(standards.codeDictionary.entries)) {
		if (!state.dictionary.has(entry.dictionary_key)) state.dictionary.set(entry.dictionary_key, []);
		state.dictionary.get(entry.dictionary_key).push(entry);
	}
	pvCodeIndex = null;
	refreshAdministrativeRegionOptions();
	elements.previewLink.href = publicPreviewUrl('/');
	renderRecordList();
	syncRecordReferenceData();
	renderWorkspaceNavigation();
	if (options.refreshListsOnly) {
		updateHeader();
		if (state.workspaceMode !== 'records') renderEditor();
		return;
	}
	const visibleRecords = sortedRecords(filteredRecords());
	const selectionVisible = visibleRecords.some((record) => record.core.item_id === selectedId);
	const targetId = selectedId === null || selectedId === undefined
		? null
		: selectionVisible || (options.keepSelectedRecord && state.records.some((record) => record.core.item_id === selectedId))
			? selectedId
			: null;
	// 刷新列表的响应可能晚于继续输入，不能用它覆盖仍在编辑的内容。
	if (hasUnsavedChanges()) {
		updateHeader();
		return;
	}
	if (targetId) {
		selectRecord(targetId);
		if (options.keepSelectedRecord && !selectionVisible) {
			const albumId = recordAlbumId(state.current);
			state.recordBrowseNotice = state.recordOpenAlbum && albumId !== state.recordOpenAlbum
				? `已保存${albumId ? `，现归入相册“${albumId}”` : '为未归册档案'}。原册列表仍保留，当前档案可继续编辑。`
				: '档案已保存，因当前筛选条件未在列表中显示，仍可继续编辑。';
			renderRecordList();
		}
	}
	else {
		state.activeId = null;
		state.current = null;
		state.recordViewMode = 'overview';
		updateHeader();
		renderEditor();
	}
	if (elements.recordAdvanced.open || state.recordReferenceOpen) void loadQueryRecords();
};

document.querySelector('#mobile-filter-toggle').addEventListener('click', (event) => {
	const open = event.currentTarget.getAttribute('aria-expanded') !== 'true';
	event.currentTarget.setAttribute('aria-expanded', String(open));
	document.querySelector('#record-filter-panel').classList.toggle('is-open', open);
});
document.querySelector('#mobile-new-record-button').addEventListener('click', () => elements.newRecordButton.click());
document.querySelector('#mobile-more-close').addEventListener('click', () => document.querySelector('#mobile-more-dialog').close());
document.querySelector('#mobile-navigation').addEventListener('click', async (event) => {
	const target = event.target.closest('[data-mobile-workspace]')?.dataset.mobileWorkspace;
	if (!target) return;
	if (target === 'more') { document.querySelector('#mobile-more-dialog').showModal(); return; }
	if (!await resolveUnsavedBeforeLeave('确定要离开编辑页面并切换工作区吗？')) return;
	if (target === 'records') returnToMobileList();
	else { state.dirty = false; state.translation.dirty = false; setWorkspaceMode(target); window.scrollTo({ top: 0 }); }
});
document.querySelector('#mobile-more-dialog').addEventListener('click', async (event) => {
	const button = event.target.closest('[data-mobile-target]');
	const link = event.target.closest('a');
	if (!button && !link) return;
	if (link) event.preventDefault();
	document.querySelector('#mobile-more-dialog').close();
	if (!await resolveUnsavedBeforeLeave('确定要离开编辑页面前往这里吗？')) return;
	if (link) window.location.assign(link.href);
	else { state.dirty = false; state.translation.dirty = false; setWorkspaceMode(button.dataset.mobileTarget); window.scrollTo({ top: 0 }); }
});
document.addEventListener('click', (event) => {
	const button = event.target.closest('[data-mobile-tab]');
	if (!button || button.disabled || !state.current) return;
	enterRecordEditor(button.dataset.mobileTab);
	if (state.activeTab === 'preview') elements.editorSurface.scrollIntoView({ block: 'start' });
	else window.scrollTo({ top: 0 });
});
document.querySelector('#mobile-next-button').addEventListener('click', () => {
	if (!state.current || isWithdrawn() || activeOperation) return;
	const step = nextRecordStep(currentPreviewIssues());
	if (!step) return;
	if (step.action === 'review') return void preparePublicationReview();
	if (step.action === 'view') return elements.previewLink.click();
	if (step.action === 'check') {
		const first = elements.editorSurface.querySelector('[data-privacy-index]:not(:checked)');
		first?.focus({ preventScroll: true });
		first?.scrollIntoView({ block: 'center' });
		return;
	}
	if (step.field && step.tab === state.activeTab) focusRecordField(step.field);
	else enterRecordEditor(step.tab, step.field);
	if (step.field === 'image-input') elements.editorSurface.querySelector('#image-input')?.click();
	if (!step.field) elements.editorSurface.scrollIntoView({ block: 'start' });
});
elements.editorSurface.addEventListener('click', (event) => {
	if (isWithdrawn()) return;
	if (event.target.closest('[data-use-today]')) {
		setFieldValue('core', '', 'accession_date', today()); renderEditor();
	} else if (event.target.closest('[data-date-unknown]')) {
		setFieldValue('core', '', 'date_display', '年代未知'); renderEditor();
	}
});
window.matchMedia('(max-width: 900px)').addEventListener('change', () => {
	setMobileRecordBrowserOpen(elements.recordBrowserContent.classList.contains('is-open'));
});
mobileLayout.addEventListener('change', () => {
	if (!isMobileLayout() && state.activeTab === 'quick') state.activeTab = 'basic';
	if (isMobileLayout()) state.mobileScreen = state.current ? state.recordViewMode === 'editor' ? 'editor' : 'detail' : 'list';
	renderWorkspaceNavigation(); updateHeader(); renderTabs(); renderEditor();
});

elements.recordList.addEventListener('click', async (event) => {
	const albumButton = event.target.closest('[data-open-album]');
	if (albumButton) {
		openRecordAlbum(albumButton.dataset.openAlbum, { clearFilters: true });
		return;
	}
	const button = event.target.closest('.record-card');
	if (!button) return;
	if (!await resolveUnsavedBeforeLeave('确定要打开另一条记录吗？当前记录的修改可以先保存为草稿。')) return;
	previewRecord(button.dataset.id);
});

elements.recordBrowseModes.addEventListener('click', (event) => {
	const button = event.target.closest('[data-record-browse]');
	if (!button || !['albums', 'album-only', 'records'].includes(button.dataset.recordBrowse)) return;
	if (state.recordOpenAlbum) returnToRecordOverview();
	state.recordBrowseMode = button.dataset.recordBrowse;
	state.recordPage = 1;
	state.recordBrowseNotice = '';
	renderRecordList();
});

elements.recordAlbumContext.addEventListener('click', async (event) => {
	const button = event.target.closest('[data-album-browser-action]');
	if (!button || button.disabled) return;
	const action = button.dataset.albumBrowserAction;
	if (action === 'back') returnToRecordOverview();
	else if (action === 'parent') {
		if (!await resolveUnsavedBeforeLeave('确定要打开相册总档案吗？当前记录的修改可以先保存为草稿。')) return;
		previewRecord(button.dataset.id);
	} else if (action === 'new-photo' && state.recordStatusFilter !== 'withdrawn') {
		const group = buildAdminAlbumGroups(recordsInCurrentStatusTab()).get(state.recordOpenAlbum);
		if ((group?.albums.length ?? 0) > 1) { showToast('同编号有多个总档案，请先核对后再新增。', true); return; }
		startAlbumPhoto(group?.albums[0] ?? group?.photos[0], state.recordOpenAlbum);
	}
});

elements.recordSearch.addEventListener('input', (event) => {
	state.search = event.target.value;
	state.recordPage = 1;
	renderRecordList();
});

elements.recordSort.addEventListener('change', (event) => {
	state.recordSort = event.target.value;
	state.recordPage = 1;
	renderRecordList();
});

elements.recordTypeFilter.addEventListener('change', (event) => {
	state.recordTypeFilter = event.target.value;
	state.recordPage = 1;
	renderRecordList();
});

elements.recordDecadeFilter.addEventListener('change', (event) => {
	state.recordDecadeFilter = event.target.value;
	state.recordPage = 1;
	renderRecordList();
});

elements.recordQuickStatusFilter.addEventListener('change', (event) => {
	state.recordQuickStatus = event.target.value;
	state.recordPage = 1;
	renderRecordList();
});

elements.recordAlbumFilter.addEventListener('input', (event) => {
	state.recordAlbumFilter = event.target.value;
	state.recordPage = 1;
	renderRecordList();
});

elements.recordAdvanced.addEventListener('toggle', () => {
	if (elements.recordAdvanced.open && !state.query.loaded && !state.query.loading) void loadQueryRecords();
});

document.querySelectorAll('[data-record-filter]').forEach((control) => {
	control.addEventListener('change', () => {
		state.recordFilters[control.dataset.recordFilter] = control.value;
		state.recordPage = 1;
		renderRecordList();
	});
});

elements.recordQueryRefresh.addEventListener('click', () => {
	state.query.loaded = false;
	void loadQueryRecords();
});

elements.recordFiltersClear.addEventListener('click', () => {
	state.recordBrowseNotice = '';
	state.search = '';
	elements.recordSearch.value = '';
	state.recordTypeFilter = '';
	state.recordDecadeFilter = '';
	state.recordQuickStatus = '';
	state.recordAlbumFilter = '';
	elements.recordAlbumFilter.value = '';
	for (const key of Object.keys(state.recordFilters)) state.recordFilters[key] = '';
	state.recordPage = 1;
	renderRecordList();
});

elements.recordPagination.addEventListener('click', (event) => {
	const button = event.target.closest('[data-record-page]');
	if (!button || button.disabled) return;
	const nextPage = Number(button.dataset.recordPage);
	if (!Number.isInteger(nextPage) || nextPage < 1) return;
	state.recordPage = nextPage;
	renderRecordList();
	const first = elements.recordList.querySelector('.record-card');
	first?.focus({ preventScroll: true });
	first?.scrollIntoView({ block: 'start' });
});

const batchDialog = document.querySelector('#batch-dialog');
let batchEntry, openingBatch = false, batchIds = [];
const batchContext = () => {
	const typeOptions = state.dictionary.get('object_type') ?? [];
	return {
		available: state.writeProtocol === 2 && !pendingWriteReview && !activeOperation,
		records: state.records.filter(record => !recordIsWithdrawn(record)),
		types: objectTypeCategories().flatMap(category => objectTypeOptionsForCategory(category, typeOptions)),
		methods: state.dictionary.get('acquisition') ?? [],
	};
};

const batchMembers = () => {
	const id = state.current?.core.item_id;
	if (!id) return [];
	if (batchIds.includes(id)) {
		const available = new Set(state.records.filter(row => !recordIsWithdrawn(row)).map(row => row.core.item_id));
		return batchIds.filter(item => available.has(item));
	}
	const code = state.current.core.batch_id?.trim();
	if (!code || !state.current._admin?.hasDraft) return [];
	return state.records.filter(record => record._admin?.hasDraft && record.core.batch_id?.trim() === code)
		.map(record => record.core.item_id).sort();
};

const syncBatchActions = () => {
	const editing = state.workspaceMode === 'records' && state.recordViewMode === 'editor' && state.current && !isWithdrawn();
	const next = document.querySelector('#batch-continue-button');
	const dockNext = document.querySelector('#batch-dock-next');
	const source = document.querySelector('#batch-from-record');
	const nav = document.querySelector('#batch-navigation');
	nav.hidden = next.hidden = source.hidden = dockNext.hidden = true;
	if (!editing) return;
	source.hidden = state.isNew;
	const core = state.current.core;
	if (['basic', 'quick', 'images'].includes(state.activeTab) && core.batch_id?.trim() && core.title?.trim() && !state.pendingObjectCategory) {
		next.hidden = false;
		next.textContent = state.isNew || state.dirty ? '保存并新建' : '同批再建一件';
		next.title = '同批新建，沿用类型、入藏日期、批次、存放位置、获得方式和来源地点。新件的年代、内容地点、图片和隐私另填。';
	}
	const members = batchMembers();
	const index = members.indexOf(core.item_id);
	if (members.length < 2 || index < 0) return;
	nav.hidden = false;
	document.querySelector('#batch-position').textContent = `同批 · ${index + 1} / ${members.length}`;
	const forward = document.querySelector('#batch-next-record');
	const back = document.querySelector('#batch-previous-record');
	forward.disabled = index === members.length - 1;
	back.disabled = index === 0;
	forward.textContent = state.dirty && !forward.disabled ? '保存并下一件' : '下一件';
	back.textContent = state.dirty && !back.disabled ? '保存并上一件' : '上一件';
	if (!forward.disabled && !state.pendingObjectCategory && ['quick', 'basic', 'images', 'specific'].includes(state.activeTab)) {
		next.hidden = true;
		dockNext.hidden = false;
		dockNext.textContent = state.dirty ? '保存并下一件' : '同批下一件';
	}
};

document.querySelector('#batch-dock-next').addEventListener('click', () => document.querySelector('#batch-next-record').click());

// 同批连录只从已确认保存的记录取值，绝不让新件继承原件的图文和发布状态。
document.querySelector('#batch-continue-button').addEventListener('click', async () => {
	if (!state.current || isWithdrawn() || state.pendingObjectCategory || pendingWriteReview || activeOperation || state.translation.dirty) return;
	try {
		if (state.dirty || state.isNew) await saveDraft({ reload: false, silent: true });
		if (state.dirty || state.isNew || state.pendingObjectCategory || !state.current?.core.batch_id?.trim()) return;
		startNewRecord(state.current, true);
	} catch (error) { showToast(operationErrorMessage(error), true); }
});

async function openBatch(preferred) {
	if (openingBatch || batchDialog.open) return;
	if (activeOperation || pendingWriteReview || !state.standards || state.pendingObjectCategory || state.translation.dirty) {
		showToast('请先完成当前编辑或核对上次保存结果。', true);
		return;
	}
	openingBatch = true;
	try {
		if (state.dirty) {
			if (!await confirmAction({ title: '先保存当前档案', message: '当前修改将保存为草稿，再打开同批录入。', acceptLabel: '保存并继续' })) return;
			if (state.dirty) await saveDraft({ reload: false });
			if (state.dirty) return;
		}
		const { createBatchEntry } = await import('./batch-entry.mjs');
		if (state.dirty || activeOperation || pendingWriteReview) return;
		batchEntry ??= createBatchEntry(batchDialog, {
			context: batchContext, today, isAccessionDate, schemaForType, confirmAction, stageImageUpload,
			validateSelectedImage, fileSha256, apiPost, online: () => state.adminMode === 'online',
			finish: async (ids, edit) => {
				batchIds = ids;
				if (edit) {
					state.activeTab = isMobileLayout() ? 'quick' : 'basic';
					await loadBootstrap(ids[0], { keepSelectedRecord: true });
					window.scrollTo({ top: 0 });
				} else await loadBootstrap(null, { refreshListsOnly: true });
			},
		});
		elements.recordMoreActions.open = false;
		armReturnGuard();
		batchEntry.open(preferred ? state.current : null);
	} catch (error) { showToast('同批录入未打开，' + error.message, true); }
	finally { openingBatch = false; }
}
for (const id of ['batch-entry-button', 'mobile-batch-entry-button', 'batch-from-record']) {
	document.getElementById(id).addEventListener('click', () => openBatch(id === 'batch-from-record'));
}
for (const [id, offset] of [['batch-previous-record', -1], ['batch-next-record', 1]]) {
	document.getElementById(id).addEventListener('click', async () => {
		const members = batchMembers();
		const target = members[members.indexOf(state.current?.core.item_id) + offset];
		if (!target || activeOperation || pendingWriteReview) return;
		if (state.pendingObjectCategory) return enterRecordEditor('basic', 'object_type');
		if (state.translation.dirty && !await resolveUnsavedBeforeLeave('请先处理当前译文。')) return;
		try {
			if (state.dirty) await saveDraft({ reload: false, silent: true });
			if (hasUnsavedChanges() || state.pendingObjectCategory) return;
		} catch (error) { showToast(operationErrorMessage(error), true); return; }
		state.activeTab = isMobileLayout() ? 'quick' : 'basic';
		selectRecord(target);
		window.scrollTo({ top: 0 });
	});
}

elements.newRecordButton.addEventListener('click', async () => {
	if (!await resolveUnsavedBeforeLeave('确定要新建藏品吗？当前记录的修改可以先保存为草稿。')) return;
	startNewRecord();
});

elements.mobileRecordBrowserToggle.addEventListener('click', () => {
	setMobileRecordBrowserOpen(elements.mobileRecordBrowserToggle.getAttribute('aria-expanded') !== 'true');
});

elements.recordsPaneClose.addEventListener('click', () => setMobileRecordBrowserOpen(false));

elements.backToLibraryButton.addEventListener('click', async () => {
	if (isMobileLayout()) {
		if (!await resolveUnsavedBeforeLeave('确定要返回档案列表吗？当前修改可以先保存为草稿。')) return;
		returnToMobileList();
		return;
	}
	if (!await resolveUnsavedBeforeLeave('确定要返回档案速览吗？当前修改可以先保存为草稿。')) return;
	const targetId = state.activeId ?? sortedRecords(filteredRecords())[0]?.core.item_id;
	if (targetId) previewRecord(targetId);
	else {
		state.recordViewMode = 'overview';
		state.current = null;
		renderWorkspaceNavigation();
		updateHeader();
		renderEditor();
	}
	if (window.matchMedia('(max-width: 900px)').matches) setMobileRecordBrowserOpen(true);
});

elements.similarRecordButton.addEventListener('click', () => { void startSimilarRecord(); });

// “投稿审核”“联系收件箱”“注册模块预览”是站内其他管理页：有未保存修改时先确认再跳转，
// 与切记录、刷新等入口的提醒保持一致。
document.querySelectorAll('.desk-nav a[href$="/admin/submissions.html"], .desk-nav a[href$="/admin/contacts.html"], .desk-nav a[href$="/admin/preview/"]').forEach((link) => {
	link.addEventListener('click', async (event) => {
		if (!hasUnsavedChanges()) return;
		event.preventDefault();
		if (await resolveUnsavedBeforeLeave('确定要离开编辑页面前往这里吗？')) window.location.assign(link.href);
	});
});

document.querySelector('.desk-nav').addEventListener('click', async (event) => {
	// 只匹配真正的侧栏工作区按钮：body 上也带有 data-workspace（用于布局状态），
	// 若用 [data-workspace] 委托匹配，点击侧栏空白处或“投稿审核”链接会被误判为
	// 点击“档案管理”按钮，绕过未保存提醒并静默重置编辑器。
	const button = event.target.closest('.desk-nav-button[data-workspace]');
	if (!button) return;
	if (button.dataset.workspace !== 'records' && !await resolveUnsavedBeforeLeave('确定要离开编辑页面切换工作区吗？')) return;
	setWorkspaceMode(button.dataset.workspace);
});

elements.recordStatusNav.addEventListener('click', async (event) => {
	const button = event.target.closest('[data-record-status]');
	if (!button) return;
	if (!await resolveUnsavedBeforeLeave('确定要切换档案状态列表吗？当前修改可以先保存为草稿。')) return;
	setRecordStatusFilter(button.dataset.recordStatus);
});

elements.taskSummary.addEventListener('click', (event) => {
	const button = event.target.closest('[data-task-tab]');
	if (!button || button.disabled || isWithdrawn()) return;
	const tab = button.dataset.taskTab;
	const issue = currentPreviewIssues().find(entry => entry.tab === tab);
	enterRecordEditor(tab, issue?.field);
	if (!issue?.field) elements.editorSurface.scrollIntoView({ block: 'start' });
});

document.querySelector('.tabs').addEventListener('click', (event) => {
	const tab = event.target.closest('.tab');
	if (!tab || tab.disabled) return;
	state.activeTab = tab.dataset.tab;
	renderTabs();
	renderEditor();
	updateHeader();
});

document.querySelector('.tabs').addEventListener('keydown', (event) => {
	if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
	const tabs = [...document.querySelectorAll('.tab:not(:disabled)')];
	const currentIndex = tabs.indexOf(document.activeElement);
	if (currentIndex < 0) return;
	event.preventDefault();
	const targetIndex = event.key === 'Home'
		? 0
		: event.key === 'End'
			? tabs.length - 1
			: (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
	tabs[targetIndex].focus();
	tabs[targetIndex].click();
});

elements.editorSurface.addEventListener('toggle', (event) => {
	if (!event.target.matches('[data-record-reference]')) return;
	state.recordReferenceOpen = event.target.open;
	if (event.target.open && !state.query.loaded && !state.query.loading) void loadQueryRecords();
}, true);

elements.editorSurface.addEventListener('input', (event) => {
	if (event.target?.dataset?.mask === 'date') {
		formatDateMaskInput(event.target);
	}
	if (event.target?.matches?.('[data-homepage-search]')) {
		const selectionStart = event.target.selectionStart;
		const selectionEnd = event.target.selectionEnd;
		state.homepageDraft.search = event.target.value;
		renderWorkspaceCenter();
		const nextInput = elements.editorSurface.querySelector('[data-homepage-search]');
		if (nextInput) {
			nextInput.focus();
			if (selectionStart !== null && selectionEnd !== null) nextInput.setSelectionRange(selectionStart, selectionEnd);
		}
		return;
	}
	if (event.target.matches('[data-image-description]')) {
		const image = state.images.find((candidate) => candidate.id === event.target.dataset.imageId);
		if (!image) return;
		image.description = event.target.value;
		state.dirty = true;
		noteRecordEdit();
		state.validationIssues = [];
		updateHeader();
		const counter = elements.editorSurface.querySelector(`[data-image-counter="${CSS.escape(image.id)}"]`);
		if (counter) counter.textContent = `${event.target.value.length}/180`;
		scheduleAutoSaveDraft();
		return;
	}
	if (event.target.matches('.field-control:not([type="checkbox"]):not(.object-type-control)')) handleFieldChange(event.target);
});

// 只为正在操作的选择框生成位置，避免 50 张图初始就创建 2500 个选项。
const prepareImagePositions = ({ target }) => {
	if (!target.matches('[data-image-position]') || target.options.length > 1 || isWithdrawn()) return;
	state.images.forEach((image, index) => {
		const option = new Option(`第 ${index + 1} 张`, String(index + 1));
		option.disabled = image.id === target.dataset.imageId;
		target.add(option);
	});
};
elements.editorSurface.addEventListener('pointerdown', prepareImagePositions);
elements.editorSurface.addEventListener('focusin', prepareImagePositions);

elements.editorSurface.addEventListener('change', async (event) => {
	const control = event.target;
	if (control.matches('[data-homepage-category]')) {
		state.homepageDraft.category = control.value;
		renderWorkspaceCenter();
		return;
	}
	if (control.matches('[data-homepage-max]')) {
		const max = Math.min(6, Math.max(1, Number.parseInt(control.value, 10) || 3));
		state.homepageDraft.maxSelections = max;
		state.homepageDraft.selectedItemIds = state.homepageDraft.selectedItemIds.slice(0, max);
		renderWorkspaceNavigation();
		renderWorkspaceCenter();
		return;
	}
	if (control.matches('[data-image-position]')) {
		const position = Number(control.value);
		control.value = '';
		arrangeImage(control.dataset.imageId, 'position', position - 1);
		return;
	}
	if (control.matches('[data-album-choice]')) {
		if (control.value) {
			setFieldValue('core','','album_id',control.value);
			const input = elements.editorSurface.querySelector('[data-field="album_id"]');
			if (input) input.value = control.value;
			refreshAlbumRelationState();
		}
		return;
	}
	if (control.matches('.object-category-control')) {
		handleObjectCategoryChange(control);
		return;
	}
	if (control.matches('.administrative-region-control')) {
		handleAdministrativeRegionCommit(control);
		return;
	}
	// 精确类型只在 change 时提交，避免原有专属字段的清空确认弹出两次。
	if (control.matches('.field-control[type="checkbox"]') || control.tagName === 'SELECT') handleFieldChange(control);
	if (control.id === 'publication-copy-confirm') {
		if (isWithdrawn() || !hasPendingImageUploads()) return;
		state.confirmedPublicationCopies = control.checked;
		state.validationIssues = state.validationIssues.filter((issue) => issue.code !== 'publication_copy_confirmation');
		renderEditorPreservingViewport(() => elements.editorSurface.querySelector('#publication-copy-confirm'));
		updateHeader();
		if (control.checked) scheduleAutoSaveDraft();
		return;
	}
	if (control.matches('[data-privacy-index]')) {
		changePrivacySelection(control);
		return;
	}
	if (control.matches('.replacement-input')) {
		const file = control.files?.[0];
		if (!file || isWithdrawn()) return;
		control.value = '';
		setBusy(true, '正在检查替换图片…', '不会写入草稿或公开目录');
		let preflight;
		try { preflight = await preflightSelectedImages([file]); }
		catch (error) { showToast(error.message, true); return; }
		finally { setBusy(false); }
		if (!control.isConnected || isWithdrawn()) return;
		state.imagePreflight = preflight.results;
		if (!preflight.accepted.length) {
			renderEditor();
			showToast('替换图片未通过上传前检查，当前图片保持不变。', true);
			return;
		}
		const index = state.images.findIndex((image) => image.id === control.dataset.imageId);
		if (index < 0 || state.images[index].kind !== 'existing') return;
		const previous = state.images[index];
		rememberRemovedImage(previous, index);
		state.images[index] = createNewImage(file, previous.description ?? '', preflight.accepted[0].sha256);
		state.confirmedPublicationCopies = false;
		state.validationIssues = [];
		state.dirty = true;
		noteRecordEdit();
		updateHeader();
		renderEditor();
		scheduleAutoSaveDraft();
		if (previous.homepageCover) showToast('替换待保存，原首页封面指定已取消。请核对新图后重新指定。');
		return;
	}
	if (control.id === 'image-input') {
		const files = [...control.files];
		if (!files.length || isWithdrawn()) return;
		control.value = '';
		if (files.length > 50) { showToast('每次最多选择 50 张图片，请分批添加。', true); return; }
		setBusy(true, '正在检查图片…', '核对格式、大小、名称和重复内容');
		let preflight;
		try { preflight = await preflightSelectedImages(files); }
		catch (error) { showToast(error.message, true); return; }
		finally { setBusy(false); }
		if (!control.isConnected || isWithdrawn()) return;
		state.imagePreflight = preflight.results;
		for (const candidate of preflight.accepted) state.images.push(createNewImage(candidate.file, '', candidate.sha256));
		if (preflight.accepted.length) {
			state.dirty = true;
			noteRecordEdit();
			state.confirmedPublicationCopies = false;
			state.validationIssues = [];
		}
		updateHeader();
		renderEditor();
		scheduleAutoSaveDraft();
		const blockedCount = preflight.results.length - preflight.accepted.length;
		if (blockedCount) showToast(`${preflight.accepted.length} 张通过检查，${blockedCount} 张已拦截，请查看检查结果。`, true);
	}
});

elements.editorSurface.addEventListener('click', async (event) => {
	const overviewActionButton = event.target.closest('[data-record-overview-action]');
	if (overviewActionButton) {
		const action = overviewActionButton.dataset.recordOverviewAction;
		if (action === 'new') {
			startNewRecord();
			return;
		}
		if (action === 'restore') {
			await restoreWithdrawnCurrent();
			return;
		}
		if (action === 'preview') {
			enterRecordEditor('preview');
			return;
		}
		if (action === 'quick') { enterRecordEditor('quick'); return; }
		if (action === 'task') {
			enterRecordEditor(overviewActionButton.dataset.targetTab || 'basic', overviewActionButton.dataset.targetField || '');
			return;
		}
		enterRecordEditor('basic');
		return;
	}
	const recoveryTabButton = event.target.closest('[data-recovery-tab]');
	if (recoveryTabButton) {
		state.recoveryTab = recoveryTabButton.dataset.recoveryTab;
		renderWorkspaceCenter();
		return;
	}
	const queryActionButton = event.target.closest('[data-query-action]');
	if (queryActionButton) {
		const action = queryActionButton.dataset.queryAction;
		if (action === 'refresh') {
			state.query.loaded = false;
			await loadQueryRecords();
			return;
		}
		if (action === 'copy-id') {
			try {
				await navigator.clipboard.writeText(queryActionButton.dataset.queryId);
				showToast('永久编号已复制。');
			} catch {
				showToast('浏览器未允许自动复制，请手工复制永久编号。', true);
			}
			return;
		}
	}
	const homepageButton = event.target.closest('[data-homepage-action]');
	if (homepageButton) {
		const { homepageAction: action, itemId } = homepageButton.dataset;
		if (action === 'set-primary' && itemId) {
			state.homepageDraft.primaryItemId = itemId;
			state.homepageDraft.selectedItemIds = state.homepageDraft.selectedItemIds.filter((id) => id !== itemId);
			renderWorkspaceNavigation();
			renderWorkspaceCenter();
			return;
		}
		if (action === 'toggle-selected' && itemId) {
			const list = state.homepageDraft.selectedItemIds;
			if (list.includes(itemId)) {
				state.homepageDraft.selectedItemIds = list.filter((id) => id !== itemId);
			} else {
				const max = Number(state.homepageDraft.maxSelections ?? 3);
				if (list.length >= max) {
					showToast(`首页精选最多选择 ${max} 条，请先移出一条或调大展示数量。`, true);
					return;
				}
				state.homepageDraft.selectedItemIds = [...list, itemId];
			}
			renderWorkspaceNavigation();
			renderWorkspaceCenter();
			return;
		}
		if ((action === 'move-up' || action === 'move-down') && itemId) {
			const list = [...state.homepageDraft.selectedItemIds];
			const index = list.indexOf(itemId);
			const swap = action === 'move-up' ? index - 1 : index + 1;
			if (index >= 0 && swap >= 0 && swap < list.length) {
				[list[index], list[swap]] = [list[swap], list[index]];
				state.homepageDraft.selectedItemIds = list;
				renderWorkspaceNavigation();
				renderWorkspaceCenter();
			}
			return;
		}
		if (action === 'remove-selected' && itemId) {
			state.homepageDraft.selectedItemIds = state.homepageDraft.selectedItemIds.filter((id) => id !== itemId);
			renderWorkspaceNavigation();
			renderWorkspaceCenter();
			return;
		}
		if (action === 'reset') {
			syncHomepageDraftFromSaved(true);
			renderWorkspaceNavigation();
			renderWorkspaceCenter();
			return;
		}
		if (action === 'save') {
			await saveHomepageCuratedConfig();
			return;
		}
	}
	const centerButton = event.target.closest('[data-center-action]');
	if (centerButton) {
		const { centerAction: action, itemId, entryId } = centerButton.dataset;
		if (action === 'continue') {
			selectRecord(itemId);
			return;
		}
		if (action === 'maintenance-open') {
			state.activeTab = centerButton.dataset.targetTab || 'basic';
			selectRecord(itemId);
			const targetField = centerButton.dataset.targetField;
			requestAnimationFrame(() => {
				// 指定字段：展开所在折叠区并聚焦；图片标签页没有字段控件时，定位到第一张待补说明的图片。
				const control = targetField
					? elements.editorSurface.querySelector(`[data-field="${CSS.escape(targetField)}"]`)
					: state.activeTab === 'images'
						? [...elements.editorSurface.querySelectorAll('[data-image-description]')]
							.find((textarea) => !textarea.value.trim())
						: null;
				if (!control) return;
				control.closest('details')?.setAttribute('open', '');
				control.scrollIntoView({ behavior: 'smooth', block: 'center' });
				control.focus();
			});
			return;
		}
		if (action === 'maintenance-refresh') {
			await loadIntegrityReport({ notify: true });
			return;
		}
		setBusy(true, action === 'restore-recycle' ? '正在恢复图片…' : '正在恢复历史版本…', '恢复内容只会进入本地草稿');
		try {
			await apiPost(action === 'restore-recycle' ? '/api/restore-recycle' : '/api/restore-history', { itemId, entryId, expectedRevision: expectedRecordRevision(itemId) });
			await loadBootstrap(itemId);
			state.activeTab = 'preview';
			renderTabs();
			renderEditor();
			updateHeader();
			showToast(action === 'restore-recycle' ? '图片已恢复到草稿，尚未公开。' : '历史版本已恢复为草稿，尚未公开。');
		} catch (error) {
			showToast(error.message, true);
		} finally {
			setBusy(false);
		}
		return;
	}
	const issueButton = event.target.closest('[data-issue-tab]');
	if (issueButton) {
		const field = issueButton.dataset.issueField;
		enterRecordEditor(issueButton.dataset.issueTab, field);
		if (!field) elements.editorSurface.scrollIntoView({ block: 'start' });
		return;
	}
	const lightboxButton = event.target.closest('[data-image-lightbox]');
	if (lightboxButton) {
		const index = state.images.findIndex((image) => image.id === lightboxButton.dataset.imageLightbox);
		if (index >= 0) showImageLightbox(index);
		return;
	}
	const clearHomepageCover = event.target.closest('[data-homepage-cover-clear]');
	if (clearHomepageCover) {
		if (!chooseHomepageCover(null)) return;
		state.dirty = true;
		noteRecordEdit();
		state.validationIssues = [];
		updateHeader();
		renderEditorPreservingViewport(() => elements.editorSurface.querySelector('[data-image-action="homepage-cover"]'));
		scheduleAutoSaveDraft();
		return;
	}
	const button = event.target.closest('[data-image-action]');
	if (!button) return;
	if (isWithdrawn()) return;
	if (button.dataset.imageAction === 'homepage-cover') {
		if (!chooseHomepageCover(button.dataset.imageId)) return;
		state.dirty = true;
		noteRecordEdit();
		state.validationIssues = [];
		updateHeader();
		renderEditorPreservingViewport(() => elements.editorSurface.querySelector(`[data-image-action="homepage-cover"][data-image-id="${CSS.escape(button.dataset.imageId)}"]`));
		scheduleAutoSaveDraft();
		showToast('已指定首页封面，正式发布后生效。');
		return;
	}
	if (button.dataset.imageAction === 'undo-remove') {
		const filename = button.dataset.imageFilename;
		const removedIndex = state.pendingRemovedImages.findIndex((image) => image.filename === filename);
		if (removedIndex < 0) return;
		const [image] = state.pendingRemovedImages.splice(removedIndex, 1);
		const missingBefore = state.pendingRemovedImages.filter((entry) => entry.restoreIndex < image.restoreIndex).length;
		const restoreAt = Number.isInteger(image.restoreIndex) ? Math.max(0, image.restoreIndex - missingBefore) : state.images.length;
		const restoreCover = image.homepageCover && !state.images.some((entry) => entry.homepageCover);
		const restoredId = `restored-${crypto.randomUUID()}`;
		state.images.splice(restoreAt, 0, { id: restoredId, kind: 'existing', filename,
			previewUrl: image.previewUrl || `/api/image/${encodeURIComponent(state.current.core.item_id)}/${encodeURIComponent(filename)}`,
			...(restoreCover ? { homepageCover: true, homepageCoverToken: image.homepageCoverToken } : {}),
			description: image.description ?? '' });
		state.dirty = true;
		noteRecordEdit();
		state.validationIssues = [];
		updateHeader();
		renderEditorPreservingViewport(() => elements.editorSurface.querySelector(`[data-image-lightbox="${CSS.escape(restoredId)}"]`));
		scheduleAutoSaveDraft();
		return;
	}
	arrangeImage(button.dataset.imageId, button.dataset.imageAction);
});

const arrangeImage = (imageId, action, position) => {
	if (isWithdrawn() || !state.current) return;
	const index = state.images.findIndex((image) => image.id === imageId);
	if (index < 0) return;
	let focusIndex = null;
	if (action === 'remove') {
		const [image] = state.images.splice(index, 1);
		if (image.kind === 'new') URL.revokeObjectURL(image.previewUrl);
		else rememberRemovedImage(image, index);
		if (!hasPendingImageUploads()) state.confirmedPublicationCopies = false;
		// 移除后把焦点送回同一位置的那张图片，键盘操作不用从头再找。
		if (state.images.length) focusIndex = Math.min(index, state.images.length - 1);
	} else {
		const targetIndex = { first: 0, up: index - 1, down: index + 1, position }[action];
		if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= state.images.length || targetIndex === index) return;
		state.images.splice(targetIndex, 0, state.images.splice(index, 1)[0]);
		// 排序后焦点跟随刚移动的那张图片。
		focusIndex = targetIndex;
	}
	state.dirty = true;
	noteRecordEdit();
	state.validationIssues = [];
	updateHeader();
	renderEditorPreservingViewport(() => {
		if (focusIndex === null) return elements.editorSurface.querySelector('#image-input');
		const image = state.images[focusIndex];
		if (!image) return null;
		if (action === 'position') return elements.editorSurface.querySelector(`[data-image-position][data-image-id="${CSS.escape(image.id)}"]`);
		const preferred = elements.editorSurface
			.querySelector(`[data-image-action="${action}"][data-image-id="${CSS.escape(image.id)}"]`);
		if (preferred && !preferred.disabled) return preferred;
		// 图片移到列表边界后原方向按钮会禁用：改为聚焦同一张图片另一方向的按钮，键盘操作不丢位置。
		const fallbackAction = ['up', 'first'].includes(action) ? 'down' : 'up';
		return elements.editorSurface
			.querySelector(`[data-image-action="${fallbackAction}"][data-image-id="${CSS.escape(image.id)}"]`);
	});
	scheduleAutoSaveDraft();
};

// 编辑区图片灯箱：复用速览“放大查看”的交互，发布前可以直接放大核对脱敏情况。
const showImageLightbox = (index) => {
	if (!state.images.length) return;
	const active = ((index % state.images.length) + state.images.length) % state.images.length;
	const image = state.images[active];
	if (!image) return;
	const description = displayedImageDescription(state.current, image, active, state.images.length);
	elements.imageLightboxMain.src = image.previewUrl;
	elements.imageLightboxMain.alt = description;
	elements.imageLightboxCaption.textContent = image.filename ?? image.file?.name ?? `图片 ${active + 1}`;
	elements.imageLightboxCounter.textContent = `第 ${active + 1} 张，共 ${state.images.length} 张`;
	elements.imageLightboxPrevious.hidden = state.images.length < 2;
	elements.imageLightboxNext.hidden = state.images.length < 2;
	elements.imageLightbox.dataset.index = String(active);
	elements.imageLightbox.showModal();
};

const stepImageLightbox = (offset) => {
	const current = Number(elements.imageLightbox.dataset.index ?? '0');
	showImageLightbox(current + offset);
};

elements.imageLightboxClose.addEventListener('click', () => elements.imageLightbox.close());
elements.imageLightboxPrevious.addEventListener('click', () => stepImageLightbox(-1));
elements.imageLightboxNext.addEventListener('click', () => stepImageLightbox(1));
elements.imageLightbox.addEventListener('keydown', (event) => {
	if (event.key === 'ArrowLeft') stepImageLightbox(-1);
	else if (event.key === 'ArrowRight') stepImageLightbox(1);
});

const saveDraftWithFeedback = async () => {
	if (activeOperation) { showToast('当前操作仍在进行，请稍候。'); return; }
	// 保存按钮和快捷键共用这个入口。无改动时不要重写版本或清空本次隐私核对。
	if (state.current?._admin?.hasDraft && !state.isNew && !state.dirty && !state.pendingObjectCategory
		&& !hasPendingImageUploads() && state.writeProtocol === 2 && !pendingWriteReview) {
		if (savePhaseIsProblem()) showToast(describeSaveState(), true);
		else showToast('草稿已保存，没有新的修改。');
		return;
	}
	try { await saveDraft(); }
	catch (error) {
		showToast(operationErrorMessage(error),
			!isOperationCancellation(error));
		setBusy(false);
	}
};

elements.saveDraftButton.addEventListener('click', saveDraftWithFeedback);
elements.dockSaveDraftButton.addEventListener('click', saveDraftWithFeedback);
elements.publishButton.addEventListener('click', publishCurrent);
elements.dockPublishButton.addEventListener('click', publishCurrent);

// Ctrl+S / Cmd+S 保存草稿：与自动保存互为补充，长表单里随手就能存一次。
window.addEventListener('keydown', (event) => {
	if (!(event.ctrlKey || event.metaKey) || event.key !== 's' || event.shiftKey || event.altKey) return;
	if (batchDialog.open) { event.preventDefault(); return; }
	if (state.workspaceMode !== 'records' || state.recordViewMode !== 'editor' || !state.current || isWithdrawn()) return;
	event.preventDefault();
	if (state.activeTab === 'translation') { void saveEnglishTranslation(); return; }
	if (!elements.saveDraftButton.hidden && !elements.saveDraftButton.disabled) saveDraftWithFeedback();
});
elements.busyCancelButton.addEventListener('click', cancelActiveOperation);
elements.lifecycleButton.addEventListener('click', () => {
	if (isWithdrawn()) restoreWithdrawnCurrent();
	else openWithdrawalDialog();
});
elements.confirmWithdrawButton.addEventListener('click', withdrawCurrent);
elements.withdrawDialog.addEventListener('close', () => {
	elements.withdrawReason.value = '';
	elements.withdrawConfirmation.checked = false;
});

window.addEventListener('beforeunload', (event) => {
	if (!hasUnsavedChanges() && !batchEntry?.hasPending()) return;
	event.preventDefault();
	event.returnValue = '';
});

// —— 第三阶段：浏览器返回键、输入法、前后台与网络状态 ——
// 返回键纳入与页面内返回相同的未保存处理；布防一条历史记录，popstate 时先确认再离开。
let returnGuardArmed = false;
function armReturnGuard() {
	if (returnGuardArmed) return;
	returnGuardArmed = true;
	history.pushState({ ljmReturnGuard: true }, '');
}
window.addEventListener('popstate', () => {
	if (!returnGuardArmed) return;
	if (batchDialog.open) {
		history.pushState({ ljmReturnGuard: true }, '');
		if (!elements.confirmDialog.open) document.querySelector('#batch-close').click();
		return;
	}
	if (!hasUnsavedChanges() || state.workspaceMode !== 'records' || state.recordViewMode !== 'editor') {
		returnGuardArmed = false;
		history.back();
		return;
	}
	// 先重新布防拦住这次返回，再按用户选择决定是否真正离开。
	history.pushState({ ljmReturnGuard: true }, '');
	void (async () => {
		if (await resolveUnsavedBeforeLeave('检测到浏览器返回。当前修改可以先保存为草稿再离开。')) {
			returnGuardArmed = false;
			history.go(-2);
		}
	})();
});

// 中文输入法组词期间不触发自动保存，组词结束再按空闲节奏安排。
elements.editorSurface.addEventListener('compositionstart', () => {
	state.composing = true;
});
elements.editorSurface.addEventListener('compositionend', () => {
	state.composing = false;
	noteRecordEdit();
	scheduleAutoSaveDraft();
});

// 切后台尽力保存轻量文字草稿（不启动图片上传或发布）；回前台先核对再继续。
document.addEventListener('visibilitychange', () => {
	if (document.visibilityState === 'hidden') {
		if (state.workspaceMode === 'records' && state.recordViewMode === 'editor' && state.dirty && state.current
			&& !isWithdrawn() && !state.pendingObjectCategory && !state.composing && !activeOperation
			&& !hasPendingImageUploads() && !pendingWriteReview
			&& !elements.confirmDialog.open && !elements.withdrawDialog.open) {
			state.lastAutoSaveAt = Date.now();
			void saveDraft({ reload: false, silent: true, autoSave: true }).catch(() => {});
		}
		return;
	}
	void recheckAfterForeground();
});

// 回到前台或网络恢复：先核对登录、操作结果与服务器版本，再继续保存。
const recheckAfterForeground = async () => {
	if (activeOperation) return false;
	if (pendingWriteReview) {
		showToast('有操作结果尚未核对；请核对后再继续保存。', true);
		return false;
	}
	if (!state.current) return false;
	const record = state.current, revision = expectedRecordRevision();
	try {
		const route = state.isNew ? `/api/operations/${state.saveOperationId ||= crypto.randomUUID()}` : `/api/record-version/${encodeURIComponent(record.core.item_id)}`;
		const response = await fetch(route, { cache: 'no-store' });
		const data = await readApiJson(response);
		if ([401, 403].includes(response.status)) { setSavePhase('auth'); return false; }
		if (!response.ok || record !== state.current || activeOperation) return false;
		if (!state.isNew && data.revision !== revision) {
			if (hasUnsavedChanges()) setSavePhase('conflict');
			else await loadBootstrap(state.activeId, { keepSelectedRecord: true });
			return false;
		}
		if (state.savePhase === 'auth' || state.savePhase === 'offline') {
			setSavePhase('');
			showToast('已核对当前档案版本，可以继续编辑。');
		}
		return true;
	} catch (error) {
		if (error.code === 'AUTH_EXPIRED') setSavePhase('auth');
		// 核对失败时保持当前提示，不假定成功也不反复请求。
		return false;
	}
};

window.addEventListener('offline', () => {
	if (hasUnsavedChanges() && (state.dirty || state.translation.dirty)) setSavePhase('offline');
});
window.addEventListener('online', () => {
	if (state.savePhase !== 'offline') return;
	showToast('网络已恢复，正在核对档案状态…');
	void recheckAfterForeground().then(verified => {
		if (verified && state.dirty) scheduleAutoSaveDraft();
	});
});

// 登录失效时的明确入口：同一浏览器另开登录页，原编辑页保留，返回后先核对再保存。
elements.reloginButton.addEventListener('click', () => {
	window.open(window.location.href, '_blank', 'noopener');
});

// “结果未知”的核对入口：查询服务器操作收据。已成功则解除阻塞并提示以服务器草稿为准；
// 未开始（请求没到达服务器）则解除阻塞允许直接重试；进行中或待核对则维持停止。
elements.reviewButton.addEventListener('click', async () => {
	if (!pendingWriteReview) return;
	const button = elements.reviewButton;
	button.disabled = true;
	button.textContent = '正在核对保存结果…';
	try {
		const response = await fetch(`/api/operations/${pendingWriteReview.operationId}`, { cache: 'no-store' });
		const data = await readApiJson(response);
		if (!response.ok) throw Object.assign(new Error(data.error ?? '核对失败。'), { code: [401, 403].includes(response.status) ? 'AUTH_EXPIRED' : data.code });
		const operations = data.operations ?? [];
		const mainStep = operations.find(entry => entry.stepId === pendingWriteReview.stepId);
		if (!mainStep || ['queued', 'running'].includes(mainStep.status)) {
			showToast('服务器仍在处理或尚未收到这项操作；请稍候再核对。', true);
			return;
		}
		if (mainStep.status === 'succeeded') {
			const pending = pendingWriteReview;
			const itemId = mainStep.result?.itemId;
			if (mainStep.kind === 'publish' && itemIdPattern.test(itemId ?? '') && itemId === pending.payload.itemId) {
				const currentResponse = await fetch(`/api/record-version/${itemId}`, { cache: 'no-store' });
				const current = await readApiJson(currentResponse);
				if (!currentResponse.ok || current.revision !== mainStep.result.revision) {
					setSavePhase('conflict'); throw new Error('发布已完成，但随后又有新版本；请保留输入并核对最新档案。');
				}
				if (pending.recovery?.recordAtStart !== state.current) throw new Error('请回到原档案核对发布结果。');
				state.publicationReview = null;
				state.publicationResult = { itemId, message: '已通过服务器收据核对：这次发布已完成。' };
				pendingWriteReview = null;
				if (!hasUnsavedChanges()) await loadBootstrap(itemId, { keepSelectedRecord: true });
				else state.current._admin = { ...(state.current._admin ?? {}), revision: current.revision, hasDraft: false, hasOfficial: true, officialRecordStatus: 'ACT' };
				setSavePhase(state.dirty ? '' : 'saved', '发布结果已核对'); renderEditor();
				showToast('已确认发布成功，没有重新执行发布。'); return;
			}
			if (mainStep.kind !== 'save-draft' || !itemIdPattern.test(itemId ?? '')) {
				// 发布等结果需要核对当前公开版本；不拿其他步骤的收据解除保存限制。
				setSavePhase('unknown');
				showToast('服务器确认该操作已完成，请重新打开档案核对最新状态；当前输入仍保留。');
				return;
			}
			const resultResponse = await fetch(`/api/save-result/${itemId}`, { cache: 'no-store' });
			const result = await readApiJson(resultResponse);
			if (!resultResponse.ok || !result.draft) throw new Error('未读到对应草稿，请保留页面继续核对。');
			if (pending.recovery?.recordAtStart !== state.current) throw new Error('当前已切换档案，请在原档案核对该操作。');
			// 先补回已分配的永久编号，任何后续请求都不能再次以“新建”提交。
			state.current.core.item_id = itemId; state.activeId = itemId; state.isNew = false;
			if (result.revision !== mainStep.result.revision) {
				setSavePhase('conflict');
				throw new Error('成功后服务器又有新版本，请先对照，当前输入不会覆盖后来的修改。');
			}
			if (state.editSequence === pending.recovery.snapshotSequence) {
				state.current = result.draft.record;
			state.current._admin = { ...(pending.recovery.recordAtStart._admin ?? {}), revision: result.revision, hasDraft: true, savedAt: result.draft.saved_at };
				state.images = recordImages(state.current);
				state.dirty = false;
			} else {
				state.current._admin = { ...(state.current._admin ?? {}), revision: result.revision, hasDraft: true, savedAt: result.draft.saved_at };
				acknowledgeHomepageCoverSave(pending.recovery.snapshotImages, result.draft.record);
				for (const [index, sent] of (pending.payload.images ?? []).entries()) {
					if (sent.kind !== 'staged') continue;
					const id = pending.recovery.snapshotImages[index]?.id;
					const live = state.images.find(image => image.id === id);
					const filename = result.draft.record.core.publication_file_path[index]?.split('/').pop();
					if (live && filename) Object.assign(live, { kind: 'existing', filename, file: undefined, upload: { state: 'saved' }, previewUrl: `/api/image/${itemId}/${filename}?variant=preview` });
				}
				state.dirty = true;
			}
			pendingWriteReview = null;
			setSavePhase(state.dirty ? '' : 'saved', autoSaveTimeLabel());
			renderEditor();
			showToast(state.dirty ? '已核对上次保存；之后输入的内容仍待保存，永久编号保持不变。' : '已核对服务器草稿，本次保存成功。');
			return;
		}
		if (mainStep.status === 'needs_review') {
			showToast('这项操作的结果待人工核对；写入保持停止。', true);
			return;
		}
		// failed / cancelled：请求已到服务器但没有写入，解除阻塞后可直接重试保存。
		pendingWriteReview = null;
		setSavePhase('failed', '上次保存在服务器未完成');
		showToast('服务器确认这次保存未完成；修改仍保留在本页，可以直接重试保存。');
	} catch (error) {
		if (error.code === 'AUTH_EXPIRED') setSavePhase('auth');
		showToast(`尚未核对到结果：${error.message}`, true);
	} finally {
		button.disabled = false;
		button.textContent = '核对保存结果';
	}
});

const requestedItem = new URLSearchParams(window.location.search).get('item');
loadBootstrap(itemIdPattern.test(requestedItem ?? '') ? requestedItem : undefined).catch((error) => {
	console.error(error);
	elements.recordCount.textContent = '读取失败';
	elements.editorSurface.innerHTML = `<div class="empty-state">${escapeHtml(error.message || '暂时无法读取档案，请刷新页面后重试。')}</div>`;
});

// 切换译文使用独立状态对象；旧请求不能覆盖新语言的草稿。
elements.editorSurface.addEventListener('change',async event=>{
 const control=event.target;
 if(!control.matches('[data-translation-locale]'))return;
 const locale=control.value,previous=state.translation;
 if(!['en','th','ja','ko','zh-Hant'].includes(locale)||locale===previous.locale)return;
 if(previous.dirty&&!await confirmUnsavedChanges('切换语言会放弃尚未保存的译文修改，确定切换吗？')){control.value=previous.locale;return;}
 state.translation={...previous,locale,previewLocale:locale,data:null,draft:null,dirty:false,loading:false,error:'',confirmed:new Set()};
 renderEditor();updateHeader();
});
