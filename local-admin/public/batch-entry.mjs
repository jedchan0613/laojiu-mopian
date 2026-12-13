import { mountBatchImages } from './batch-images.mjs';
import { writeBatchRow } from './batch-writer.mjs';

// 一行始终对应一个槽位，表格的空题名不能让后面的图片移到前一件。
export function parseBatchList(value, common, existing = []) {
	const text = value.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
	const lines = text.trim() ? text.split('\n') : [];
	const titles = new Set(existing.filter(core => common.batch_id && core.batch_id === common.batch_id)
		.map(core => core.title?.trim()).filter(Boolean));
	const rows = lines.map((line, index) => {
		const [title, era, location, ...extra] = line.split('\t').map(cell => cell.trim());
		const duplicate = Boolean(title && titles.has(title));
		titles.add(title);
		const header = index === 0 && title === '题名' && ['年代', '显示年代'].includes(era);
		const error = !title ? '题名为空' : header ? '是表头，请删去这一行' : extra.some(Boolean) ? '超过三列' :
			/^"|"$/u.test(line) ? '请去掉表格引号并将题名放在同一行' : '';
		return { title, duplicate, error, date_display: era || common.date_display, physical_location: location || common.physical_location };
	});
	return rows;
}

const fields = {
	object_type: 'type', accession_date: 'date', batch_id: 'code', physical_location: 'location',
	date_display: 'era', acquisition_method: 'method', source_name: 'origin', source_place: 'market',
};
const areas = ['country', 'province', 'city', 'district'];
export function createBatchEntry(dialog, options) {
	const { context, isAccessionDate, schemaForType, today, stageImageUpload, finish, confirmAction } = options;
	const get = key => dialog.querySelector('#batch-' + key);
	const value = key => get(key).value.trim();
	let images, rows, busy = false, paused = false, changed = false, sources = [];
	let needsRefresh = false;
	const saved = () => rows?.filter(row => row.itemId) ?? [];
	const addOption = (select, name, code) => select.append(new Option(name, code));
	const message = (text, error = false) => {
		get('message').textContent = text;
		get('message').classList.toggle('batch-warning', error);
	};
	const readCommon = () => {
		const common = {};
		for (const [key, id] of Object.entries(fields)) {
			if (value(id)) common[key] = value(id);
		}
		if (get('use-area').checked) {
			for (const key of areas) if (value(key)) common[key] = value(key);
		}
		if (common.object_type === 'PHO' && get('use-album').checked) common.album_id = value('album');
		return common;
	};
	const configureShared = () => {
		const photo = value('type') === 'PHO';
		get('album-area').hidden = !photo;
		if (!photo) get('use-album').checked = false;
		get('album-field').hidden = !get('use-album').checked;
		get('area').hidden = !get('use-area').checked;
		get('more-summary').textContent = [value('method') || value('origin') || value('market') ? '来源' : '',
			get('use-area').checked ? '区域' : '', get('use-album').checked ? '同册' : ''].filter(Boolean).join(' · ');
	};
	function useSource(record) {
		// 批次和存放位置可以连续使用。场景地点、年代和册内位置不能从上一件推定。
		const core = record?.core ?? {};
		for (const [key, id] of Object.entries(fields)) {
			get(id).value = ['date_display', 'source_name'].includes(key) ? '' : core[key] ?? '';
		}
		for (const key of areas) get(key).value = core[key] ?? '';
		get('album').value = core.album_id ?? '';
		get('use-area').checked = get('use-album').checked = false;
		get('more').open = Boolean(core.acquisition_method || core.source_place);
		configureShared();
	}
	function refreshSources(preferred) {
		const { records, types, methods } = context();
		for (const name of ['type', 'method']) get(name).options.length = 1;
		for (const type of types) addOption(get('type'), type.label + '（' + type.code + '）', type.code);
		for (const method of methods) addOption(get('method'), method.label, method.code);
		const source = get('source');
		source.replaceChildren();
		addOption(source, '从已有批次带入…', '');
		const seen = new Set();
		const albums = new Set();
		sources = [];
		for (const record of [preferred, ...records]) {
			if (!record) continue;
			const { batch_id, accession_date, object_type, album_id, physical_location } = record.core;
			if (album_id) albums.add(album_id);
			const key = JSON.stringify([batch_id, accession_date, object_type, physical_location]);
			if (!batch_id || seen.has(key)) continue;
			seen.add(key);
			const label = [batch_id, object_type, accession_date, physical_location].filter(Boolean).join(' · ');
			addOption(source, label, String(sources.length));
			sources.push(record);
		}
		get('albums').replaceChildren(...[...albums].map(code => new Option(code, code)));
		if (preferred?.core.batch_id) source.value = '0';
	}
	function preview(parsed, groups) {
		const fragment = document.createDocumentFragment();
		parsed.forEach((entry, i) => {
			const li = document.createElement('li');
			const name = document.createElement('strong');
			name.textContent = (i + 1) + '. ' + (entry.title || '缺少题名');
			const hints = document.createElement('small');
			hints.textContent = [entry.error, entry.duplicate ? '同名待核' : '', entry.date_display || '年代待补',
				entry.physical_location || '位置待补', groups[i].length ? groups[i].length + ' 张' : '待补图'].filter(Boolean).join(' · ');
			if (entry.error || entry.duplicate) hints.className = 'batch-warning';
			li.append(name, hints);
			if (groups[i].length) {
				const strip = document.createElement('div');
				strip.className = 'batch-thumbs';
				for (const image of groups[i]) {
					if (!image.previewUrl) continue;
					const thumb = document.createElement('img');
					thumb.loading = 'lazy';
					thumb.src = image.previewUrl;
					thumb.title = thumb.alt = image.file.name;
					strip.append(thumb);
				}
				li.append(strip);
			}
			fragment.append(li);
		});
		get('preview').replaceChildren(fragment);
	}
	function inspect() {
		const common = readCommon();
		const { records, available } = context();
		const parsed = parseBatchList(get('titles').value, common, records.map(record => record.core));
		const { groups, busy: checking, error } = images.read(parsed.map(row => row.title));
		const count = groups.reduce((sum, group) => sum + group.length, 0);
		const duplicate = parsed.some(entry => entry.duplicate);
		const invalid = parsed.findIndex(entry => entry.error);
		get('mapping').hidden = parsed.length === 0;
		get('count').textContent = parsed.length + ' 件';
		get('total').textContent = count + ' 张';
		get('duplicate-check').hidden = !duplicate;
		get('copies-check').hidden = !count || Boolean(error) || checking;
		preview(parsed, groups);
		let reason = '';
		if (!available) reason = '管理服务暂不可写，请先核对上次保存。';
		else if (!common.object_type) reason = '请选择档案类型。';
		else if (!isAccessionDate(common.accession_date)) reason = '请填写实际入藏日期。';
		else if (!common.batch_id) reason = '请填写这批共用的批次编号。';
		else if (get('use-album').checked && !common.album_id) reason = '请填写这批照片所属的相册编号。';
		else if (!parsed.length) reason = '请填写每件题名，一行一件。';
		else if (invalid >= 0) reason = '第 ' + (invalid + 1) + ' 行' + parsed[invalid].error + '。';
		else if (error || checking) reason = error || '正在检查图片。';
		else if (duplicate && !get('duplicates').checked) reason = '请先核对清单中标出的同名项。';
		else if (count && !get('copies').checked) reason = '请先核对分组，确认所有图片都是发布副本。';
		get('create').disabled = Boolean(reason);
		get('create').textContent = parsed.length ? '创建 ' + parsed.length + ' 份草稿' : '创建草稿';
		message(reason || (count ? '保存时上传 ' + count + ' 张图片，暂不公开。' : '仅保存文字，图片可稍后补充。'), Boolean(parsed.length && reason && !checking));
		return reason ? null : { parsed, common, groups };
	}
	function invalidate() {
		if (busy || rows) return;
		changed = true;
		get('close').textContent = '暂时收起';
		get('copies').checked = false;
		get('duplicates').checked = false;
		configureShared();
		inspect();
	}
	function reset(preferred) {
		images?.destroy();
		sources = [];
		rows = null;
		changed = false;
		paused = false;
		get('inputs').disabled = false;
		get('inputs').hidden = get('create').hidden = false;
		get('results').hidden = get('retry').hidden = get('stop').hidden = get('open-first').hidden = true;
		get('reset').textContent = '清空重填';
		get('titles').value = '';
		get('copies').checked = get('duplicates').checked = false;
		refreshSources(preferred);
		useSource(preferred);
		images = mountBatchImages(get('images'), { ...options, onChange: invalidate });
		inspect();
		dialog.querySelector('.batch-main').scrollTop = 0;
	}
	function start() {
		if (busy || rows) return;
		const plan = inspect();
		if (!plan) return;
		const { common, parsed, groups } = plan;
		rows = parsed.map((entry, i) => {
			const core = { ...common, title: entry.title, date_display: entry.date_display || '' };
			if (entry.physical_location) core.physical_location = entry.physical_location;
			return { record: { core, metadata: { schema: schemaForType(core.object_type) } }, images: groups[i],
				shareAlbum: Boolean(common.album_id), confirmedPublicationCopies: Boolean(groups[i].length && get('copies').checked) };
		});
		get('inputs').disabled = get('inputs').hidden = get('create').hidden = true;
		get('results').hidden = false;
		get('receipts').replaceChildren(...rows.map((row, i) => {
			const li = document.createElement('li');
			const label = document.createElement('strong');
			label.textContent = (i + 1) + '. ' + row.record.core.title;
			const id = document.createElement('small');
			id.textContent = '等待保存';
			li.append(label, id);
			return li;
		}));
		dialog.querySelector('.batch-main').scrollTop = 0;
		void run();
	}
	async function run() {
		if (busy || !rows) return;
		busy = true;
		paused = false;
		get('stop').hidden = false;
		get('stop').disabled = false;
		get('stop').textContent = '本件完成后暂停';
		get('close').disabled = true;
		get('retry').hidden = get('reset').hidden = true;
		get('progress-note').textContent = '按清单顺序保存。暂停不会影响已经保存的草稿。';
		let failure = '';
		for (const [index, row] of rows.entries()) {
			if (paused) break;
			if (row.itemId) continue;
			const receipt = get('receipts').children[index].lastElementChild;
			const onProgress = text => { receipt.textContent = text; message('第 ' + (index + 1) + ' 件 · ' + text); };
			get('progress').textContent = '正在保存 ' + (index + 1) + ' / ' + rows.length;
			try {
				onProgress('正在建立草稿…');
				const id = await writeBatchRow(row, { stageImageUpload, onProgress });
				receipt.textContent = id;
				needsRefresh = true;
			} catch (error) {
				failure = '第 ' + (index + 1) + ' 件 · ' + error.message;
				receipt.textContent = row.uncertain ? '待核对' : '未保存';
				break;
			}
		}
		busy = false;
		const count = saved().length;
		const complete = count === rows.length;
		const uncertain = rows.some(row => row.uncertain);
		get('progress').textContent = '已保存 ' + count + ' / ' + rows.length + ' 件';
		get('progress-note').textContent = complete ? '草稿均未公开。可按顺序补充资料，逐件核对隐私和发布。' :
			'已存草稿不会重复创建。保留本页即可继续，刷新会丢失未完成的输入。';
		get('close').disabled = false;
		get('stop').hidden = true;
		get('open-first').hidden = !complete;
		get('retry').hidden = complete;
		get('retry').textContent = uncertain ? '核对后继续' : '继续未完成的草稿';
		get('reset').hidden = uncertain;
		get('reset').textContent = complete ? '再录一批' : '重填剩余件';
		message(failure || (complete ? '共 ' + count + ' 份私有草稿' : '已暂停。'), Boolean(failure));
		changed = !complete;
		get('close').textContent = complete ? '关闭' : '暂时收起';
		if (complete) {
			images.destroy();
			images = null;
			for (const row of rows) row.images = [];
			get('open-first').focus({ preventScroll: true });
		} else get('retry').focus({ preventScroll: true });
	}
	async function leave(edit) {
		if (busy) return;
		const ids = saved().map(row => row.itemId);
		const complete = rows && ids.length === rows.length;
		if (needsRefresh || edit) {
			busy = true;
			try {
				await finish(ids, edit);
				needsRefresh = false;
			} catch {
				message('草稿已保存，列表未刷新成功。请检查网络后重试。', true);
				return;
			} finally { busy = false; }
		}
		dialog.close();
		if (complete || !changed) {
			images?.destroy();
			images = null;
			rows = null;
			sources = [];
			get('preview').replaceChildren();
			get('receipts').replaceChildren();
			get('titles').value = '';
			useSource(null);
		}
	}
	get('inputs').addEventListener('input', event => {
		if (get('images').contains(event.target)) return;
		if (event.target === get('source')) useSource(sources[value('source')]);
		if ([get('copies'), get('duplicates')].includes(event.target)) inspect();
		else invalidate();
	});
	get('today').onclick = () => { get('date').value = today(); invalidate(); };
	get('unknown').onclick = () => { get('era').value = '年代未知'; invalidate(); };
	get('create').onclick = start;
	get('retry').onclick = run;
	get('stop').onclick = () => { paused = true; get('stop').disabled = true; get('stop').textContent = '正在暂停…'; };
	get('close').onclick = () => leave(false);
	get('open-first').onclick = () => leave(true);
	get('reset').onclick = async () => {
		if (busy || rows?.some(row => row.uncertain)) return;
		const remaining = rows?.filter(row => !row.itemId);
		if (changed && !await confirmAction({
			title: remaining ? '重填剩余件' : '清空未提交的批次',
			message: remaining ? '已保存的草稿不变。只保留未建档题名和共用资料，图片需重新选择。' : '这会清空本页尚未提交的批次资料和选图，已存草稿不受影响。',
			acceptLabel: remaining ? '重填剩余件' : '清空重填',
		})) return;
		if (remaining?.length) {
			get('titles').value = remaining.map(row => [row.record.core.title, row.record.core.date_display, row.record.core.physical_location].join('\t')).join('\n');
			rows = null;
			get('inputs').hidden = get('inputs').disabled = get('create').hidden = false;
			get('results').hidden = get('retry').hidden = true;
			get('reset').textContent = '清空重填';
			images.reset();
			invalidate();
			return;
		}
		if (needsRefresh) {
			busy = true;
			try { await finish(saved().map(row => row.itemId), false); needsRefresh = false; }
			catch { message('列表未刷新成功，请稍后重试。', true); return; }
			finally { busy = false; }
		}
		reset();
	};
	dialog.addEventListener('cancel', event => { event.preventDefault(); void leave(false); });
	return {
		open(preferred) {
			if (busy || dialog.open) return;
			if (!changed) reset(preferred);
			else if (!rows) invalidate();
			dialog.showModal();
			get('close').textContent = changed ? '暂时收起' : '关闭';
			if (!rows) get(preferred && value('type') ? 'titles' : 'type').focus({ preventScroll: true });
		},
		hasPending: () => busy || changed,
	};
}
