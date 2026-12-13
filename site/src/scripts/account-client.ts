import { clientText as ct, clientLocale, clientError } from '../i18n/client';
// 账户页面共享的请求封装。
// 统一携带账户请求标记（服务端会校验来源与标记，防止其他网页代为提交），
// 统一把后端返回的中文提示转成可直接展示的错误信息。

export type AccountResponse = Record<string, any>;

export const accountFetch = async (path: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<AccountResponse> => {
	const headers: Record<string, string> = { 'X-LJM-Account-Request': '1', 'X-LJM-Language': clientLocale() };
	const multipart=options.body instanceof FormData;
	if (options.body !== undefined&&!multipart) headers['Content-Type'] = 'application/json';
	let response: Response;
	try {
		response = await fetch(path, {
			method: options.method ?? 'GET',
			credentials: 'same-origin',
			signal: options.signal ?? (!options.method || options.method === 'GET' ? AbortSignal.timeout(15000) : undefined),
			headers,
			body: options.body === undefined ? undefined : multipart ? options.body as FormData : JSON.stringify(options.body),
		});
	} catch {
		throw new Error(ct('网络连接失败，请检查网络后重试；已填写的内容不会自动丢失。'));
	}
	const payload = await response.json().catch(() => null);
	if (!response.ok) {
		const error = new Error(typeof payload?.error === 'string' && payload.error ? clientError(payload.error) : ct('暂时无法完成操作，请稍后再试。'));
		(error as Error & { status?: number }).status = response.status;
		throw error;
	}
	if (!payload || typeof payload !== 'object') throw new Error(ct('暂时无法完成操作，请稍后再试。'));
	return payload;
};

export function showAccountLoadError(message: string) {
	const panel = document.querySelector<HTMLElement>('#account-load-error');
	if (!panel) return;
	setStatus(panel.querySelector('[role="alert"]'), message, 'error');
	panel.querySelector('button')!.onclick = () => window.location.reload();
	panel.hidden = false;
}

export const setStatus = (element: Element | null, message: string, tone: 'info' | 'ok' | 'error' = 'info') => {
	if (!element) return;
	element.textContent = tone === 'error' ? clientError(message) : ct(message);
	if (tone === 'info') element.removeAttribute('data-tone');
	else element.setAttribute('data-tone', tone);
};

export const toggle = (element: Element | null, visible: boolean) => {
	if (element instanceof HTMLElement) element.hidden = !visible;
};

export const formatDate = (value: string) => {
	if (!value) return '';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return value;
	return new Intl.DateTimeFormat(clientLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};
