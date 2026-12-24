"""Waivers: what the site's first pick and the manager's own first pickup added to the lineup over the next four weeks, and one version of the site against another.
usage: python3 waivers.py OLD NEW   (tags of two replay.mjs runs; the same tag twice for the site against managers alone)"""
import sys; from league import *
from byweek import byweek
rd=lambda v:{(r['lg'],r['w'],r['t']):r for r in map(json.loads,open(f'{LAB}/waivers-{v}.jsonl'))}
A,B=rd(sys.argv[1]),rd(sys.argv[2]); print(len(A),len(B),'team-weeks'); out=[]
for k in sorted(set(A)&set(B)):
    a,b=A[k],B[k]; 
    x=lg(k[0]); w=k[1]; ro=x.ro[w-1].get(k[2]); free=[z for z in a['adds'] if z['free']]
    if not ro or not free: continue
    ws=[j for j in range(w,min(w+4,16))]; base={j:x.pts(ro,j) for j in ws}; memo={}
    def gain(p,first=0):
        if not p or p in ro: return 0.
        if p not in memo: memo[p]=[x.pts(ro+[p],j)-base[j] for j in ws]
        return sum(memo[p][first:])
    g=lambda q,i=0:q[i][0] if len(q)>i else None
    pa,pb=g(a['site']),g(b['site']); out.append(dict(lg=k[0],w=w,t=k[2],a=gain(pa),b=gain(pb),a_l=gain(pa,1),b_l=gain(pb,1),me=gain(free[0]['p']),same=pa==pb,na=pa is None,nb=pb is None,pra=a['site'][0][1] if a['site'] else 0,prb=b['site'][0][1] if b['site'] else 0,a3=np.mean([gain(g(a['site'],i)) for i in range(3)]),b3=np.mean([gain(g(b['site'],i)) for i in range(3)]),posa=PPOS.get(pa),posb=PPOS.get(pb)))
D=pd.DataFrame(out);
def show(lab,q):
    print(f"\n{lab}: {len(q)} team-weeks, {q.lg.nunique()} leagues; same pick {q.same.mean():.0%}; no pick old {q.na.mean():.1%} new {q.nb.mean():.1%}; 4-week gain manager {q.me.mean():.2f}, old {q.a.mean():.2f}, new {q.b.mean():.2f}; top three old {q.a3.mean():.2f} new {q.b3.mean():.2f}")
    for p,r in(('b','a'),('b_l','a_l'),('b3','a3')): print(f'   {p}-{r}: {(q[p]-q[r]).mean():+.2f}; by week',byweek(q[p]-q[r],q.w))
print('the site\'s pick minus the manager\'s first pickup, points over 4 weeks: by week',byweek(D.b-D.me,D.w)); show('all',D); show('different picks',D[~D.same]); print('positions of the pick, old',D.posa.value_counts().to_dict(),'new',D.posb.value_counts().to_dict())
D['ba']=pd.cut(D.pra,[-1,0,3,8,20,500]); print('says / did, old'); print(D.groupby('ba')[['pra','a']].mean().round(1).T.to_string()); D['bb']=pd.cut(D.prb,[-1,0,3,8,20,500]); print('says / did, new'); print(D.groupby('bb')[['prb','b']].mean().round(1).T.to_string())
