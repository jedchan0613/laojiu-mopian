import assert from 'node:assert/strict';
import test from 'node:test';
import {projectManualCatalog,manualSearchProjection,validateManualSearchIndex,searchManualCatalog} from '../../shared/manual-catalog.mjs';

function fixture() {
  const medicine = (key, strength) => ({
    medicine_key:key,generic_name:'合成药品甲',dosage_form:'合成剂型',strength,companies:[]
  });
  const archive = (number, title, description) => {
    const id = 'LJM-20200101-OTH-'+number;
    return {
      core:{item_id:id,title,record_status:'ACT',use_status:'U3',privacy_level:'G',object_type:'OTH',rights_status:'UNK',publication_file_path:[`/archive/${id}/front-public.jpg`]},
      metadata:{schema:'common'},public_view:{description}
    };
  };
  const archives = [archive('001','合成折页里的承诺','公开简介提及合成营养表。'),archive('002','另一册合成资料','公开简介提及合成保存资料。')];
  const document = (key, medicineKey, source) => ({
    manual_key:key,model_keys:[],medicine_keys:[medicineKey],document_kind:'user-guide',
    publication_status:'published',publication_approved:true,display_approved:true,
    linked_archive_id:source.core.item_id,page_map:[{attachment_ref:source.core.publication_file_path[0],printed_label:'现存正面'}],
    official_sources:[],languages:['zh-CN'],region_display:'合成地区',edition_display:'合成初版',edition_date:'',
    completeness:'unverified',missing_note:'现存一面，背面及原册范围待核。'
  });
  const catalog = projectManualCatalog({schema_version:2,brands:[],models:[],medicines:[medicine('medicine-first','5 mg'),medicine('medicine-second','15 mg')],documents:[
    document('manual-first','medicine-first',archives[0]),document('manual-second','medicine-second',archives[1])
  ]},archives);
  return validateManualSearchIndex(manualSearchProjection(catalog));
}

test('药品可按已公开档案题名和简介检索，结果仍绑定正确文档和适用规格', () => {
  const catalog = fixture();
  for (const q of ['折页里的承诺','合成营养表','5 mg 合成营养表']) {
    const found = searchManualCatalog(catalog,{q,category:'medicines'});
    assert.equal(found.documentCount,1,q);
    assert.deepEqual(found.groups.map(group=>group.medicine.medicine_key),['medicine-first'],q);
    assert.deepEqual(found.groups[0].documents.map(doc=>doc.manual_key),['manual-first'],q);
  }
  assert.equal(searchManualCatalog(catalog,{q:'15 mg 合成营养表'}).documentCount,0);
  assert.equal(searchManualCatalog(catalog,{q:'合成营养表',language:'ja'}).documentCount,0);
  assert.equal(searchManualCatalog(catalog,{q:'合成营养表',category:'tools'}).documentCount,0);
  assert.equal(searchManualCatalog(catalog,{q:'合成保存资料'}).groups[0].medicine.medicine_key,'medicine-second');
});

test('已公开但完整程度待核的说明保留原文，按完整程度筛选仍准确', () => {
  const catalog = fixture();
  const found = searchManualCatalog(catalog,{complete:'unverified'});
  assert.equal(found.documentCount,2);
  assert.equal(found.groups[0].documents[0].missing_note,'现存一面，背面及原册范围待核。');
  assert.equal(searchManualCatalog(catalog,{complete:'complete'}).documentCount,0);
});
