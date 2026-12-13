const MB = 1024 * 1024;
const acceptedTypes = 'image/jpeg,image/png,image/webp';
// 常规发布图片可有正面、背面和 01 至 99 号细节图。
const maxImagesPerItem = 101;
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({
	'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);

function parseCounts(value) {
	const text = value.trim().replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xff10));
	if (!text) return { empty: true, error: '请按题名顺序填写每件的图片张数。' };
	// 保留连续逗号之间的空项，漏填一件不能把后面所有图片前移。
	const parts = text.split(/[,，]/).flatMap(part => part.trim().split(/\s+/));
	const invalid = parts.findIndex(part => !/^\d+$/.test(part) || Number(part) < 1 || Number(part) > maxImagesPerItem);
	if (invalid >= 0) return { error: `请将第 ${invalid + 1} 件张数填为 1 至 ${maxImagesPerItem} 的整数。` };
	const counts = parts.map(Number);
	return { counts, total: counts.reduce((sum, count) => sum + count, 0) };
}

// 排列始终包含未通过的原图位置。只有明确替换、移动、移除才会改变对应关系。
export function mountBatchImages(host, { validateSelectedImage, fileSha256, apiPost, online, onChange }) {
	const isOnline = () => typeof online === 'function' ? online() : online;
	let slots = [];
	let issues = new Map();
	let generation = 0;
	let perItem = 0;
	let variable = null;
	let busy = false;
	let disposed = false;
	host.classList.add('batch-images');
	host.innerHTML = `<div class="bi-controls">
		<label class="bi-picker"><span>选择多张图片</span>
			<input type="file" id="batch-files" accept="${acceptedTypes}" multiple aria-describedby="batch-images-help" />
		</label>
		<label class="bi-group">分组
			<select id="batch-group-size">
				<option value="">请选择每件张数</option><option value="1">一图一件</option>
				<option value="2">每 2 张一件</option><option value="3">每 3 张一件</option>
				<option value="4">每 4 张一件</option><option value="custom">每件相同，自定张数</option>
				<option value="variable">逐件填张数</option>
			</select>
		</label>
		<label class="bi-custom" hidden>每件 <input id="batch-group-custom" type="number" min="1" max="${maxImagesPerItem}" step="1" inputmode="numeric" disabled /> 张</label>
		<label class="bi-counts" hidden>按题名顺序填张数
			<input id="batch-group-counts" type="text" placeholder="2，1，3" autocomplete="off" spellcheck="false" aria-describedby="batch-counts-help" disabled />
			<small id="batch-counts-help">用逗号或空格分隔。例如三封信各有 2、1、3 页，填写 2，1，3。</small>
		</label>
	</div>
	<p id="batch-images-help" class="bi-help">可跳过，只建文字草稿。仅选已筛选、脱敏的 JPG、PNG 或 WebP 发布副本，单张不超过 30 MB${isOnline() ? '，每件不超过 60 MB' : ''}。</p>
	<div class="bi-status" hidden><span role="status"></span>
		<button type="button" data-bi-action="retry" hidden>重新检查</button>
		<button type="button" data-bi-action="clear">清空选图</button>
	</div>
	<ol class="bi-list" aria-label="按当前顺序分组的图片" hidden></ol>`;
	const picker = host.querySelector('#batch-files');
	const size = host.querySelector('#batch-group-size');
	const custom = host.querySelector('#batch-group-custom');
	const customLabel = host.querySelector('.bi-custom');
	const countsInput = host.querySelector('#batch-group-counts');
	const countsLabel = host.querySelector('.bi-counts');
	const status = host.querySelector('.bi-status');
	const summary = host.querySelector('[role="status"]');
	const retry = host.querySelector('[data-bi-action="retry"]');
	const list = host.querySelector('.bi-list');

	// 编辑列表和下方核对表使用同一套页序。超出手填总数的图片只标作未分配。
	function positions() {
		const result = [];
		let row = 0;
		let page = 0;
		for (let index = 0; index < slots.length; index++) {
			const count = variable ? variable.counts?.[row] : perItem;
			if (!count) break;
			result.push({ row, page });
			if (++page === count) { row++; page = 0; }
		}
		return result;
	}

	// 无图时每行都是独立的文字草稿。有图时即使总数不匹配，也完整返回原位预览，调用方须检查 error 和 busy。
	function read(titles = []) {
		const groups = titles.map(() => []);
		if (!slots.length && (!variable || variable.empty)) return { groups, error: '', busy: false };
		if (variable?.error) return { groups, error: variable.error, busy };
		if (!variable && !perItem) return { groups, error: `请先选择每件张数（1 至 ${maxImagesPerItem} 的整数），再核对图片分组。`, busy };
		const placement = positions();
		const unassigned = Math.max(titles.length, variable?.counts.length ?? 0);
		slots.forEach((slot, index) => {
			const row = placement[index]?.row ?? unassigned;
			(groups[row] ??= []).push({ ...slot });
		});
		let error = '';
		if (busy) error = '正在检查图片，请稍候。';
		else if (issues.size) error = `有 ${issues.size} 张图片未通过检查，请在原位替换或移除。`;
		else if (variable && variable.counts.length !== titles.length) {
			error = `题名共 ${titles.length} 行，已填写 ${variable.counts.length} 件张数，请逐行对应。`;
		} else if (variable && slots.length !== variable.total) {
			error = `按填写的张数共需 ${variable.total} 张，当前 ${slots.length} 张。请核对每件张数和选图。`;
		} else if (!variable && slots.length !== titles.length * perItem) {
			error = `${titles.length} 件每件 ${perItem} 张，共需 ${titles.length * perItem} 张，当前 ${slots.length} 张。请核对题名和图片顺序。`;
		} else if (isOnline()) {
			const oversized = groups.findIndex(group => group.reduce((total, image) => total + image.file.size, 0) > 60 * MB);
			if (oversized !== -1) error = `第 ${oversized + 1} 件图片总量超过 60 MB，请替换为更小的发布副本。`;
		}
		return { groups, error, busy };
	}

	function render() {
		list.hidden = status.hidden = !slots.length;
		retry.hidden = busy || !issues.size;
		const groupCount = perItem ? Math.ceil(slots.length / perItem) : 0;
		const grouped = variable ? variable.error || `${variable.counts.length} 件共需 ${variable.total} 张`
			: perItem ? `分为 ${groupCount} 件${slots.length % perItem ? '，末件未齐' : ''}` : '请选择每件张数';
		const check = busy ? '正在检查…' : issues.size ? `${issues.size} 张未通过` : '预检通过，尚未上传';
		summary.textContent = `${slots.length} 张 · ${grouped} · ${check}`;
		const placement = positions();
		list.innerHTML = slots.map(({ id, file, previewUrl }, index) => {
			const place = placement[index];
			const label = place ? `第 ${place.row + 1} 件 · 第 ${place.page + 1} 张`
				: `第 ${index + 1} 张${variable ? ' · 未分配' : ''}`;
			const issue = issues.get(id);
			return `<li data-bi-id="${id}" class="${issue ? 'bi-blocked' : ''}">
				${previewUrl ? `<img src="${escapeHtml(previewUrl)}" alt="" loading="lazy" decoding="async" />` : `<span class="bi-missing">${busy ? '检查中' : '待换'}</span>`}
				<div class="bi-info"><strong>${label}</strong><span>${escapeHtml(file.name)}</span>
				${issue ? `<small>${escapeHtml(issue)}</small>` : ''}</div>
				<div class="bi-actions">
					<button type="button" data-bi-action="up" aria-label="${label}向前移" ${index === 0 ? 'disabled' : ''}>向前</button>
					<button type="button" data-bi-action="down" aria-label="${label}向后移" ${index === slots.length - 1 ? 'disabled' : ''}>向后</button>
					<label class="bi-picker">替换<input type="file" accept="${acceptedTypes}" data-bi-replace aria-label="替换${label}" /></label>
					<button type="button" data-bi-action="remove" aria-label="移除${label}">移除</button>
				</div>
			</li>`;
		}).join('');
	}

	function changed() {
		render();
		onChange();
	}

	function createSlot(file) {
		return { id: `new-${crypto.randomUUID()}`, file, sha256: '', previewUrl: '' };
	}

	function release(slot) {
		if (slot.previewUrl) URL.revokeObjectURL(slot.previewUrl);
	}

	// 先对整批去重，再按服务端单次上限预检。预检只发元数据，不上传文件内容。
	async function check() {
		const current = ++generation;
		const snapshot = [...slots];
		issues = new Map();
		busy = Boolean(snapshot.length);
		changed();
		if (!busy || current !== generation) return;
		const errors = new Map();
		const seen = new Map();
		const candidates = [];
		for (const slot of snapshot) {
			const { file, id } = slot;
			try {
				const problem = validateSelectedImage(file);
				if (problem || !file.size) { errors.set(id, problem || '图片为空，请替换。'); continue; }
				if (!slot.previewUrl) slot.previewUrl = URL.createObjectURL(file);
				const digest = slot.sha256 || await fileSha256(file);
				if (current !== generation) return;
				slot.sha256 = digest;
				if (seen.has(digest)) {
					const message = '与本批另一张图片内容相同，请只保留一张。';
					errors.set(id, message);
					errors.set(seen.get(digest), message);
					continue;
				}
				seen.set(digest, id);
				candidates.push({ client_id: id, name: file.name, type: file.type, size: file.size, sha256: digest });
			} catch {
				if (current !== generation) return;
				errors.set(id, '无法读取图片，请检查文件后重试。');
			}
		}
		for (let start = 0; start < candidates.length; start += 50) {
			const files = candidates.slice(start, start + 50);
			try {
				const response = await apiPost('/api/preflight-images', { files });
				if (current !== generation) return;
				const byId = new Map(response.files.map(entry => [entry.client_id, entry]));
				for (const { client_id: id } of files) {
					const result = byId.get(id);
					if (result?.accepted !== true) errors.set(id, result?.messages?.join('。') || '未取得检查结果，请重试。');
				}
			} catch (error) {
				if (current !== generation) return;
				for (const { client_id: id } of files) errors.set(id, error.message || '图片检查失败，请重试。');
			}
		}
		if (current !== generation) return;
		issues = errors;
		busy = false;
		changed();
	}

	function group() {
		custom.disabled = customLabel.hidden = size.value !== 'custom';
		countsInput.disabled = countsLabel.hidden = size.value !== 'variable';
		variable = countsLabel.hidden ? null : parseCounts(countsInput.value);
		const count = Number(customLabel.hidden ? size.value : custom.value);
		perItem = Number.isInteger(count) && count >= 1 && count <= maxImagesPerItem ? count : 0;
		changed();
	}

	function pick(event) {
		const input = event.target;
		if (input === size) { group(); return; }
		if (input !== picker && !input.matches('[data-bi-replace]')) return;
		const files = [...input.files];
		if (!files.length) return;
		input.value = '';
		if (input === picker) slots = slots.concat(files.map(createSlot));
		else {
			const index = slots.findIndex(slot => slot.id === input.closest('[data-bi-id]')?.dataset.biId);
			if (index < 0) return;
			release(slots[index]);
			slots[index] = createSlot(files[0]);
		}
		void check();
	}

	function act(event) {
		const button = event.target.closest('[data-bi-action]');
		if (!button || button.disabled) return;
		const action = button.dataset.biAction;
		if (action === 'retry') { void check(); return; }
		if (action === 'clear') { reset(); return; }
		const id = button.closest('[data-bi-id]')?.dataset.biId;
		const index = slots.findIndex(slot => slot.id === id);
		if (index < 0) return;
		if (action === 'remove') {
			release(slots.splice(index, 1)[0]);
			void check();
			return;
		}
		const next = action === 'up' ? index - 1 : index + 1;
		if (!slots[next]) return;
		[slots[index], slots[next]] = [slots[next], slots[index]];
		changed();
		const row = list.querySelector(`[data-bi-id="${id}"]`);
		(row?.querySelector(`[data-bi-action="${action}"]:enabled`) ?? row?.querySelector('button:enabled'))?.focus();
	}

	function clear() {
		generation++;
		slots.forEach(release);
		slots = [];
		issues.clear();
		busy = false;
		perItem = 0;
		variable = null;
	}

	function reset() {
		if (disposed) return;
		clear();
		picker.value = size.value = custom.value = countsInput.value = '';
		custom.disabled = customLabel.hidden = true;
		countsInput.disabled = countsLabel.hidden = true;
		changed();
	}

	function destroy() {
		if (disposed) return;
		disposed = true;
		clear();
		host.removeEventListener('change', pick);
		host.removeEventListener('click', act);
		custom.removeEventListener('input', group);
		countsInput.removeEventListener('input', group);
		host.replaceChildren();
		host.classList.remove('batch-images');
	}

	host.addEventListener('change', pick);
	host.addEventListener('click', act);
	custom.addEventListener('input', group);
	countsInput.addEventListener('input', group);
	return { read, reset, destroy };
}
