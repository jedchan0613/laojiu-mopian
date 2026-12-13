// 每行只负责创建一份私有草稿。操作号、暂存图片和待核对请求仅保留在本页的行对象中。
const running = new WeakMap();
const itemIdPattern = /^LJM-\d{8}-[A-Z]{3}-\d{3}$/;
const sharedFields = [
	'title', 'object_type', 'accession_date', 'date_display', 'batch_id', 'physical_location',
	'acquisition_method', 'source_name', 'source_place', 'country', 'province', 'city', 'district',
];

const blankRecord = (row) => {
	const source = row.record.core;
	const core = {
		record_status: 'SUS', item_id: '', privacy_level: 'Y', use_status: 'U0', publication_file_path: [],
		rights_status: 'UNK', research_status: 'R0', evidence_level: 'D', digitization_status: 'DG0', transcription_status: 'TX0',
	};
	for (const field of sharedFields) {
		if (source[field] !== undefined) core[field] = structuredClone(source[field]);
	}
	if (row.shareAlbum === true && core.object_type === 'PHO' && source.album_id) core.album_id = source.album_id;
	if (!core.title?.trim() || !core.object_type || !core.accession_date) throw new Error('请先补齐题名、藏品类型和入藏日期。');
	return {
		core, metadata: { schema: row.record.metadata.schema, dimensions: {} },
		public_view: { description: '', transcription: '', revision_note: '', tags: [], image_descriptions: [] },
	};
};

const request = async (url, options) => {
	let response;
	try {
		response = await fetch(url, { cache: 'no-store', ...options });
	} catch {
		throw new Error('网络连接中断，请保留本页，恢复后重试核对。');
	}
	if (response.redirected || [401, 403].includes(response.status)) throw new Error('请重新登录后回到本页核对。');
	const data = await response.json().catch(() => null);
	if (!data || typeof data !== 'object') throw new Error('未收到有效的保存结果，请保留本页重试核对。');
	return { ok: response.ok, data };
};

const acceptReceipt = (row, receipt, data = {}) => {
	const { operationId, stepId, prefix } = row.pendingSave;
	row.pendingSave.registered = true;
	if (receipt?.operationId !== operationId || receipt.stepId !== stepId || receipt.kind !== 'save-draft' || receipt.target !== 'new') {
		throw new Error('收据与本件草稿不符，请保留本页核对。');
	}
	if (receipt.status === 'failed' || receipt.status === 'cancelled') {
		delete row.pendingSave;
		row.uncertain = false;
		throw new Error(data.error || '已确认本件未保存，请检查后重试。');
	}
	if (receipt.status === 'needs_review') throw new Error('本件结果待人工核对，已暂停写入。');
	if (receipt.status !== 'succeeded') throw new Error('本件仍在处理，请稍后重试核对。');
	const { itemId, revision } = receipt.result ?? {};
	if (typeof itemId !== 'string' || !itemIdPattern.test(itemId) || !itemId.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(revision)
		|| (data.draft && data.draft.record?.core?.item_id !== itemId) || (data.revision && data.revision !== revision)) {
		throw new Error('本件永久编号或版本无法核对，已暂停写入。');
	}
	row.itemId = itemId;
	row.uncertain = false;
	delete row.pendingSave;
	return itemId;
};

const save = async (row) => {
	const { operationId, stepId, body } = row.pendingSave;
	row.uncertain = true;
	const { ok, data } = await request('/api/save-draft', {
		method: 'POST', body,
		headers: {
			'Content-Type': 'application/json', 'X-LJM-Admin-Request': '1',
			'X-LJM-Operation-Id': operationId, 'X-LJM-Step-Id': stepId,
		},
	});
	if (data.code === 'OPERATION_MISMATCH') {
		row.pendingSave.mismatch = true;
		throw new Error('操作内容无法核对，请先查看草稿中心。');
	}
	if (!ok && !['failed', 'cancelled', 'needs_review'].includes(data.operation?.status)) {
		throw new Error(data.error || '保存结果待核对，请保留本页。');
	}
	return acceptReceipt(row, data.operation, data);
};

const write = async (row, stageImageUpload, onProgress) => {
	if (row.pendingSave) {
		// 响应丢失后先查原步骤，绝不换新步骤再次分配编号。
		onProgress('正在核对上次保存…');
		const { operationId, stepId, body, imageKeys } = row.pendingSave;
		if (row.pendingSave.mismatch) throw new Error('操作内容无法核对，请先查看草稿中心。');
		const { ok, data } = await request(`/api/operations/${operationId}`);
		if (!ok || !Array.isArray(data.operations)) throw new Error('暂时无法核对保存结果，请稍后重试。');
		const receipt = data.operations.find(entry => entry.stepId === stepId);
		if (receipt) return acceptReceipt(row, receipt);
		if (row.pendingSave.registered) throw new Error('未查到已登记的保存步骤，请先查看草稿中心。');
		// 服务器尚未登记请求时，只能原样重发。同一步骤由服务器合并并发请求并核对内容。
		if (JSON.stringify(blankRecord(row)) !== JSON.stringify(JSON.parse(body).record)
			|| JSON.stringify(row.images.map(image => [image.id, image.sha256])) !== imageKeys
			|| (row.images.length && row.confirmedPublicationCopies !== true)) {
			throw new Error('本件内容已变化，原保存结果待核对，不能重新建档。');
		}
		return save(row);
	}

	const record = blankRecord(row);
	const images = [...row.images];
	if (images.length && row.confirmedPublicationCopies !== true) throw new Error('请先确认本件图片均为发布副本。');
	if (images.some(image => !image.file || !/^[a-f0-9]{64}$/.test(image.sha256))) {
		throw new Error('请先完成图片预检。');
	}
	const operation = { id: row.operationId ??= crypto.randomUUID(), kind: 'save-draft', controller: new AbortController() };
	const staged = [];
	for (const [index, image] of images.entries()) {
		onProgress(`正在核对并上传图片 ${index + 1} / ${images.length}…`);
		try {
			// 复用原图片对象上的 uploadStepId。上传函数会核对收据与令牌，只重传未成功或已失效的图片。
			const result = await stageImageUpload(image, operation, index + 1, images.length);
			if (result?.kind !== 'staged' || !result.uploadToken) throw new Error('未取得图片暂存凭据，请重试。');
			staged.push({ kind: 'staged', uploadToken: result.uploadToken, originalName: image.file.name });
		} catch (error) {
			row.uncertain = Boolean(image.uploadStepId && !['failed', 'cancelled'].includes(error.operation?.status));
			throw new Error(['TypeError', 'AbortError'].includes(error.name) ? '图片上传中断，请保留本页重试。' : error.message);
		}
	}
	if (images.length && (row.confirmedPublicationCopies !== true || images.length !== row.images.length
		|| images.some((image, index) => image !== row.images[index]))) {
		throw new Error('图片选择已变化，请重新核对发布副本。');
	}
	onProgress('正在保存私有草稿…');
	row.pendingSave = {
		operationId: operation.id, stepId: crypto.randomUUID(),
		prefix: `LJM-${record.core.accession_date.replaceAll('-', '')}-${record.core.object_type}-`,
		imageKeys: JSON.stringify(images.map(image => [image.id, image.sha256])),
		body: JSON.stringify({ isNew: true, expectedRevision: 'new', record, images: staged, confirmedPublicationCopies: images.length > 0 }),
	};
	return save(row);
};

export async function writeBatchRow(row, { stageImageUpload, onProgress = () => {} } = {}) {
	if (row.itemId) return row.itemId;
	if (running.has(row)) return running.get(row);
	const task = Promise.resolve().then(() => write(row, stageImageUpload, onProgress));
	running.set(row, task);
	try { return await task; }
	finally { running.delete(row); }
}
