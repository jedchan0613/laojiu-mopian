import { clientText as ct, clientPath } from '../i18n/client';
// 主导航的登录入口：默认显示「登录」，确认已登录后切换为「我的」。
// 请求在页面加载完成后再发出，不阻塞首屏；失败时保持默认入口，不做任何猜测。

const link = document.querySelector<HTMLAnchorElement>('[data-account-nav]');

if (link) {
	const guestLabel = link.textContent;
	let version = 0;
	const sync = async () => {
		const request = ++version;
		try {
			const response = await fetch('/api/account/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
			if (!response.ok) return;
			const payload = await response.json();
			if (request !== version || !payload?.user) return;
			link.textContent = ct('我的');
			link.setAttribute('href', clientPath('/me/contributions/'));
		} catch {
			// 账户服务未启动或离线时保持「登录」入口，访客仍可正常浏览公开页面。
		}
	};
	if (document.readyState === 'complete') void sync();
	else window.addEventListener('load', () => void sync(), { once: true });
	// 浏览器后退可能恢复登录前或退出前的旧页面，重新向服务器核对当前状态。
	window.addEventListener?.('pageshow', event => {
		if (!event.persisted) return;
		link.textContent = guestLabel;
		link.setAttribute('href', clientPath('/login/'));
		void sync();
	});
}

export {};
