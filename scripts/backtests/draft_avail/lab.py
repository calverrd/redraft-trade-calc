"""PLAN.md, tests 1 and 2. usage: lab.py dev | confirm <shape> <a> <s> [needs json]   RAW = the crawl's folder, with Sleeper's sl_<season>.json"""
import os, sys, json, ctypes, datetime as dt, numpy as np
from scipy.optimize import minimize
from scipy.special import ndtr
RAW=os.environ.get('RAW','/home/claude/lab/raw'); LIB=ctypes.CDLL(os.environ.get('RACE2_SO','/home/claude/lab/race2.so')); LIB.run2.restype=ctypes.c_long
CS=np.array([0,12,24,36,60,84,108,132],np.int32); MS=np.array([5,12,19,24,36],np.int32); ADD=24; CAP=500; rng=np.random.default_rng(20261224); PI={'QB':0,'RB':1,'WR':2,'TE':3,'K':4,'DEF':5}
CT=dt.timezone(dt.timedelta(hours=-5)); NONE=np.ones((2,6,3)); F='GNL'
def adp(y):
    d=json.load(open(f'{RAW}/sl_{y}.json')); o={}
    for k,key in((0,'adp_ppr'),(1,'adp_2qb')): o[k]=sorted((x['stats'][key],x['player_id'],PI[x['player']['position']]) for x in d if (x.get('stats') or {}).get(key,999)<400 and x['player'].get('position') in PI)
    return o
class Season:
    def __init__(s,y):
        A=adp(y); it=[]; why={}
        for l in open(f'{RAW}/drafts.jsonl'):
            try: d=json.loads(l)
            except ValueError: continue
            if d['kind']!='red' or d['season']!=y: continue
            st=dt.datetime.fromtimestamp((d['start'] or 0)/1000,CT); p=sorted(d['picks'])
            bad='teams' if not 8<=(d['teams'] or 0)<=14 else 'rounds' if (d['rounds'] or 0)<13 else 'reversal' if d['rev'] else 'keepers' if any(q[3] for q in p) else 'idp' if d['f']['idp'] else 'date' if not dt.datetime(y,8,10,tzinfo=CT)<=st<=dt.datetime(y,9,12,tzinfo=CT) else 'team' if any(q[5] is None for q in p) else 'gaps' if [q[0] for q in p]!=list(range(1,len(p)+1)) or len(p)<d['teams']*13 else ''
            why[bad]=why.get(bad,0)+1
            if not bad: it.append((d['id'],int(d['f']['sf']>0 or d['f']['qb']>1),p))
        it=[it[i] for i in rng.permutation(len(it))[:CAP]]; s.y=y; s.D=len(it); s.sf=np.array([i[1] for i in it],np.int32); s.T=np.array([len(i[2]) for i in it],np.int32); s.why=why
        s.off=np.r_[0,np.cumsum([len(A[i[1]]) for i in it])].astype(np.int32); s.toff=np.r_[0,np.cumsum(s.T)].astype(np.int32)
        s.x=np.concatenate([[a[0] for a in A[i[1]]] for i in it]).astype(float); s.pos=np.concatenate([[a[2] for a in A[i[1]]] for i in it]).astype(np.int32)
        s.pick=np.concatenate([[{q[1]:q[0] for q in i[2]}.get(a[1],0) for a in A[i[1]]] for i in it]).astype(np.int32); tm=[]
        for i in it: u={t:k for k,t in enumerate(sorted({q[5] for q in i[2]}))}; tm+=[u[q[5]] for q in i[2]]
        s.team=np.array(tm,np.int32); s.tpos=np.concatenate([[PI.get(q[2],-1) for q in i[2]] for i in it]).astype(np.int32)
    def run(s,f,a,sd,w=NONE,full=False):
        p=lambda z:z.ctypes.data_as(ctypes.c_void_p) if z is not None else None; ll=np.zeros(s.D); cn=np.zeros(s.D,ctypes.c_long); n=s.D*40*260 if full else 0
        o=[np.zeros(n,t) for t in(float,np.uint8,np.int32,np.int16,np.int16,np.float32,np.uint8)] if full else [None]*7; w=np.ascontiguousarray(w,float)
        r=LIB.run2(s.D,p(s.off),p(s.T),p(s.sf),p(s.x),p(s.pos),p(s.pick),p(s.toff),p(s.team),p(s.tpos),30,f,ctypes.c_double(a),ctypes.c_double(sd),p(w),p(CS),len(CS),p(MS),len(MS),ADD,*[p(z) for z in o],p(ll),p(cn))
        return (ll,cn,[z[:r] for z in o]) if full else (ll,cn)
def fit(bs,f,w=NONE):
    def L(v):
        a=np.exp(v[0])-.5; sd=np.exp(v[1]); 
        if a<-.4 or a>60 or not .02<sd<3: return 9
        return np.mean([(lambda l,c:l.sum()/c.sum())(*b.run(f,a,sd,w)) for b in bs])
    r=minimize(L,[np.log(1.5),np.log(.25)],method='Nelder-Mead',options=dict(xatol=.004,fatol=2e-6,maxiter=100)); return np.exp(r.x[0])-.5,np.exp(r.x[1]),r.fun
def W(v):
    w=np.ones((2,6,3)); e=np.exp(np.asarray(v)); w[0,0,1:]=e[0],e[1]; w[1,0,1:]=e[2],e[3]; w[:,3,1:]=e[4],e[5]; w[:,4,1:]=e[6]; w[:,5,1:]=e[7]; return w
def fitw(bs,f,a,sd):
    L=lambda v:np.mean([(lambda l,c:l.sum()/c.sum())(*b.run(f,a,sd,W(np.clip(v,-5,2)))) for b in bs]); v=np.array([-1.,-2,-.1,-1,-.7,-1.5,-3,-3])
    for _ in range(2): r=minimize(L,v,method='Powell',options=dict(xtol=.02,ftol=1e-6,maxiter=6)); v=np.clip(r.x,-5,2)
    return v,r.fun
loss=lambda p,y:-np.where(y,np.log(p),np.log(1-p))
def boot(g,dn,D,B=2000):
    s=np.bincount(dn,g,D); c=np.bincount(dn,minlength=D); i=np.random.default_rng(1).integers(0,D,(B,D)); return np.percentile(s[i].sum(1)/c[i].sum(1),[5,95])
def ghost(r):
    P,Y,Dn,C,M,R,Q=r; key=(Dn.astype(np.int64)<<20)|(C.astype(np.int64)<<8)|M; o=np.lexsort((R,key)); k=key[o]; st=np.r_[0,np.flatnonzero(np.diff(k))+1]; pos=np.arange(len(k))-np.repeat(st,np.diff(np.r_[st,len(k)])); g=np.zeros(len(Y),bool); g[o]=pos<M[o]; return g
def plain(r,b0,b1): _,_,_,C,M,R,_=r; sd=b0+b1*R; return np.clip(ndtr((R-C-M-.5)/sd)/np.maximum(ndtr((R-C-.5)/sd),1e-9),.005,.995)
def base(tr):
    rs=[b.run(1,1,.25,NONE,True)[2] for b in tr]; q=[np.mean([r[1][ghost(r)].mean() for r in rs]),np.mean([r[1][~ghost(r)].mean() for r in rs])]
    v=minimize(lambda v:np.mean([loss(plain(r,max(.5,v[0]),max(0,v[1])),r[1]==1).mean() for r in rs]),[3,.15],method='Nelder-Mead',options=dict(maxiter=60)).x; return q,v
def report(b,f,a,sd,q,v,w=None):
    r=b.run(f,a,sd,NONE,True)[2]; P,Y,Dn,C,M,R,Q=r; y=Y==1; g=ghost(r); l=loss(P,y); l0=loss(np.where(g,q[0],q[1]),y); l1=loss(plain(r,*v),y); e=boot(l-l0,Dn,b.D); e1=boot(l-l1,Dn,b.D)
    print(f'{b.y}: {b.D} drafts ({b.sf.sum()} superflex), rows {len(y)} | race {l.mean():.4f} | ghosts {l0.mean():.4f} gap {l.mean()-l0.mean():+.4f} [{e[0]:+.4f},{e[1]:+.4f}] | plain {l1.mean():.4f} gap {l.mean()-l1.mean():+.4f} [{e1[0]:+.4f},{e1[1]:+.4f}] | right side of 50%: {((P>.5)==y).mean():.1%} vs ghosts {(~g==y).mean():.1%}')
    if w is not None:
        P2=b.run(f,a,sd,w,True)[2][0]; l2=loss(P2,y); e=boot(l2-l,Dn,b.D); print(f'      with needs {l2.mean():.4f}, gap to the race {l2.mean()-l.mean():+.4f} [{e[0]:+.4f},{e[1]:+.4f}]; by position',{k:f'{(l2-l)[Q==i].mean():+.4f}' for k,i in PI.items()}); P=P2
    return P,y,Q
def calib(P,Y):
    b=np.minimum((P*10).astype(int),9); [print(f'  {k*10:>2}%  share {(b==k).mean():.1%}  said {P[b==k].mean():.1%}  happened {Y[b==k].mean():.1%}') for k in range(10)]
if __name__=='__main__':
    mode=sys.argv[1]; S={y:Season(y) for y in((2023,2024) if mode=='dev' else (2023,2024,2025,2026))}; print({y:(s.D,s.why) for y,s in S.items()}); dev=[S[2023],S[2024]]
    if mode=='dev':
        tot={}
        for f in range(3): o=[(fit([dev[1-i]],f)) for i in(0,1)]; ls=[(lambda l,c:l.sum()/c.sum())(*dev[i].run(f,*o[i][:2])) for i in(0,1)]; tot[f]=np.mean(ls); print(F[f],f'{tot[f]:.5f}',[f'{y}: {l:.4f} (a {k[0]:.2f} s {k[1]:.3f})' for y,l,k in zip((2023,2024),ls,o)])
        f=min(tot,key=tot.get); print('shape:',F[f])
        for i in(0,1): a,sd,_=fit([dev[1-i]],f); q,v=base([dev[1-i]]); w,_=fitw([dev[1-i]],f,a,sd); report(dev[i],f,a,sd,q,v,W(w))
        a,sd,_=fit(dev,f); w,_=fitw(dev,f,a,sd); print(f'FROZEN: {F[f]} ({f}) a {a:.4f} s {sd:.4f} needs',json.dumps([round(float(x),3) for x in w]),'multipliers',np.round(np.exp(w),2).tolist())
    else:
        f,a,sd=int(sys.argv[2]),float(sys.argv[3]),float(sys.argv[4]); w=W(json.loads(sys.argv[5])) if len(sys.argv)>5 else None; q,v=base(dev); o=[report(S[y],f,a,sd,q,v,w) for y in(2025,2026)]; calib(np.concatenate([z[0] for z in o]),np.concatenate([z[1] for z in o]))
        a2,s2,l2=fit(list(S.values()),f); print(f'all four seasons: a {a2:.4f} s {s2:.4f}'); 
        if w is not None: w2,_=fitw(list(S.values()),f,a2,s2); print('needs, all four:',np.round(np.exp(w2),3).tolist())
