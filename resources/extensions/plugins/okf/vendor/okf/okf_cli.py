"""Workbench adapter for OKF v0.3. No external model, network or code execution."""
import argparse, contextlib, hashlib, json, os, re, sys, tempfile
from datetime import datetime, timezone
from pathlib import Path
BASE=Path(__file__).resolve().parent
sys.path.insert(0,str(BASE/'lib'))
import yaml
from reference_agent.bundle.document import OKFDocument, trust_tier, is_stale, normalize_verified
from reference_agent.viewer.generator import Concept, _extract_links, _build_graph
sys.path.insert(0,str(BASE.parent.parent/'skills/okf-consume/scripts'))
sys.path.insert(0,str(BASE.parent.parent/'skills/okf-generate/scripts'))
import scan, validate

def out(x): print(json.dumps(x,ensure_ascii=False,indent=2,default=str))
def now(): return datetime.now(timezone.utc)
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def atomic(p,text):
    p.parent.mkdir(parents=True,exist_ok=True)
    fd,tmp=tempfile.mkstemp(prefix='.okf-',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8',newline='\n') as f:
            f.write(text);f.flush();os.fsync(f.fileno())
        os.replace(tmp,p)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
def guard(root):
    if not root.is_dir(): raise ValueError('知识库目录不存在')
    for p in root.rglob('*'):
        if p.is_symlink(): raise ValueError('知识库含符号链接，拒绝操作: '+str(p.relative_to(root)))
    return root
@contextlib.contextmanager
def lock(root):
    p=root/'.wb-okf.lock'
    try: fd=os.open(p,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    except FileExistsError: raise ValueError('知识库正被另一个 CLI 写入；若进程异常退出，核实后手动移除 .wb-okf.lock')
    try:
        with os.fdopen(fd,'w') as f:f.write(str(os.getpid()))
        yield
    finally:p.unlink(missing_ok=True)
def load(p):return OKFDocument.parse(p.read_text(encoding='utf-8'))
def concept_path(root,id):
    if not id or '\\' in id or ':' in id or id.startswith('/') or any(x in ('','.', '..') or x.startswith('.') for x in id.split('/')): raise ValueError('概念 ID 必须是知识库内相对路径')
    p=root/(id if id.endswith('.md') else id+'.md')
    if p.name in ('index.md','log.md') or not p.resolve().is_relative_to(root):raise ValueError('不允许该概念路径')
    return p

def concepts(root):
    b=scan.Bundle(root); result=[]
    for p in sorted(root.rglob('*.md')):
        rel=p.relative_to(root)
        if p.name in ('index.md','log.md') or any(x.startswith('.') for x in rel.parts):continue
        m,problem=scan.read_frontmatter(p)
        if problem or not isinstance(m.get('type'),str) or not m['type'].strip():continue
        d=load(p); c=scan.describe(b,p,m,now());c.update(body=d.body,frontmatter=d.frontmatter,sha256=sha(p))
        result.append(c)
    return result

def index(root):
    # Deterministic index, no Gemini description synthesis; ignore non-concepts and hidden paths.
    cs=concepts(root); rootidx=root/'index.md'; prefix=rootidx.read_text(encoding='utf-8') if rootidx.exists() else ''
    match=re.match(r'^\ufeff?---\s*\n.*?\n---\s*\n',prefix,re.S)
    if not match:raise ValueError('根 index.md 缺少 OKF 元数据，请先 init 或修复')
    dirs={root}
    for c in cs:
        p=(root/c['path']).parent
        while p!=root:dirs.add(p);p=p.parent
    # Include existing nested indexes to clear obsolete entries, not arbitrary raw dirs.
    dirs.update(p.parent for p in root.rglob('index.md') if not any(s.startswith('.') for s in p.relative_to(root).parts))
    for d in sorted(dirs):
        groups={}
        for c in cs:
            p=root/c['path']
            if p.parent==d:groups.setdefault(str(c['type']),[]).append((c['title'],p.name,c.get('description') or ''))
        for child in sorted(dirs):
            if child!=d and child.parent==d and any((root/c['path']).is_relative_to(child) for c in cs):groups.setdefault('Subdirectories',[]).append((child.name,child.name+'/index.md',''))
        from urllib.parse import quote
        def one(x):return str(x).replace('\n',' ').replace('\r',' ').replace('[','\\[').replace(']','\\]')
        lines=[]
        for typ, entries in sorted(groups.items()):
            lines+=['# '+one(typ),'']
            for title,path,desc in sorted(entries):lines.append(f'* [{one(title)}]({quote(path,safe="/")})'+(' - '+one(desc) if desc else ''))
            lines.append('')
        content=(match.group().rstrip()+'\n\n' if d==root else '')+'\n'.join(lines)+'\n'
        if not (d/'index.md').exists() or (d/'index.md').read_text(encoding='utf-8')!=content:atomic(d/'index.md',content)
    return len(dirs)
def log(root,msg):
    p=root/'log.md'; old=p.read_text(encoding='utf-8') if p.exists() else '# Change log\n'; date=now().date().isoformat(); line='- '+msg.replace('\n',' ')+'\n'; heading='## '+date+'\n'
    if heading in old:old=old.replace(heading,heading+line,1)
    else:
        m=re.search(r'^## \d{4}-\d{2}-\d{2}\s*$',old,re.M)
        at=m.start() if m else len(old);old=old[:at].rstrip()+'\n\n'+heading+line+'\n'+old[at:]
    atomic(p,old)
def snapshot(root):
    cs=concepts(root); nodes=[]
    for c in cs:
        fm=c['frontmatter']; sources=fm.get('sources',[]);sources=[sources] if isinstance(sources,dict) else sources if isinstance(sources,list) else []
        nodes.append(Concept(id=c['id'],type=c['type'],title=c['title'],description=str(c.get('description') or ''),resource=str(c.get('resource') or ''),tags=c['tags'],body=c['body'],status=c['status'],generated=fm.get('generated') if isinstance(fm.get('generated'),dict) else {},verified=normalize_verified(fm),stale_after=str(c.get('stale_after') or ''),sources=[x for x in sources if isinstance(x,dict)],trust_tier=c['trust'],stale=c['stale'],links_to=_extract_links(c['body'],(root/c['path']).parent,root)))
    graph=_build_graph(nodes); graph.pop('bodies',None)
    # Include explicit replacement edges in addition to ordinary Markdown links.
    ids={c['id'] for c in cs}; pairs={(e['data']['source'],e['data']['target']) for e in graph['edges']}
    for c in cs:
        target=c.get('replacement_id')
        if target in ids and (c['id'],target) not in pairs:graph['edges'].append({'data':{'id':c['id']+'__replacement__'+target,'source':c['id'],'target':target,'relation':'superseded_by'}})
    checker=validate.Checker(root,now());checker.run()
    from dataclasses import asdict
    findings=[asdict(f) for f in checker.findings]
    meta=load(root/'index.md').frontmatter if (root/'index.md').exists() else {}
    logpath=root/'log.md'
    return {'format':'wb-okf-snapshot-v1','publishedAt':now().isoformat(),'bundle':meta,'concepts':cs,'graph':graph,'findings':findings,'log':logpath.read_text(encoding='utf-8') if logpath.exists() else ''}

def main():
    # Pass upstream query/validator switches through unchanged.
    if len(sys.argv)>1 and sys.argv[1] in ('scan','validate'):
        cmd=sys.argv[1];args=sys.argv[2:];
        if args and args[0] not in ('-h','--help'):guard(Path(args[0]).resolve())
        return (scan.main if cmd=='scan' else validate.main)(args)
    ap=argparse.ArgumentParser(prog='zp-okf',description='OKF v0.3 本地知识库。scan BUNDLE [官方选项]；validate BUNDLE [官方选项]。')
    sub=ap.add_subparsers(dest='cmd',required=True)
    sub.add_parser('doctor');
    p=sub.add_parser('init');p.add_argument('bundle');p.add_argument('--title',required=True);p.add_argument('--description',required=True);p.add_argument('--license')
    p=sub.add_parser('read');p.add_argument('bundle');p.add_argument('id')
    p=sub.add_parser('put');p.add_argument('bundle');p.add_argument('id');p.add_argument('--input',required=True);p.add_argument('--expect',required=True,help='new 或 read 返回的 sha256');p.add_argument('--actor',required=True,help='例如 agent:writer')
    p=sub.add_parser('index');p.add_argument('bundle')
    p=sub.add_parser('publish');p.add_argument('bundle');p.add_argument('--output',required=True,help='当前项目 artifacts/knowledge/<name>.okf.json')
    a=ap.parse_args()
    if a.cmd=='doctor':out({'ok':True,'python':sys.version.split()[0],'pyyaml':yaml.__version__,'okf_version':'0.3'});return 0
    root=Path(a.bundle).expanduser().resolve()
    if a.cmd=='init':
        root.mkdir(parents=True,exist_ok=True);guard(root)
        with lock(root):
            if any(root.iterdir()):
                if any(p.name!='.wb-okf.lock' for p in root.iterdir()):raise ValueError('init 仅允许空目录，避免覆盖已有资料')
            meta={'okf_version':'0.3','title':a.title,'description':a.description}
            if a.license:meta['license']=a.license
            atomic(root/'index.md',OKFDocument(meta,'# '+a.title).serialize());log(root,'Initialize OKF bundle')
        out({'ok':True,'bundle':str(root)});return 0
    guard(root)
    if a.cmd=='read':
        p=concept_path(root,a.id);d=load(p);out({'id':p.relative_to(root).with_suffix('').as_posix(),'sha256':sha(p),'trust':trust_tier(d.frontmatter),'stale':is_stale(d.frontmatter),'frontmatter':d.frontmatter,'body':d.body});return 0
    if a.cmd=='index':
        with lock(root):n=index(root)
        out({'ok':True,'indexes':n});return 0
    if a.cmd=='put':
        p=concept_path(root,a.id);d=load(Path(a.input));d.validate()
        if not isinstance(d.frontmatter.get('type'),str) or not d.frontmatter['type'].strip():raise ValueError('type 必须是非空字符串')
        if not re.fullmatch(r'[A-Za-z][A-Za-z0-9+.-]*:\S+',a.actor) or a.actor.startswith('human:'):raise ValueError('CLI 修改使用非 human: 的真实 actor；不能冒充人工审核')
        with lock(root):
            existing=sha(p) if p.exists() else 'new'
            if existing!=a.expect:raise ValueError('版本冲突：重新 read，合并后重试')
            old=load(p) if p.exists() else None
            if old and old.body==d.body and old.frontmatter==d.frontmatter:out({'ok':True,'unchanged':True,'sha256':existing});return 0
            # All adapter writes conservatively reset the generation epoch; verification history remains historical.
            d.frontmatter['generated']={'by':a.actor,'at':now().isoformat()}
            if old and 'verified' in old.frontmatter:d.frontmatter['verified']=old.frontmatter['verified']
            else:d.frontmatter.pop('verified',None)
            atomic(p,d.serialize());log(root,('Update ' if old else 'Add ')+a.id)
        out({'ok':True,'sha256':sha(p),'next':'运行 index 和 validate；需要展示时 publish'});return 0
    if a.cmd=='publish':
        dest=Path(a.output).expanduser().resolve()
        if not dest.name.endswith('.okf.json'):raise ValueError('输出必须为 *.okf.json，避免覆盖普通文件')
        with lock(root):data=snapshot(root);atomic(dest,json.dumps(data,ensure_ascii=False,default=str,indent=2)+'\n')
        out({'ok':True,'output':str(dest),'concepts':len(data['concepts']),'edges':len(data['graph']['edges']),'findings':len(data['findings'])});return 0
if __name__=='__main__':
    try:sys.exit(main() or 0)
    except Exception as e:print('zp-okf: '+str(e),file=sys.stderr);sys.exit(2)
