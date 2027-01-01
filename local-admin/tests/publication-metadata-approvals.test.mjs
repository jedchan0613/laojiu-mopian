import assert from 'node:assert/strict';
import test from 'node:test';
import { albumMissingMetadataNotice, dalianMissingMetadataNotice, graduationAlbumMissingBackNotice, october29PhotoMissingMetadataNotice, october30PhotoMissingMetadataNotice, filterApprovedMetadataIssues } from '../../shared/publication-metadata-approvals.mjs';

const record = () => ({core:{item_id:'LJM-20260909-PHO-001',album_id:'LJM-A20260909-01',batch_id:'LJM-20260909-B01',accession_date:'2026-09-09',object_type:'PHO'},metadata:{schema:'photo',dimensions:{}},public_view:{description:albumMissingMetadataNotice}});
const issues = ['collection_required_D12','collection_required_D16','collection_required_D02','privacy_confirmation','images_empty','collection_code_invalid_D12_verso_types_FAKE'].map(code=>({code}));
test('本册已批准缺项可保留未知，地点、隐私、图片和非法代码仍阻断',()=>{
  assert.deepEqual(filterApprovedMetadataIssues(record(),issues),issues.slice(2));
});
test('授权不扩散到其他编号、批次、相册或缺少公开说明的档案',()=>{
  for(const [field,value] of [['item_id','LJM-20260909-PHO-056'],['album_id','other'],['batch_id','other'],['accession_date','2026-09-10'],['object_type','LET']]){
    const r=record();r.core[field]=value;assert.deepEqual(filterApprovedMetadataIssues(r,issues),issues);
  }
  const r=record();r.public_view.description='';assert.deepEqual(filterApprovedMetadataIssues(r,issues),issues);
});
test('已经填入值的字段不享受缺失豁免，合法补录无需继续依赖豁免',()=>{
  const r=record();r.metadata.dimensions.D12={verso_types:['FAKE']};r.core.condition_grade='FAKE';r.core.condition_details=['FAKE'];
  assert.deepEqual(filterApprovedMetadataIssues(r,issues),issues);
});
test('大连七张照片只认可缺失背面，总册才认可缺失实物评级，隐私与非法代码不豁免',()=>{
  const r={core:{item_id:'LJM-20261018-PHO-001',album_id:'LJM-20261018-ALB-001',batch_id:'FSA-20261018-B01',accession_date:'2026-10-18',object_type:'PHO'},metadata:{schema:'photo',dimensions:{}},public_view:{description:dalianMissingMetadataNotice}};
  assert.deepEqual(filterApprovedMetadataIssues(r,issues),issues.slice(1));
  r.core.item_id='LJM-20261018-ALB-001';r.core.object_type='ALB';
  assert.deepEqual(filterApprovedMetadataIssues(r,issues),issues.slice(2));
  for(const change of [{item_id:'LJM-20261018-PHO-008'},{album_id:'other'},{batch_id:'other'},{accession_date:'2026-10-19'}]){
    assert.deepEqual(filterApprovedMetadataIssues({...r,core:{...r.core,...change}},issues),issues);
  }
  assert.deepEqual(filterApprovedMetadataIssues({...r,public_view:{description:''}},issues),issues);
  r.metadata.dimensions.D12={verso_types:['FAKE']};
  assert.ok(filterApprovedMetadataIssues(r,issues).some(issue=>issue.code==='collection_code_invalid_D12_verso_types_FAKE'));
});

const graduationRecord = () => ({core:{item_id:'LJM-20260910-ALB-001',album_id:'LJM-A20260910-DOHTO-01',batch_id:'LJM-20260910-B02',accession_date:'2026-09-10',object_type:'ALB'},metadata:{schema:'photo',dimensions:{}},public_view:{description:graduationAlbumMissingBackNotice}});
test('毕业相册本次授权只允许缺失背面，不豁免保存评级、隐私、图片或非法代码',()=>{
  const r=graduationRecord();
  const pending=[{code:'collection_code_required_D12_verso_types'},...issues];
  assert.deepEqual(filterApprovedMetadataIssues(r,pending),issues.slice(1));
  r.metadata.dimensions.D12={verso_types:['FAKE']};
  assert.deepEqual(filterApprovedMetadataIssues(r,pending),pending);
});
test('毕业相册授权同时限定永久号、相册、批次、入藏日期、类型、schema和公开缺项说明',()=>{
  for(const change of [{item_id:'LJM-20260910-ALB-002'},{album_id:'other'},{batch_id:'other'},{accession_date:'2026-09-11'},{object_type:'PHO'}]){
    const r=graduationRecord();Object.assign(r.core,change);assert.deepEqual(filterApprovedMetadataIssues(r,issues),issues);
  }
  const r=graduationRecord();r.metadata.schema='common';assert.deepEqual(filterApprovedMetadataIssues(r,issues),issues);
  r.metadata.schema='photo';r.public_view.description='';assert.deepEqual(filterApprovedMetadataIssues(r,issues),issues);
});

const october29Record = () => ({core:{item_id:'LJM-20260910-PHO-002',batch_id:'LJM-20260910-B03',accession_date:'2026-09-10',object_type:'PHO',place_notes:'地点未知。'},metadata:{schema:'photo',dimensions:{}},public_view:{description:october29PhotoMissingMetadataNotice+'未提供可确认属于本件的照片背面，背面文字待核。'}});
const october29Issues=['collection_required_D02','collection_code_required_D12_verso_types','collection_code_required_D16_condition_grade','collection_code_required_D16_condition_details','privacy_confirmation','images_empty','collection_code_invalid_D12_verso_types_FAKE'].map(code=>({code}));
test('10月29日本批真实缺项限定授权只过滤已批准空项，不过滤隐私、图片及非法代码',()=>{
  assert.deepEqual(filterApprovedMetadataIssues(october29Record(),october29Issues),october29Issues.slice(4));
});
test('10月29日本批已有地点/背面的两件照片不享受相应缺项豁免',()=>{
  const r=october29Record();r.core.item_id='LJM-20260910-PHO-001';
  assert.deepEqual(filterApprovedMetadataIssues(r,october29Issues),[...october29Issues.slice(0,2),...october29Issues.slice(4)]);
  r.core.item_id='LJM-20260910-PHO-003';
  assert.deepEqual(filterApprovedMetadataIssues(r,october29Issues),[october29Issues[1],...october29Issues.slice(4)]);
});
test('10月29日限定授权不扩散到其他号、批次、日期、类型、schema或缺说明记录',()=>{
  for(const change of [{item_id:'LJM-20260910-PHO-021'},{batch_id:'LJM-20260910-B02'},{accession_date:'2026-10-29'},{object_type:'LET'}]){
    const r=october29Record();Object.assign(r.core,change);assert.deepEqual(filterApprovedMetadataIssues(r,october29Issues),october29Issues);
  }
  const r=october29Record();r.metadata.schema='common';assert.deepEqual(filterApprovedMetadataIssues(r,october29Issues),october29Issues);
  r.metadata.schema='photo';r.public_view.description='';assert.deepEqual(filterApprovedMetadataIssues(r,october29Issues),october29Issues);
});
test('10月29日已填值不享受缺项豁免，未知地点还须有公开说明',()=>{
  const r=october29Record();r.core.country='未知';r.metadata.dimensions.D12={verso_types:['FAKE']};r.core.condition_grade='FAKE';r.core.condition_details=['FAKE'];
  assert.deepEqual(filterApprovedMetadataIssues(r,october29Issues),october29Issues);
  const other=october29Record();other.core.place_notes='';assert.ok(filterApprovedMetadataIssues(other,october29Issues).some(i=>i.code==='collection_required_D02'));
});

const october30Record = () => ({core:{item_id:'LJM-20260910-PHO-021',batch_id:'LJM-20260910-B04',accession_date:'2026-09-10',object_type:'PHO',place_notes:'拍摄地点未知。'},metadata:{schema:'photo',dimensions:{}},public_view:{description:october30PhotoMissingMetadataNotice}});
test('B04仅对实际分配的14个照片编号认可已批准空项，其他门禁不变',()=>{
  for(let sequence=21;sequence<=34;sequence++){
    const r=october30Record();r.core.item_id=`LJM-20260910-PHO-${String(sequence).padStart(3,'0')}`;
    assert.deepEqual(filterApprovedMetadataIssues(r,october29Issues),october29Issues.slice(4));
  }
});
test('B04授权不跨编号、批次、日期、类型、schema或缺项说明',()=>{
  for(const change of [{item_id:'LJM-20260910-PHO-020'},{item_id:'LJM-20260910-PHO-035'},{batch_id:'LJM-20260910-B03'},{accession_date:'2026-09-11'},{object_type:'ALB'}]){
    const r=october30Record();Object.assign(r.core,change);assert.deepEqual(filterApprovedMetadataIssues(r,october29Issues),october29Issues);
  }
  const r=october30Record();r.metadata.schema='common';assert.deepEqual(filterApprovedMetadataIssues(r,october29Issues),october29Issues);
  r.metadata.schema='photo';r.public_view.description='背面与保存状况待核';assert.deepEqual(filterApprovedMetadataIssues(r,october29Issues),october29Issues);
});
test('B04只认可真正缺项，填入的合法或非法代码及地点仍由正常校验处理',()=>{
  const r=october30Record();r.core.country='未知';r.metadata.dimensions.D12={verso_types:['FAKE']};r.core.condition_grade='FAKE';r.core.condition_details=['FAKE'];
  assert.deepEqual(filterApprovedMetadataIssues(r,october29Issues),october29Issues);
  const other=october30Record();other.core.place_notes='';assert.ok(filterApprovedMetadataIssues(other,october29Issues).some(i=>i.code==='collection_required_D02'));
  const populated=october30Record();populated.metadata.dimensions.D16={condition_grade:'C1',condition_details:['DM-OTH']};
  const result=filterApprovedMetadataIssues(populated,october29Issues);
  assert.ok(result.some(i=>i.code==='collection_code_required_D16_condition_grade'));
  assert.ok(result.some(i=>i.code==='collection_code_required_D16_condition_details'));
});

const decemberPhoto = () => ({
  core: {item_id:'LJM-20261208-PHO-002', batch_id:'LJM-20261208-B01', accession_date:'2026-12-08', object_type:'PHO'},
  metadata: {schema:'photo', dimensions:{}},
  public_view: {description:'正文。 资料说明：未提供照片背面，背面文字待核。实物保存状态及评级待核。'},
});

test('12 月照片仅认可授权单件的两组完整空项，隐私、图像、地点和编码检查不变', () => {
  const checks = [...issues, ...october29Issues.slice(1, 4)];
  assert.deepEqual(filterApprovedMetadataIssues(decemberPhoto(), checks), checks.slice(2));
  for (const change of [{item_id:'LJM-20261208-PHO-001'}, {batch_id:'LJM-20261208-B02'}, {accession_date:'2026-12-09'}, {object_type:'ALB'}]) {
    const r = decemberPhoto();
    Object.assign(r.core, change);
    assert.deepEqual(filterApprovedMetadataIssues(r, checks), checks);
  }
  const r = decemberPhoto();
  r.metadata.schema = 'common';
  assert.deepEqual(filterApprovedMetadataIssues(r, checks), checks);
  r.metadata.schema = 'photo';
  r.public_view.description = '资料说明：未提供照片背面，背面文字待核。';
  assert.deepEqual(filterApprovedMetadataIssues(r, checks), checks);
});

test('12 月照片任一组补录后该组恢复正常检查，部分填报和错误代码不豁免', () => {
  for (const field of ['verso_types', 'verso_transcription', 'condition_grade', 'condition_details', 'treatment_notes']) {
    const back = field.startsWith('verso_');
    for (const common of [true, false]) {
      const r = decemberPhoto();
      if (common) r.core[field] = 'FAKE';
      else r.metadata.dimensions[back ? 'D12' : 'D16'] = {[field]: ['FAKE']};
      assert.deepEqual(filterApprovedMetadataIssues(r, issues), [issues[back ? 0 : 1], ...issues.slice(2)]);
    }
  }
});
