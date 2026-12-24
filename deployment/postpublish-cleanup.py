#!/usr/bin/python3
"""发布收尾。只操作明确结束的隔离构建，默认预演，不接受外部目录参数。"""
import argparse
import contextlib
import datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile
import time

ADMIN = Path('/srv/laojiumopian-admin')
APPS = ADMIN / 'app/releases'
PUBLIC = Path('/srv/laojiumopian/releases')
DATA = ADMIN / 'data'
MERGES = DATA / 'merges'
WORK = ADMIN / 'build-work'
STATE = Path('/var/lib/laojiumopian-postpublish')
LOCK = Path('/run/lock/laojiumopian-github-deploy.lock')
UUID = r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
RELEASE = r'\d{8}-?\d{6}-[a-z0-9]+(?:-[a-z0-9]+)*'
ASSETS = {'public/archive': {'.jpg', '.jpeg', '.png', '.webp'},
          'public/archive-responsive': {'.webp'},
          'public/audio': {'.mp3', '.ogg'}, 'src/assets/fonts': {'.woff2'}}
UNITS = ['caddy', 'laojiumopian-admin', 'laojiumopian-accounts', 'laojiumopian-likes',
         'laojiumopian-submissions', 'ljm-manual-pdf-bridge', 'laojiumopian-github-deploy.timer']
# 上线前核过的版本工具。工具变更后必须重新核对，不能自动信任新删除逻辑。
TOOLS = {'deployment/prune-releases.mjs': 'ed6d6a186b854564c962759a8390dbbfd10117e34b3fdcc81edf5faeddfcb4ff',
         'shared/release-retention.mjs': '297966a8e5d0566e06da90fcd5358a10508e059a858c76512c4007659e4f8321'}


class Defer(Exception):
    """不满足条件时停止，保留上次成功进度。"""


def require(ok, why='changed'):
    if not ok:
        raise Defer(why)


def folder(p):
    s = p.lstat()
    require(stat.S_ISDIR(s.st_mode) and p.resolve(strict=True) == p, 'directory')
    return s


def meta(s):
    require(stat.S_ISREG(s.st_mode), 'not-regular')
    return (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns,
            s.st_nlink, s.st_uid, s.st_gid, s.st_mode)


def read(p, hash_only=False):
    folder(p.parent)
    before = meta(p.lstat())
    require(before[2] <= (64 if hash_only else 16) * 1024**2, 'size')
    with os.fdopen(os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as f:
        require(meta(os.fstat(f.fileno())) == before)
        value = hashlib.file_digest(f, 'sha256').hexdigest() if hash_only else json.load(f)
        require(meta(os.fstat(f.fileno())) == before == meta(p.lstat()))
    return value, before


def save(state):
    folder(STATE)
    with tempfile.NamedTemporaryFile('w', dir=STATE, delete=False) as out:
        json.dump(state, out, separators=(',', ':'), sort_keys=True)
        out.flush()
        os.fsync(out.fileno())
    os.replace(out.name, STATE / 'state.json')
    fd = os.open(STATE, os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


@contextlib.contextmanager
def deployment_lock():
    fd = os.open(LOCK, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        require(stat.S_ISREG(os.fstat(fd).st_mode), 'lock-type')
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Defer('busy')
        require(os.path.samestat(os.fstat(fd), LOCK.lstat()), 'lock-changed')
        yield
    finally:
        os.close(fd)


def pointer(link, root):
    folder(root)
    s = link.lstat()
    require(stat.S_ISLNK(s.st_mode), 'pointer')
    target = link.resolve(strict=True)
    require(target.parent == root and re.fullmatch(RELEASE, target.name), 'outside-release')
    return [target.name, s.st_ino, s.st_ctime_ns, folder(target).st_ino]


def version():
    return [pointer(APPS.parent / 'current', APPS), pointer(PUBLIC / 'live', PUBLIC)]


def health(v):
    active = subprocess.check_output(['/usr/bin/systemctl', 'is-active', *UNITS], timeout=5)
    require(active.split() == [b'active'] * len(UNITS), 'service')
    def get(url):
        return subprocess.check_output(['/usr/bin/curl', '-q', '-fsS', '--max-time', '5',
             '--noproxy', '*', '--resolve', 'laojiumopian.com:443:127.0.0.1',
             '--write-out', '%{http_code}', url], timeout=7)
    for port, route in [(4174,'/healthz'), (4175,'/healthz'),
                        (4176,'/api/submissions/config'), (4177,'/healthz')]:
        require(get(f'http://127.0.0.1:{port}{route}').endswith(b'200'), 'api')
    live = PUBLIC / v[1][0]
    for suffix in ['', 'archive/', 'en/']:
        content = get('https://laojiumopian.com/' + suffix)
        require(len(content) > 500 and content[-3:] == b'200' and
                hashlib.sha256(content[:-3]).hexdigest() == read(live / suffix / 'index.html', True)[0],
                'public-content')
    require(version() == v)


def entries(root):
    folder(root)
    return sorted(root.iterdir())


def uuid_dirs(root):
    for p in entries(root):
        if re.fullmatch(UUID, p.name):
            folder(p)
            yield p


def published_merge(job, m, record):
    """同时校验合并、操作、提交索引及撤销或原方案的最终回执。"""
    uid = job.name
    kind = m['operation_kind']
    require(kind in ('merge', 'undo') and m['merge_id'] == uid and m['schema_version'] == 1
            and m['status'] == m['phase'] == 'committed' and m['completed_at']
            and m['likes_gate']['released'] is True and m['publication']['switched'] is True
            and m['files'] and m['snapshots'], 'incomplete-commit')
    op, step = m['operation']['operationId'], m['operation']['stepId']
    require(re.fullmatch(UUID, op) and re.fullmatch(UUID, step), 'bad-operation')
    key = f'{op}.{step}.json'
    receipt = record(DATA / 'operations' / key)
    require(receipt['operationId'] == op and receipt['stepId'] == step
            and receipt['status'] == 'succeeded' and receipt['finishedAt']
            and receipt['kind'] == ('merge-undo' if kind == 'undo' else 'merge-records'),
            'operation-not-final')
    link = record(MERGES / 'commit-operations' / key)
    require(link['mergeId'] == uid and link['actor'] == m['actor'], 'operation-binding')
    if kind == 'undo':
        parent = m['parent_merge_id']
        require(re.fullmatch(UUID, parent), 'bad-parent')
        old = record(MERGES / parent / 'manifest.json')
        require(old['status'] == 'reverted' and old['undo_merge_id'] == uid, 'undo-binding')
        result = record(MERGES / 'undo-results' / (parent + '.json'))
    else:
        plan, rev = m['plan_id'], m['plan_revision']
        require(re.fullmatch(UUID, plan) and type(rev) is int and rev >= 1, 'plan-binding')
        result = record(MERGES / 'plan-commits' / f'{plan}.{rev}.json')
    require(result['mergeId'] == uid and result['status'] == 'committed'
            and result['actor'] == m['actor'], 'commit-binding')
    for i, row in enumerate(m['files']):
        require(row['state'] == 'written', 'file-pending')
        for k, branch, field in [('backup','before','beforeHash'), ('next','after','afterHash')]:
            path = row.get(k)
            if path is None:
                require(row[field] is None, 'missing-recovery')
            else:
                require(path == f'{uid}/{branch}/{i}.bin' and row[field], 'unsafe-recovery')
                p = MERGES / path
                folder(p.parent)
                meta(p.lstat())
    after = m['publication']['after']
    name = after['releaseName']
    require(re.fullmatch(RELEASE, name) and after['resolvedTarget'] == str(PUBLIC / name)
            and after['sha256'] == m['distAfter'], 'publication-binding')
    return name, m['publication']['before']['releaseName']


def settled(record):
    for f in entries(DATA / 'operations'):
        if f.name.endswith('.json'):
            require(re.fullmatch(UUID + r'\.' + UUID + r'\.json', f.name)
                    and record(f)['status'] in ('succeeded','failed','cancelled'), 'operation-pending')
    for root, states in [(DATA / 'manuals/transactions', ('complete','rolled-back')),
                        (MERGES / 'undo-drafts', ('drafts-created','proposal-only','rolled-back'))]:
        if os.path.lexists(root):
            for d in uuid_dirs(root):
                require(record(d / 'manifest.json')['status'] in states, 'transaction-pending')
    verified = []
    for job in uuid_dirs(MERGES):
        m = record(job / 'manifest.json')
        if m.get('operator') and not m.get('actor') and m.get('status') in ('committed','failed'):
            continue  # 历史手工作业仅留存。
        if m['status'] == 'committed':
            release, previous = published_merge(job, m, record)
            verified.append((job, release, previous))
        else:
            require(m['status'] in ('rolled-back','reverted') and not
                    (m.get('likes_gate', {}).get('acquired') and not m['likes_gate'].get('released')),
                    'merge-pending')
    return verified


def identify(p):
    return hashlib.sha256(os.fsencode(p)).hexdigest()


def existing():
    return {identify(p) for p in [*uuid_dirs(MERGES), *entries(WORK)]}


def quiet(jobs):
    if not jobs:
        return
    roots = tuple(str(p) + '/' for p in jobs)
    for proc in Path('/proc').glob('[0-9]*'):
        try:
            if int(proc.name) == os.getpid() or proc.stat().st_uid != os.getuid():
                continue
            command = (proc / 'cmdline').read_bytes()
            require(not any(p.name.encode() in command for p in jobs), 'job-running')
            for link in [proc / 'cwd', *(proc / 'fd').iterdir()]:
                try:
                    require(not (os.readlink(link) + '/').startswith(roots), 'job-in-use')
                except (FileNotFoundError, ProcessLookupError):
                    pass
        except (FileNotFoundError, ProcessLookupError):
            pass


def work_receipts(done, live, record, watched):
    # 非标准手工任务没有可信完结信号时跳过。只接受绑定本次公开版本的发布回执。
    for job in entries(WORK):
        if identify(job) in done or not re.fullmatch('[a-zA-Z0-9_-]{5,120}', job.name):
            continue
        if job.is_symlink() or not job.is_dir() or not os.access(job, os.R_OK | os.X_OK):
            continue
        for name in ('ready.json', 'state.json'):
            p = job / name
            if not os.path.lexists(p) or not os.access(p, os.R_OK):
                continue
            try:
                r = record(p)
            except (OSError, ValueError, Defer):
                continue
            if not isinstance(r, dict) or r.get('status') != 'published' or not r.get('completed_at'):
                continue
            deployment = r.get('deployment') or {}
            if (r.get('job') != str(job) or deployment.get('releaseName') != live
                    or deployment.get('releaseDirectory') != str(PUBLIC / live)):
                continue
            ops = job / 'data/operations'
            if os.path.lexists(ops):
                s = folder(ops)
                watched[ops] = (s.st_dev, s.st_ino, s.st_ctime_ns)
                require(all(record(f)['status'] in ('succeeded','failed','cancelled')
                            for f in entries(ops) if f.suffix == '.json'), 'work-pending')
            yield job, deployment['previousReleaseName']
            break


def resource_files(site):
    for branch, allowed in ASSETS.items():
        root = site / branch
        if not os.path.lexists(root):
            continue
        folder(root)
        def fail(error):
            raise error
        for directory, dirs, files in os.walk(root, onerror=fail, followlinks=False):
            parent = Path(directory)
            folder(parent)
            for name in dirs:
                folder(parent / name)
            for name in files:
                p = parent / name
                if p.suffix.lower() not in allowed:
                    continue
                rel = p.relative_to(root)
                if branch.startswith('public/archive'):
                    if len(rel.parts) != 2 or not re.fullmatch(r'LJM-\d{8}-[A-Z]{3}-\d{3}', rel.parts[0]):
                        continue
                yield p, branch, rel


def candidates(site, v):
    # 严格按相对路径找独立留存副本，不同名猜测、跨任务链接和缺失项都不删。
    app = APPS / v[0][0] / 'site'
    live = PUBLIC / v[1][0]
    for source, branch, rel in resource_files(site):
        s = source.lstat()
        sm = meta(s)
        if (s.st_uid != os.getuid() or s.st_nlink != 1 or not 0 < s.st_size <= 64*1024**2
                or not os.access(source.parent, os.W_OK) or os.listxattr(source)):
            continue
        if branch == 'public/archive':
            refs = [DATA / 'inbox' / rel]
        elif branch == 'public/archive-responsive':
            refs = [app / branch / rel, live / 'archive-responsive' / rel]
        else:
            refs = [app / branch / rel]
        for ref in refs:
            if not os.path.lexists(ref):
                continue
            rs = meta(ref.lstat())
            if sm[:2] == rs[:2] or sm[2] != rs[2] or rs[5] != 1:
                continue
            h, original = read(ref, True)
            other, copied = read(source, True)
            if h == other and original == rs and copied == sm:
                yield (source, sm, ref, rs, s.st_blocks * 512)
                break


def unlink_copy(row):
    p, sm, ref, rs, _ = row
    guard_parent = folder(p.parent)
    folder(ref.parent)
    fd = os.open(p.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        require(os.path.samestat(guard_parent, os.fstat(fd)) and
                os.readlink(f'/proc/self/fd/{fd}') == str(p.parent), 'parent-changed')
        require(meta(ref.lstat()) == rs and meta(os.stat(p.name, dir_fd=fd, follow_symlinks=False)) == sm,
                'asset-changed')
        os.unlink(p.name, dir_fd=fd)
    finally:
        os.close(fd)


def retention(v, protect, apply=False):
    # 复用已部署的版本整理器，绝不接受调用者传入待删除的目录。
    app = APPS / v[0][0]
    for relative, expected in TOOLS.items():
        require(read(app / relative, True)[0] == expected, 'retention-tool-changed')
    cmd = ['/snap/node/current/bin/node', str(app / 'deployment/prune-releases.mjs'), 'public']
    for name in sorted(protect):
        require(re.fullmatch(RELEASE, name), 'protect-name')
        cmd.append('--protect=' + str(PUBLIC / name))
    if apply:
        cmd.append('--apply')
    result = json.loads(subprocess.check_output(cmd, timeout=30, stderr=subprocess.PIPE))
    require(v[1][0] in result['kept'] and not set(result['removable']) & protect, 'retention')
    return result


def retention_plan(v, protect):
    result = retention(v, protect)
    listings = {}
    for name in result['removable']:
        require(re.fullmatch(RELEASE, name) and len(result['kept']) >= 3, 'retention-count')
        root = PUBLIC / name
        require(folder(root).st_uid == os.getuid(), 'release-owner')
        for marker in ('index.html','404.html','robots.txt','sitemap.xml'):
            meta((root / marker).lstat())
        require(not any(os.path.lexists(root / x) for x in
                ('data','local-admin','backups','before','previous-dist','.git','.env')), 'private-release')
        listings[name] = root.stat().st_ino
    return listings


def check_receipts(v, watched):
    require(version() == v, 'version-changed')
    for p, expected in watched.items():
        s = p.lstat()
        if stat.S_ISDIR(s.st_mode):
            require((s.st_dev, s.st_ino, s.st_ctime_ns) == expected, 'directory-change')
        else:
            require(meta(s) == expected, 'receipt-change')


def state_machine(mode):
    v = version()
    statefile = STATE / 'state.json'
    preview = mode == 'preview'
    if mode == 'init':
        require(not os.path.lexists(statefile), 'already-initialized')
        health(v)
        proven = settled(lambda p: read(p)[0])
        with deployment_lock():
            require(version() == v)
            save(dict(schema=1, version=v, done=sorted(existing()), last={'initialized': True}))
        return dict(status='initialized', commits=len(proven), removed=0)
    state = read(statefile)[0]
    require(state['schema'] == 1 and isinstance(state['done'], list), 'state')
    previous = state['version']
    done = set(state['done'])
    if not preview and v == previous:
        return dict(status='unchanged', removed=0)
    require(v == previous or v[1] != previous[1], 'app-switch-in-progress')
    if not preview:
        require(time.time_ns() - max(i[2] for i in v) >= 120 * 10**9, 'settling')
    with deployment_lock():
        require(version() == v)
    # 耗时的校验均在部署锁外。锁内按短批次复核版本、回执和文件身份。
    watched = {}
    def record(p):
        doc, stamp = read(p)
        require(watched.setdefault(p, stamp) == stamp)
        return doc
    for p in [MERGES, DATA/'operations', DATA/'manuals/transactions', MERGES/'undo-drafts', PUBLIC]:
        if os.path.lexists(p):
            s = folder(p)
            watched[p] = (s.st_dev, s.st_ino, s.st_ctime_ns)
    verified = settled(record)
    live = v[1][0]
    protect = {live, previous[1][0]}
    sources = []
    recognized = False
    gh = re.fullmatch(r'\d{8}-?\d{6}-github-([a-f0-9]{8})-[a-f0-9]+', live)
    if gh:
        require(re.fullmatch(r'\d{8}-?\d{6}-github-' + gh[1] + r'[a-f0-9]{4}', v[0][0]), 'github-switch')
        recognized = True
    for job, release, old in verified:
        if release == live:
            protect.add(old)
            recognized = True
        if identify(job) not in done:
            sources.append((job, job / 'candidate/site'))
    for job, old in work_receipts(done, live, record, watched):
        protect.add(old)
        recognized = True
        sources.append((job, job / 'app/site'))
    # 未确认的发布一直保留，收据迟到时下轮再检查。
    if not recognized:
        if preview:
            health(v)
            return dict(status='preview', known=False, matches=0, removed=0)
        raise Defer('waiting-for-publication-receipt')
    health(v)
    check_receipts(v, watched)
    active_jobs = [job for job, site in sources]
    quiet(active_jobs)
    rows = []
    jobs = set()
    for job, site in sources:
        if os.path.lexists(site):
            folder(site)
            rows.extend(candidates(site, v))
        jobs.add(identify(job))
    require(len(rows) <= 60000, 'batch-limit')
    excess = retention_plan(v, protect) if recognized else {}
    check_receipts(v, watched)
    report = dict(jobs=len(jobs), matches=len(rows), bytes=sum(r[-1] for r in rows),
                  releases=len(excess), known=recognized, commits=len(verified))
    if preview:
        return dict(status='preview', removed=0, **report)
    health(v)
    quiet(active_jobs)
    for start in range(0, len(rows), 128):
        with deployment_lock():
            check_receipts(v, watched)
            for row in rows[start:start+128]:
                unlink_copy(row)
        time.sleep(0.05)
    if excess:
        with deployment_lock():
            check_receipts(v, watched)
            require(retention_plan(v, protect) == excess, 'retention-changed')
            applied = retention(v, protect, apply=True)
            require(set(applied['removed']) == set(excess), 'retention-incomplete')
        watched.pop(PUBLIC)
    health(v)
    check_receipts(v, watched)
    report.update(status='finished', removed=len(rows), at=datetime.datetime.now(datetime.timezone.utc).isoformat())
    save(dict(schema=1, version=v, done=sorted((done | jobs) & existing()), last=report))
    return report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', nargs='?', choices=('init','preview','run'), default='preview')
    mode = parser.parse_args().mode
    os.umask(0o077)
    try:
        require(os.getuid() != 0, 'non-root-only')
        s = folder(STATE)
        require(s.st_uid == os.getuid() and stat.S_IMODE(s.st_mode) == 0o700, 'state-owner')
        with contextlib.ExitStack() as stack:
            fd = os.open(STATE, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            stack.callback(os.close, fd)
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            outcome = state_machine(mode)
        print(json.dumps(outcome, sort_keys=True))
    except Defer as e:
        print(json.dumps(dict(status='deferred', reason=str(e))))
        return 0 if mode == 'run' else 2
    except Exception as e:
        # 不将文件名、回执、请求、凭证或业务内容写入系统日志。
        print(json.dumps(dict(status='stopped', reason=type(e).__name__)))
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
