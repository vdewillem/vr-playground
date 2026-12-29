#!/usr/bin/env python3
"""Exports a Claude 3D Build (Partdown project) to STL + build.json for the VR-werkbank.

  export_build.py discover --cad CAD --root ROOT --pose drive=30 [--pose ...]
      prints what each body really does in that pose (axis, point, angle or slide), measured from the kernel's own mesh
  export_build.py export --cad CAD --root ROOT --config CONFIG.json --out OUTDIR
      writes the STLs and build.json, then checks every pose in config "verify" against the kernel; exit 1 if off

CAD is the wrapper script that checks cli.mjs's checksum; ROOT holds project/ and artifact-type/.
See export.md for CONFIG. Needs numpy. Assumes one flat main.asm (no subassemblies) or a single main.part."""
import argparse,json,os,re,subprocess,sys,tempfile,hashlib
import numpy as np
DT=np.dtype([('n','<f4',3),('v','<f4',(3,3)),('a','<u2')])
def read(f):
    b=open(f,'rb').read(); return np.frombuffer(b[84:],DT,count=int.from_bytes(b[80:84],'little'))['v'].astype(float)
def write(f,v):
    a=np.zeros(len(v),DT); n=np.cross(v[:,1]-v[:,0],v[:,2]-v[:,0]); l=np.linalg.norm(n,axis=1,keepdims=True)
    a['n']=n/np.where(l==0,1,l); a['v']=v
    open(f,'wb').write(b'Coordinates in mm'.ljust(80,b'\0')+len(v).to_bytes(4,'little')+a.tobytes())
def run(a,*args):
    r=subprocess.run([a.cad,a.root+'/project',*args],capture_output=True,text=True)
    if r.returncode: sys.exit('kernel failed: '+' '.join(args)+'\n'+r.stdout[-3000:]+r.stderr[-2000:])
    return r.stdout
def whole(a,pose=None):
    f=tempfile.mktemp('.stl'); run(a,*(['--pose',pose] if pose else []),'--stl',f); v=read(f); os.remove(f); return v
def places(a):
    out=[];v=r'\[([^\]]*)\]'
    for l in run(a,'--places').splitlines():
        m=re.match(r'\S*?#(\S+) \((.*)\): origin '+v+r' mm, x '+v+', y '+v+', z '+v,l)
        if m:
            o,x,y,z=[np.array([float(c) for c in m[i].split(',')]) for i in (3,4,5,6)]
            M=np.eye(4);M[:3,0],M[:3,1],M[:3,2],M[:3,3]=x,y,z,o; out.append((m[1],m[2],M))
    if not out: sys.exit('no bodies from --places')
    return out
def app(M,v): return v@M[:3,:3].T+M[:3,3]
def parts(a):
    d=tempfile.mkdtemp();r=[]
    for n,t,M in places(a):
        f=f'{d}/{len(r)}.stl'; run(a,'--stl',f,'--body',n); r.append((n,t,M,read(f)))
    rest=whole(a); i=0; spans=[]
    for n,t,M,v in r:
        s=rest[i:i+len(v)]
        if len(s)!=len(v) or np.abs(app(M,v)-s).max()>.01: sys.exit(f'{n}: placement does not match the whole STL')
        spans.append((i,i+len(v))); i+=len(v)
    if i!=len(rest): sys.exit('whole STL holds more than the listed bodies')
    return r,rest,spans
def fit(p,q):
    p=p.reshape(-1,3);q=q.reshape(-1,3);cp,cq=p.mean(0),q.mean(0)
    U,_,Vt=np.linalg.svd((p-cp).T@(q-cq)); R=Vt.T@np.diag([1,1,np.sign(np.linalg.det(Vt.T@U.T))])@U.T
    return R,cq-R@cp
def discover(a):
    r,rest,spans=parts(a)
    for pose in a.pose:
        print('POSE',pose); w=whole(a,pose)
        for (n,*_),(i,j) in zip(r,spans):
            R,t=fit(rest[i:j],w[i:j]); ang=np.degrees(np.arccos(np.clip((np.trace(R)-1)/2,-1,1)))
            if ang<1e-3:
                L=np.linalg.norm(t); print(f'  {n}: still' if L<1e-3 else f'  {n}: slides {L:.4f} mm along {(t/L).round(4)}'); continue
            ax=np.array([R[2,1]-R[1,2],R[0,2]-R[2,0],R[1,0]-R[0,1]]);ax/=np.linalg.norm(ax)
            pt=np.linalg.lstsq(np.eye(3)-R,t-ax*(ax@t),rcond=None)[0]
            print(f'  {n}: turns {ang:.4f} deg about {ax.round(4)} through {pt.round(3)}, slide {ax@t:.4f}')
def jm(j,q):
    x=np.array(j['axis'],float);x/=np.linalg.norm(x);M=np.eye(4)
    if j['type']=='slides': M[:3,3]=x*q; return M
    c,s=np.cos(np.radians(q)),np.sin(np.radians(q));K=np.array([[0,-x[2],x[1]],[x[2],0,-x[0]],[-x[1],x[0],0]])
    o=np.array(j['origin'],float);M[:3,:3]=np.eye(3)+s*K+(1-c)*K@K;M[:3,3]=o-M[:3,:3]@o; return M
def world(js,name,q):
    """A joint's motion: parent's motion first, then its own, all in rest-pose assembly axes."""
    if not name: return np.eye(4)
    j=js[name]; r=j.get('ratio'); v=q.get(r['of'],0)*r['value'] if r else q.get(name,0)
    return world(js,j.get('parent'),q)@jm(j,v)
def shape(s):
    if 'box' in s:
        h=np.array(s['box'],float)/2; c=np.array([[x,y,z] for x in(-1,1) for y in(-1,1) for z in(-1,1)])*h
        v=c[np.array([[0,1,3],[0,3,2],[4,6,7],[4,7,5],[0,4,5],[0,5,1],[2,3,7],[2,7,6],[0,2,6],[0,6,4],[1,5,7],[1,7,3]])]
    else:
        d,h=s['cylinder'];N=96;a=np.arange(N+1)*2*np.pi/N;p=np.c_[np.cos(a),np.sin(a)]*d/2;T=[]
        for i in range(N):
            A,B=p[i],p[i+1];a0,b0,a1,b1=[*A,-h/2],[*B,-h/2],[*A,h/2],[*B,h/2]
            T+=[[a0,b0,b1],[a0,b1,a1],[[0,0,h/2],a1,b1],[[0,0,-h/2],b0,a0]]
        v=np.array(T,float)
    M=np.eye(4)
    for k,g in enumerate(s.get('turn',[0,0,0])): M=jm({'type':'turns','axis':np.eye(3)[k],'origin':[0,0,0]},g)@M
    return app(M,v)+np.array(s.get('at',[0,0,0]),float)
def export(a):
    c=json.load(open(a.config)); os.makedirs(a.out,exist_ok=True); r,rest,spans=parts(a)
    main=a.root+'/project/main.asm.txt'; src=dict(re.findall(r'use (\w+) = part\("([^"]+)"',open(main).read())) if os.path.exists(main) else {}
    seen={};bodies=[];tri=0; js={j['name']:j for j in c['joints']}
    for n,t,M,v in r:
        base=re.sub(r'\[\d+\]','',n); f=src.get(base,'main.part'); h=hashlib.sha256(v.astype('<f4').tobytes()).hexdigest()
        if h not in seen: seen[h]=f.split('.')[0]+('' if f.split('.')[0]+'.stl' not in seen.values() else '_'+h[:4])+'.stl'; write(f'{a.out}/{seen[h]}',v)
        tri+=len(v); s=open(f'{a.root}/project/{f}.txt').read(); o={**c['bodies'].get(base,{}),**c['bodies'].get(n,{})}
        g=lambda k,d:(re.search(r'^\s*'+k+r' "([^"]+)"',s,re.M) or [0,d])[1]
        bodies.append({'name':n,'label':o.pop('label',t),'stl':seen[h],'color':o.pop('color',g('color','#b8bcc2')),'material':o.pop('material',g('material','')),'matrix':[round(float(x),6)+0. for x in M.T.flatten()],'joint':o.pop('joint',None),**o})
    for x in c.get('context',[]):
        v=np.concatenate([shape(s) for s in x['shapes']]); f='context_'+x['name']+'.stl'; write(f'{a.out}/{f}',v); tri+=len(v)
        M=np.eye(4);M[:3,3]=x.get('at',[0,0,0])
        bodies.append({'name':x['name'],'label':x['label'],'stl':f,'color':x['color'],'material':x.get('material',''),'matrix':M.T.flatten().tolist(),'joint':x.get('joint'),'context':True,**({'opacity':x['opacity']} if 'opacity' in x else {})})
    out={k:c[k] for k in('title','slug','version','about')}|{'up':'z','bodies':bodies,'joints':c['joints'],'sound':c.get('sound',{})}
    json.dump(out,open(a.out+'/build.json','w'),ensure_ascii=False,indent=1)
    print(f'{a.out}: {len(bodies)} bodies, {len(set(b["stl"] for b in bodies))} STLs, {tri} triangles drawn'); bad=0
    for pose in c.get('verify',[]):
        q={k:float(v) for k,v in (p.split('=') for p in pose.split(','))}; w=whole(a,pose)
        e=max(np.abs(app(world(js,b['joint'],q)@M,v)-w[i:j]).max() for b,(n,t,M,v),(i,j) in zip(bodies,r,spans))
        print(f'  pose {pose}: largest difference from the kernel {e:.5f} mm'); bad|=e>.02
    sys.exit(int(bad))
p=argparse.ArgumentParser(description=__doc__,formatter_class=argparse.RawDescriptionHelpFormatter);p.add_argument('mode',choices=['discover','export'])
for k in('cad','root'): p.add_argument('--'+k,required=True)
p.add_argument('--pose',action='append',default=[]);p.add_argument('--config');p.add_argument('--out');a=p.parse_args()
{'discover':discover,'export':export}[a.mode](a)
