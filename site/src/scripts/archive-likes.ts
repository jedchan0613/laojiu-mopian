import { clientText as ct, clientLocale } from '../i18n/client';
type LikeState = {
	count: number;
	liked: boolean;
};

type LikeButton = HTMLButtonElement & {
	dataset: DOMStringMap & { itemId?: string };
};

const buttons = [...document.querySelectorAll<LikeButton>('[data-archive-like]')];
const numberFormatter = new Intl.NumberFormat(clientLocale());
const maxItemsPerRequest = 20;
const states = new Map<string, LikeState>();
const loadingItems = new Set<string>();
// 记录单条数据异常的档案：只让这一件的按钮显示“暂不可用”，不再拖垮整批，也不再反复重试。
const brokenItems = new Set<string>();

// 目录没有逐件点赞按钮。仅在访客选择“最多点赞”时加载排序所需的计数。
export function loadArchiveLikeCounts() {
	const itemIds = [...document.querySelectorAll<HTMLElement>('[data-archive-id]')]
		.map((element) => element.dataset.archiveId)
		.filter((itemId): itemId is string => Boolean(itemId));
	return loadItemStates(itemIds);
}

function buttonsFor(itemId: string) {
	return buttons.filter((button) => button.dataset.itemId === itemId);
}

function renderButton(button: LikeButton, state: LikeState) {
	const label = button.querySelector<HTMLElement>('[data-like-label]');
	const count = button.querySelector<HTMLElement>('[data-like-count]');
	button.hidden = false;
	button.disabled = state.liked;
	button.setAttribute('aria-pressed', String(state.liked));
	button.title = state.liked ? ct('这个访问地址已经赞过这件档案') : ct('为这件档案点赞');
	if (label) label.textContent = state.liked ? ct('已赞') : ct('点赞');
	if (count) count.textContent = numberFormatter.format(state.count);
}

function setState(itemId: string, state: LikeState) {
	states.set(itemId, state);
	for (const button of buttonsFor(itemId)) renderButton(button, state);
	// 通知同页的其他功能（如档案列表的“最多点赞”排序）刷新计数。
	document.dispatchEvent(new CustomEvent('archive-likes-updated', {
		detail: { itemId, count: state.count, liked: state.liked },
	}));
}

function markItemUnavailable(itemId: string, message = ct('这件档案的点赞暂时不可用')) {
	brokenItems.add(itemId);
	for (const button of buttonsFor(itemId)) {
		const label = button.querySelector<HTMLElement>('[data-like-label]');
		const count = button.querySelector<HTMLElement>('[data-like-count]');
		button.hidden = false;
		button.disabled = true;
		button.title = message;
		if (label) label.textContent = ct('暂不可用');
		if (count) count.textContent = '';
	}
}

function setUnavailable(message = ct('点赞服务暂时不可用')) {
	for (const button of buttons) {
		const label = button.querySelector<HTMLElement>('[data-like-label]');
		const count = button.querySelector<HTMLElement>('[data-like-count]');
		button.disabled = true;
		button.hidden = true;
		button.title = message;
		if (label) label.textContent = ct('暂不可用');
		if (count) count.textContent = '';
	}
	document.dispatchEvent(new CustomEvent('archive-likes-unavailable'));
}

async function requestJson(url: string, init?: RequestInit) {
	const response = await fetch(url, {
		...init,
		headers: { Accept: 'application/json', ...init?.headers },
	});
	if (!response.ok) throw new Error(ct("点赞接口返回 {0}", {"0": (response.status)}));
	return response.json();
}

async function loadItemStates(itemIds: string[]) {
	const pendingItemIds = [...new Set(itemIds)]
		.filter((itemId) => itemId && !states.has(itemId) && !loadingItems.has(itemId) && !brokenItems.has(itemId));
	if (pendingItemIds.length === 0) return true;
	for (const itemId of pendingItemIds) loadingItems.add(itemId);
	try {
		for (let index = 0; index < pendingItemIds.length; index += maxItemsPerRequest) {
			const batch = pendingItemIds.slice(index, index + maxItemsPerRequest);
			const payload = await requestJson(`/api/likes?items=${encodeURIComponent(batch.join(','))}`, {
				signal: AbortSignal.timeout(15000),
			}) as {
				items?: Record<string, LikeState>;
			};
			for (const itemId of batch) {
				const state = payload.items?.[itemId];
				if (!state || !Number.isInteger(state.count) || state.count < 0 || typeof state.liked !== 'boolean') {
					markItemUnavailable(itemId);
					continue;
				}
				setState(itemId, state);
			}
		}
		return true;
	} catch {
		setUnavailable();
		return false;
	} finally {
		for (const itemId of pendingItemIds) loadingItems.delete(itemId);
	}
}

function initializeLikes() {
	if (!buttons.length) return;

	for (const button of buttons) {
		button.addEventListener('archive-like-target-change', () => {
			const itemId = button.dataset.itemId;
			const state = itemId ? states.get(itemId) : undefined;
			if (state) {
				renderButton(button, state);
				return;
			}
			if (itemId && brokenItems.has(itemId)) {
				markItemUnavailable(itemId);
				return;
			}
			button.hidden = true;
			button.disabled = true;
			if (itemId) void loadItemStates([itemId]);
		});
		button.addEventListener('click', async () => {
			const itemId = button.dataset.itemId;
			if (!itemId || button.getAttribute('aria-pressed') === 'true') return;
			for (const matchingButton of buttonsFor(itemId)) matchingButton.disabled = true;
			try {
				const result = await requestJson(`/api/likes/${encodeURIComponent(itemId)}`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: '{}',
				}) as LikeState;
				if (!Number.isInteger(result.count) || result.count < 0 || result.liked !== true) {
					throw new Error(ct('点赞接口数据格式不正确'));
				}
				setState(itemId, result);
			} catch {
				for (const matchingButton of buttonsFor(itemId)) {
					const label = matchingButton.querySelector<HTMLElement>('[data-like-label]');
					matchingButton.disabled = false;
					matchingButton.title = ct('点赞没有成功，请稍后再试');
					if (label) label.textContent = ct('重试');
				}
			}
		});
	}

	const loadInitialStates = () => {
		const itemIds = buttons.map(button => button.dataset.itemId).filter((id): id is string => Boolean(id));
		void loadItemStates(itemIds);
	};
	if (document.readyState === 'complete') window.setTimeout(loadInitialStates, 0);
	else window.addEventListener('load', loadInitialStates, { once: true });
}

initializeLikes();
