import { clientText as ct, clientPath, clientError } from '../i18n/client';
// 登录 / 开通页面交互：请求验证码 → 校验 → 首次开通或直接登录。
// 所有判断以服务端返回为准；页面只负责展示状态，不自行推断邮箱是否已注册。

import { accountFetch, setStatus, toggle } from './account-client';

const form = document.querySelector<HTMLFormElement>('#login-form');
const emailInput = document.querySelector<HTMLInputElement>('#login-email');
const codeStep = document.querySelector<HTMLElement>('#login-code-step');
const codeInput = document.querySelector<HTMLInputElement>('#login-code');
const requestButton = document.querySelector<HTMLButtonElement>('#login-request');
const verifyButton = document.querySelector<HTMLButtonElement>('#login-verify');
const resendButton = document.querySelector<HTMLButtonElement>('#login-resend');
const onboarding = document.querySelector<HTMLElement>('#login-onboarding');
const nicknameInput = document.querySelector<HTMLInputElement>('#login-nickname');
const agreementInput = document.querySelector<HTMLInputElement>('#login-agreement');
const completeButton = document.querySelector<HTMLButtonElement>('#login-complete');
const serviceNote = document.querySelector('#login-service');
const status = document.querySelector('#login-status');

const nextPath = (() => {
	const requested = new URLSearchParams(window.location.search).get('next') ?? '';
	// 浏览器会把 /\example.com 解释成外站地址；必须用 URL 的实际来源再次确认。
	if (requested.startsWith('/') && !requested.startsWith('//') && !requested.includes('\\')) {
		try {
			const target = new URL(requested, window.location.origin);
			if (target.origin === window.location.origin && !target.pathname.startsWith('//')) {
				return clientPath(`${target.pathname}${target.search}${target.hash}`);
			}
		} catch { /* 无效地址回到用户中心。 */ }
	}
	return clientPath('/me/contributions/');
})();

let ticket = '';
let onboardingTicket = '';
let agreementVersion = '';
let registrationOpen = true;
let timer = 0;

const busy = (button: HTMLButtonElement | null, value: boolean, label?: string) => {
	if (!button) return;
	button.disabled = value;
	if (label) button.textContent = label;
};

const startCountdown = (seconds: number) => {
	const end = Date.now() + seconds * 1000;
	window.clearInterval(timer);
	const tick = () => {
		if (!resendButton) return;
		const countdown = Math.ceil((end - Date.now()) / 1000);
		if (countdown <= 0) {
			window.clearInterval(timer);
			resendButton.disabled = false;
			resendButton.textContent = ct('重新发送');
			return;
		}
		resendButton.disabled = true;
		resendButton.textContent = ct("重新发送（{0}）", {"0": (countdown)});
	};
	tick();
	timer = window.setInterval(tick, 1000);
};

const requestCode = async () => {
	if (!requestButton || requestButton.disabled || verifyButton?.disabled || (ticket && resendButton?.disabled)) return;
	const email = emailInput?.value.trim() ?? '';
	if (!email) {
		setStatus(status, ct('请先填写邮箱。'), 'error');
		emailInput?.focus();
		return;
	}
	busy(requestButton, true, ct('正在发送…'));
	busy(resendButton, true, ct('正在发送…'));
	busy(verifyButton, true);
	if (emailInput) emailInput.readOnly = true;
	setStatus(status, ct('正在发送验证码，请稍候…'));
	try {
		const result = await accountFetch('/api/account/code', { method: 'POST', body: { email } });
		if (!result.ticket) throw new Error(ct('暂时无法发送验证码。'));
		ticket = result.ticket;
		if (codeInput) codeInput.value = '';
		toggle(document.querySelector('#login-request-step'), false);
		toggle(codeStep, true);
		setStatus(status, ct("验证码已发送到 {0}。如果没有收到，请查看垃圾邮件。", {"0": (email)}), 'ok');
		startCountdown(Number(result.retry_after ?? 60));
		codeInput?.focus();
	} catch (error) {
		busy(resendButton, false, ct('重新发送'));
		setStatus(status, error instanceof Error ? clientError(error.message) : ct('暂时无法发送验证码。'), 'error');
	} finally {
		if (emailInput) emailInput.readOnly = false;
		busy(verifyButton, false);
		busy(requestButton, false, ct('获取验证码'));
	}
};

const verifyCode = async () => {
	if (!ticket || verifyButton?.disabled) return;
	const code = codeInput?.value.trim() ?? '';
	if (!/^[0-9]{6}$/.test(code)) {
		setStatus(status, ct('请输入邮件中收到的 6 位数字验证码。'), 'error');
		codeInput?.focus();
		return;
	}
	busy(verifyButton, true, ct('正在验证…'));
	if (emailInput) emailInput.readOnly = true;
	if (codeInput) codeInput.readOnly = true;
	setStatus(status, ct('正在验证…'));
	try {
		const result = await accountFetch('/api/account/verify', {
			method: 'POST',
			body: { email: emailInput?.value.trim() ?? '', ticket, code },
		});
		if (result.state === 'signed_in') {
			setStatus(status, ct('登录成功，正在进入用户中心…'), 'ok');
			window.location.assign(nextPath);
			return;
		}
		if (result.state !== 'onboarding' || !result.onboarding_ticket) throw new Error(ct('验证没有通过。'));
		if (!registrationOpen) {
			setStatus(status, ct('邮箱已验证，但新账号开通暂时关闭。已有账号仍可登录。'), 'error');
			return;
		}
		onboardingTicket = result.onboarding_ticket;
		ticket = '';
		toggle(codeStep, false);
		toggle(onboarding, true);
		window.clearInterval(timer);
		setStatus(status, ct('验证通过。这是第一次使用，请阅读说明并完成开通。'), 'ok');
		nicknameInput?.focus();
	} catch (error) {
		setStatus(status, error instanceof Error ? clientError(error.message) : ct('验证没有通过。'), 'error');
	} finally {
		if (emailInput) emailInput.readOnly = false;
		if (codeInput) codeInput.readOnly = false;
		busy(verifyButton, false, ct('验证并继续'));
	}
};

const completeOnboarding = async () => {
	if (!onboardingTicket || completeButton?.disabled) return;
	if (!agreementInput?.checked) {
		setStatus(status, ct('请先阅读并主动勾选同意，才能完成开通。'), 'error');
		agreementInput?.focus();
		return;
	}
	if (!agreementVersion) {
		setStatus(status, ct('页面信息已过期，请重新获取验证码。'), 'error');
		return;
	}
	busy(completeButton, true, ct('正在开通…'));
	if (emailInput) emailInput.readOnly = true;
	setStatus(status, ct('正在开通账号…'));
	try {
		await accountFetch('/api/account/onboarding', {
			method: 'POST',
			body: {
				onboarding_ticket: onboardingTicket,
				agreement_version: agreementVersion,
				agreed: true,
				nickname: nicknameInput?.value.trim() ?? '',
			},
		});
		setStatus(status, ct('账号已开通，正在进入用户中心…'), 'ok');
		window.location.assign(nextPath);
	} catch (error) {
		setStatus(status, error instanceof Error ? clientError(error.message) : ct('开通没有完成。'), 'error');
	} finally {
		if (emailInput) emailInput.readOnly = false;
		busy(completeButton, false, ct('完成开通'));
	}
};

const loadConfiguration = async () => {
	try {
		const config = await accountFetch('/api/account/config');
		agreementVersion = String(config.agreement_version ?? '');
		registrationOpen = config.registration_open !== false;
		if (!config.available) {
			serviceNote?.setAttribute('data-unavailable', '1');
			setStatus(serviceNote, ct('登录服务暂时不可用：邮件通道尚未配置完成。你仍然可以浏览公开档案，稍后再试。'), 'error');
			busy(requestButton, true, ct('暂时不可用'));
			return;
		}
		busy(requestButton, false, ct('获取验证码'));
		setStatus(serviceNote, registrationOpen ? '' : ct('已有账号可以登录；新账号开通暂时关闭。'));
	} catch {
		setStatus(serviceNote, ct('无法连接登录服务，请稍后再试。'), 'error');
		busy(requestButton, true, ct('暂时不可用'));
	}
};

form?.addEventListener('submit', (event) => {
	event.preventDefault();
	if (onboardingTicket) void completeOnboarding();
	else if (ticket) void verifyCode();
	else void requestCode();
});
verifyButton?.addEventListener('click', () => void verifyCode());
resendButton?.addEventListener('click', () => void requestCode());
completeButton?.addEventListener('click', () => void completeOnboarding());
codeInput?.addEventListener('keydown', (event) => {
	if (event.key === 'Enter') {
		event.preventDefault();
		void verifyCode();
	}
});
emailInput?.addEventListener('input', () => {
	// 验证结果、昵称和同意选择仅属于刚才核对过的邮箱。
	if (!ticket && !onboardingTicket) return;
	toggle(codeStep, false);
	toggle(onboarding, false);
	toggle(document.querySelector('#login-request-step'), true);
	if (codeInput) codeInput.value = '';
	if (nicknameInput) nicknameInput.value = '';
	if (agreementInput) agreementInput.checked = false;
	setStatus(status, '');
	window.clearInterval(timer);
	busy(resendButton, false, ct('重新发送'));
	ticket = '';
	onboardingTicket = '';
});

void loadConfiguration();

export {};
