import { clientText as ct, clientLocale, clientPath, clientError } from '../i18n/client';
// 我的投稿：列出本人投稿、显示用户可见状态与当前最需要完成的一项操作，并支持关联旧投稿。
// 「已公开」不自行维护，而是用公开档案数据里的编号集合判断。

import { accountFetch, setStatus, showAccountLoadError, toggle } from './account-client';

interface SubmissionSummary {
	id: string;
	revision: number;
	title: string;
	category: string;
	status: string;
	status_label: string;
	created_at: string;
	updated_at: string;
	image_count: number;
	linked_item_id: string | null;
	withdrawal_requested: boolean;
	change_request: { kind: string; status: string } | null;
	public_message: string;
	submission_kind?: 'manual';
	manual_draft_reason?: string;
	source_format?: 'images'|'pdf';
	pdf_saved?: boolean;
	pdf_preview_pages?: number;
	pdf_preview_current?: boolean;
}

const loading = document.querySelector('#contributions-loading');
const unauthenticated = document.querySelector('#contributions-unauth');
const content = document.querySelector('#contributions-content');
const list = document.querySelector('#contributions-list');
const empty = document.querySelector('#contributions-empty');
const summary = document.querySelector('#contributions-summary');
const quota = document.querySelector('#contributions-quota');
const status = document.querySelector('#contributions-status');

// 需要投稿人动手的状态：这些数量会显示在标题位置。
const actionable = new Set(['draft', 'needs_info', 'declined']);

const visibleState = (item: SubmissionSummary, publishedIds: Set<string>, publicListAvailable: boolean) => {
	if (item.change_request?.kind === 'remove') {
		const labels: Record<string, string> = { received: ct('撤下申请已收到'), processing: ct('撤下处理中'), done: ct('撤下申请已处理'), rejected: ct('撤下申请未通过') };
		return { label: labels[item.change_request.status] ?? ct('撤下申请'), alert: item.change_request.status !== 'done' };
	}
	if (item.withdrawal_requested) return { label: ct('停止处理申请已收到'), alert: true };
	if (item.change_request) {
		const labels: Record<string, string> = { received: ct('修改申请已收到'), processing: ct('修改处理中'), done: ct('修改申请已处理'), rejected: ct('修改申请未通过') };
		return { label: labels[item.change_request.status] ?? ct('修改申请'), alert: ['received', 'processing'].includes(item.change_request.status) };
	}
	if (item.linked_item_id && !publicListAvailable) return { label: ct('公开状态暂不可核对'), alert: true };
	if (item.linked_item_id && publishedIds.has(item.linked_item_id)) return { label: ct('已公开'), alert: false };
	return { label: ct(item.status_label), alert: actionable.has(item.status) };
};

// 每张卡片只给一个当前最需要的操作，避免堆满按钮。
const primaryAction = (item: SubmissionSummary) => {
	if (item.submission_kind === 'manual') return { label: item.status==='draft'?(item.manual_draft_reason==='supplement'?'继续补充':'继续编辑'):item.status==='needs_info'?'查看补充要求':'查看投稿进度', href: `/manuals/contribute/?id=${encodeURIComponent(item.id)}` };
	if (item.status === 'draft') return { label: ct('继续编辑'), href: clientPath(`/me/contribution/?id=${item.id}`) };
	if (item.status === 'needs_info') return { label: ct('查看补充要求'), href: clientPath(`/me/contribution/?id=${item.id}`) };
	if (item.change_request || item.withdrawal_requested) return { label: ct('查看处理情况'), href: clientPath(`/me/contribution/?id=${item.id}`) };
	return { label: ct('查看详情'), href: clientPath(`/me/contribution/?id=${item.id}`) };
};

const card = (item: SubmissionSummary, publishedIds: Set<string>, publicListAvailable: boolean) => {
	const state = visibleState(item, publishedIds, publicListAvailable);
	const node = document.createElement('li');
	node.className = 'account-card';

	const placeholder = document.createElement('span');
	placeholder.className = 'account-card-placeholder';
	placeholder.textContent = item.submission_kind === 'manual' ? item.source_format==='pdf'?`说明书PDF · ${item.pdf_preview_pages?item.pdf_preview_pages+'页'+(item.pdf_preview_current?'私密预览':'旧版预览'):item.pdf_saved?'已私密保存，待生成':'待上传'}`:`说明书${item.status==='draft'?'草稿':'投稿'} · ${item.image_count} 页` : ct("{0} 张图片", {"0": (item.image_count)});
	node.append(placeholder);

	const pill = document.createElement('span');
	pill.className = 'account-card-state';
	if (state.alert) pill.dataset.alert = '1';
	pill.textContent = state.label;
	node.append(pill);

	const title = document.createElement('h3');
	title.textContent = item.title || ct('（未命名草稿）');
	node.append(title);

	const meta = document.createElement('p');
	meta.textContent = [item.submission_kind === 'manual' ? '说明书' : ct(item.category) || ct('未选分类'), ct("最近更新 {0}", {"0": (new Date(item.updated_at).toLocaleDateString(clientLocale()))})].join(' · ');
	node.append(meta);

	if (item.public_message) {
		const message = document.createElement('p');
		message.className = 'account-hint';
		message.textContent = ct("站主说明：{0}", {"0": (item.public_message)});
		node.append(message);
	}

	const actions = document.createElement('div');
	actions.className = 'account-card-actions';
	const action = primaryAction(item);
	const link = document.createElement('a');
	link.className = 'ui-text-link';
	link.href = action.href;
	link.textContent = action.label;
	actions.append(link);
	if (item.linked_item_id && publishedIds.has(item.linked_item_id)) {
		const publicLink = document.createElement('a');
		publicLink.className = 'ui-text-link';
		publicLink.href = clientPath(`/archive/${item.linked_item_id}/`);
		publicLink.textContent = ct('打开公开页面');
		actions.append(publicLink);
	}
	node.append(actions);
	return node;
};

const load = async () => {
	try {
		const result = await accountFetch('/api/account/submissions');
		const items = (result.items ?? []) as SubmissionSummary[];
		const publicRecords = items.some(item => item.linked_item_id)
			? await fetch(clientPath('/records.json'), { signal: AbortSignal.timeout(15000) })
				.then(response => response.ok ? response.json() : null)
				.catch(() => null)
			: null;
		const available = Array.isArray(publicRecords?.records);
		const publishedIds = new Set<string>(available ? publicRecords.records.map((record: { id: string }) => record.id) : []);
		toggle(loading, false);
		toggle(content, true);
		const pending = items.filter((item) => actionable.has(item.status) || item.withdrawal_requested).length;
		if (summary) summary.textContent = pending ? ct("有 {0} 件需要你处理", {"0": (pending)}) : ct('目前没有待你处理的事项。');
		if (quota && result.quota) quota.textContent = ct("今日还可提交 {0} 件 · 草稿还能保存 {1} 件 · 私密空间剩余约 {2} MB", {"0": (result.quota.submissions_left_today), "1": (result.quota.drafts_left), "2": (Math.floor(result.quota.storage_left_bytes / 1024 / 1024))});
		toggle(empty, items.length === 0);
		list?.replaceChildren(...items.map(item => card(item, publishedIds, available)));
		setStatus(status, '');
	} catch (error) {
		toggle(loading, false);
		if ((error as Error & { status?: number }).status === 401) {
			toggle(content, false);
			toggle(unauthenticated, true);
			return;
		}
		const message = error instanceof Error ? error.message : ct('暂时无法读取投稿。');
		if (content instanceof HTMLElement && !content.hidden) setStatus(status, message, 'error');
		else showAccountLoadError(message);
	}
};

const claimStatus = document.querySelector('#claim-status');
document.querySelector('#claim-submit')?.addEventListener('click', async () => {
	const button = document.querySelector<HTMLButtonElement>('#claim-submit');
	if (!document.querySelector<HTMLInputElement>('#claim-confirm')?.checked) {
		setStatus(claimStatus, ct('请先勾选确认，再提交关联。'), 'error');
		return;
	}
	const id = document.querySelector<HTMLInputElement>('#claim-id')?.value.trim().toUpperCase() ?? '';
	const key = document.querySelector<HTMLInputElement>('#claim-key')?.value.trim() ?? '';
	if (!/^TG-[A-F0-9]{24}$/.test(id) || !/^[a-f0-9]{64}$/.test(key)) {
		setStatus(claimStatus, ct('请填写正确的投稿编号与查询密钥。'), 'error');
		return;
	}
	if (button) button.disabled = true;
	setStatus(claimStatus, ct('正在核对…'));
	try {
		const result = await accountFetch('/api/account/submissions/claim', { method: 'POST', body: { id, key } });
		setStatus(claimStatus, result.repeated ? ct('这份投稿已经关联到当前账号。') : ct('关联成功。以后可以在上方列表里查看它的处理进度。'), 'ok');
		const keyField = document.querySelector<HTMLInputElement>('#claim-key');
		const confirmation = document.querySelector<HTMLInputElement>('#claim-confirm');
		if (keyField) keyField.value = '';
		if (confirmation) confirmation.checked = false;
		await load();
	} catch (error) {
		setStatus(claimStatus, error instanceof Error ? clientError(error.message) : ct('关联没有完成。'), 'error');
	} finally {
		if (button) button.disabled = false;
	}
});

void load();

export {};
