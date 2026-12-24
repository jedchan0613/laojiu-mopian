"""在 Linux 临时目录测试清理器。版本整理器只接收测试目录，禁止调用生产入口。"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import time
import types
import unittest
from unittest.mock import patch
from uuid import uuid4

HERE = Path(__file__).resolve().parent


def put(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data if isinstance(data, bytes) else json.dumps(data).encode())


def engine():
    spec = importlib.util.spec_from_file_location('postpublish', HERE / 'postpublish-cleanup.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class TestCleanup(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name).resolve()
        m = self.m = engine()
        m.ADMIN = root / 'admin'
        m.WORK = m.ADMIN / 'build-work'
        m.DATA = m.ADMIN / 'data'
        m.MERGES = m.DATA / 'merges'
        m.APPS = m.ADMIN / 'app/releases'
        m.PUBLIC = root / 'public'
        m.STATE = root / 'state'
        m.LOCK = root / 'lock'
        m.LOCK.touch()
        for d in [m.WORK, m.DATA/'operations', m.MERGES, m.APPS, m.PUBLIC, m.STATE]:
            d.mkdir(parents=True)
        self.app = m.APPS / '20261212-110000-github-abcdef123456'
        self.app.mkdir()
        (m.APPS.parent/'current').symlink_to(self.app)
        # 隔离使用仓库中原有版本工具。固定替换为临时目录后再允许运行 Node。
        m.TOOLS = {}
        for rel in ['deployment/prune-releases.mjs', 'shared/release-retention.mjs']:
            body = (HERE.parent / rel).read_text()
            body = body.replace('/srv/laojiumopian-admin', str(m.ADMIN)).replace('/srv/laojiumopian/releases', str(m.PUBLIC))
            self.assertNotIn('/srv/',body)
            put(self.app / rel, body.encode())
            m.TOOLS[rel] = hashlib.sha256(body.encode()).hexdigest()
        self.old = '20261212-110200-github-abcdef12-a1b2c3d4'
        self.oldest = '20261212-105000-old-11111111'
        self.release(self.oldest)
        self.release('20261212-105100-old-22222222')
        self.release(self.old)
        self.live = '20261212-110400-merge-a1234567'
        self.uid = str(uuid4())
        self.job = m.MERGES / self.uid
        self.cand = self.job/'candidate/site'
        self.rel = 'LJM-20261212-LET-001/front.jpg'
        self.file = self.cand/'public/archive'/self.rel
        self.ref = m.DATA/'inbox'/self.rel
        m.health = lambda v: m.require(v == m.version())
        m.time = types.SimpleNamespace(time_ns=lambda: time.time_ns()+180*10**9, sleep=lambda _: None)
        self.assertEqual(m.state_machine('init')['removed'], 0)

    def release(self, name):
        pub = self.m.PUBLIC
        for doc in ['index.html','404.html','robots.txt','sitemap.xml']:
            put(pub/name/doc, b'synthetic')
        (pub/'live').unlink(missing_ok=True)
        (pub/'live').symlink_to(name)

    def merge(self, undo=False):
        m = self.m
        self.release(self.live)
        op, step, plan = [str(uuid4()) for _ in range(3)]
        name = f'{op}.{step}.json'
        self.rec = m.DATA/'operations'/name
        put(self.rec,dict(operationId=op,stepId=step,kind='merge-undo' if undo else 'merge-records',
                          status='succeeded',finishedAt='ok'))
        put(m.MERGES/'commit-operations'/name,dict(mergeId=self.uid,actor='test'))
        marker = dict(mergeId=self.uid,status='committed',actor='test')
        parent = str(uuid4())
        if undo:
            put(m.MERGES/parent/'manifest.json',dict(status='reverted',undo_merge_id=self.uid))
            put(m.MERGES/'undo-results'/(parent+'.json'),marker)
        else:
            put(m.MERGES/'plan-commits'/(plan+'.1.json'),marker)
        self.manifest = self.job/'manifest.json'
        put(self.manifest,dict(schema_version=1,merge_id=self.uid,operation_kind='undo' if undo else 'merge',
            actor='test',parent_merge_id=parent,plan_id=plan,plan_revision=1,operation=dict(operationId=op,stepId=step),
            completed_at='ok',status='committed',phase='committed',snapshots=[{}],likes_gate=dict(released=True),
            files=[dict(state='written',beforeHash='h',afterHash='k',backup=self.uid+'/before/0.bin',next=self.uid+'/after/0.bin')],
            publication=dict(switched=True,before=dict(releaseName=self.old),after=dict(releaseName=self.live,
                resolvedTarget=str(m.PUBLIC/self.live),sha256='test')),distAfter='test'))
        for rel in ['before/0.bin','after/0.bin','previous-dist/index.html','review.json','failed-dist-test/keep']:
            put(self.job/rel, b'preserve')
        put(self.ref,b'keep')
        put(self.file,b'keep')
        self.deps = self.app/'site/node_modules'
        put(self.deps/'keep', b'dependency')
        (self.cand/'node_modules').symlink_to(self.deps)
        for branch,name in [('public/audio','sound.mp3'),('src/assets/fonts','a.woff2'),
                            ('public/archive-responsive',self.rel+'.webp')]:
            put(self.cand/branch/name, b'asset')
            put(self.app/'site'/branch/name, b'asset')

    def test_merge_preview_apply_and_repeat(self):
        self.merge()
        m=self.m
        put(self.file.parent/'different.jpg',b'111')
        put(self.ref.parent/'different.jpg',b'222')
        put(self.file.parent/'unique.jpg',b'only')
        put(self.file.parent/'note.txt',b'skip')
        view=m.state_machine('preview')
        self.assertEqual((view['matches'],view['releases']),(4,1))
        self.assertTrue(self.file.exists())
        self.assertTrue((m.PUBLIC/self.oldest).exists())
        self.assertEqual(m.state_machine('run')['removed'],4)
        self.assertFalse(self.file.exists())
        self.assertFalse((m.PUBLIC/self.oldest).exists())
        self.assertEqual(len([p for p in m.PUBLIC.iterdir() if not p.is_symlink()]),3)
        for p in [self.ref,self.file.parent/'unique.jpg',self.file.parent/'different.jpg',self.file.parent/'note.txt',
                  self.job/'before/0.bin',self.job/'after/0.bin',self.job/'previous-dist/index.html',
                  self.job/'failed-dist-test/keep',self.job/'review.json',self.deps/'keep',self.manifest,self.rec,
                  self.app/'site/public/audio/sound.mp3',m.PUBLIC/self.old/'index.html',m.PUBLIC/'live/index.html']:
            self.assertTrue(p.exists(),p.name)
        self.assertEqual(m.state_machine('run')['status'],'unchanged')

    def test_undo(self):
        self.merge(undo=True)
        self.assertEqual(self.m.state_machine('run')['removed'],4)

    def test_failed_finalization_and_rollback(self):
        self.merge()
        value=json.loads(self.manifest.read_bytes())
        for change in [dict(status='committing'),dict(phase='prepared'),dict(status='needs_review'),
                       dict(likes_gate={'released':False}),dict(status='rolled-back'),dict(status='failed'),
                       dict(files=[dict(state='writing')])]:
            put(self.manifest,{**value,**change})
            with self.assertRaises(self.m.Defer): self.m.state_machine('run')
            self.assertTrue(self.file.exists())

    def test_receipts_and_newer_unknown_publication(self):
        self.merge()
        data=json.loads(self.rec.read_bytes())
        for status in ['failed','queued','running','needs_review','cancelled']:
            put(self.rec,{**data,'status':status})
            with self.assertRaises(self.m.Defer): self.m.state_machine('run')
        put(self.rec,data)
        self.release('20261212-111100-unknown-abcdef12')
        with self.assertRaises(self.m.Defer):self.m.state_machine('run')
        self.assertTrue(self.file.exists())

    def test_lock_and_settling(self):
        self.merge()
        with self.m.deployment_lock():
            with self.assertRaises(self.m.Defer):self.m.state_machine('run')
        with patch.object(self.m,'time',time):
            with self.assertRaises(self.m.Defer):self.m.state_machine('run')
        self.assertTrue(self.file.exists())

    def test_links_and_replacement(self):
        self.merge()
        rows=list(self.m.candidates(self.cand,self.m.version()))
        row=next(r for r in rows if r[0]==self.file)
        self.ref.write_bytes(b'edit')
        with self.assertRaises(self.m.Defer):self.m.unlink_copy(row)
        self.file.unlink()
        self.file.symlink_to(self.ref)
        with self.assertRaises(self.m.Defer):self.m.state_machine('run')
        self.file.unlink()
        os.link(self.ref,self.file)
        self.assertFalse(any(r[0]==self.file for r in self.m.candidates(self.cand,self.m.version())))
        self.assertEqual(self.ref.read_bytes(),b'edit')

    def test_pending_undo_and_manual(self):
        self.merge()
        for root in [self.m.MERGES/'undo-drafts', self.m.DATA/'manuals/transactions']:
            path=root/str(uuid4())/'manifest.json'
            put(path,{'status':'prepared'})
            with self.assertRaises(self.m.Defer): self.m.state_machine('run')
            put(path,{'status':'rolled-back'})
        self.assertTrue(self.file.exists())

    def test_guard_changes_during_hashing(self):
        self.merge()
        before=self.m.health
        def mutate(v):
            before(v)
            put(self.m.DATA/'operations'/(str(uuid4())+'.'+str(uuid4())+'.json'),dict(status='running'))
        self.m.health=mutate
        with self.assertRaises(self.m.Defer):self.m.state_machine('run')
        self.assertTrue(self.file.exists())

    def test_publication_receipt_and_active_worker(self):
        m=self.m
        job=m.WORK/'task-12345678'
        target=job/'app/site/public/archive'/self.rel
        put(target,b'picture')
        put(self.ref,b'picture')
        put(job/'before/image.jpg',b'picture')
        self.release('20261212-110500-maintenance-abcdef89')
        name=(m.PUBLIC/'live').resolve().name
        with self.assertRaises(m.Defer):m.state_machine('run')
        put(job/'ready.json',dict(status='published',completed_at='done',job=str(job),
            deployment=dict(previousReleaseName=self.old,releaseName=name,releaseDirectory=str(m.PUBLIC/name))))
        with patch.object(m,'quiet',side_effect=m.Defer('busy')):
            with self.assertRaises(m.Defer):m.state_machine('run')
        self.assertTrue(target.exists())
        self.assertEqual(m.state_machine('run')['removed'],1)
        self.assertTrue((job/'before/image.jpg').exists())

    def test_github_switch_keeps_unconfirmed_build(self):
        m=self.m
        self.release('20261212-110600-github-abcdef12-ffeeddcc')
        f=m.WORK/'raw-job/app/site/public/archive'/self.rel
        put(f,b'data')
        put(self.ref,b'data')
        report=m.state_machine('run')
        self.assertEqual((report['removed'],report['releases']),(0,1))
        self.assertTrue(f.exists())

    def test_health_failure_and_retention_change(self):
        self.merge()
        with patch.object(self.m,'health',side_effect=self.m.Defer('api')):
            with self.assertRaises(self.m.Defer): self.m.state_machine('run')
        put(self.app/'shared/release-retention.mjs',b'changed')
        with self.assertRaises(self.m.Defer):self.m.state_machine('run')
        self.assertTrue(self.file.exists())
        self.assertTrue((self.m.PUBLIC/self.oldest).exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)
