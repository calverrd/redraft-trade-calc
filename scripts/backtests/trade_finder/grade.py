"""What the swaps said and what they did: each side's real lineup points a week through Week 14 with and without the swap. usage: python3 grade.py TAG   (after swaps.mjs)"""
import os,sys; sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','season_replay')); from league import *
T=[json.loads(l) for l in open(f'{LAB}/swaps-{sys.argv[1]}.jsonl')]; out=[]
print(len(T),'team-weeks',len({t['lg'] for t in T}),'leagues; swaps found',np.mean([len(t['top']) for t in T]).round(2),'none',np.mean([not t['top'] for t in T]).round(3))
for r in T:
    x=lg(r['lg']); w=r['w']; a=x.ro[w-1].get(r['a']); ws=range(w,15); base=None
    if not a: continue
    base=sum(x.pts(a,j) for j in ws)
    for n,t in enumerate(r['top']):
        b=x.ro[w-1].get(t['b']); 
        if not b: continue
        a2=[p for p in a if p not in t['give']]+t['get']; b2=[p for p in b if p not in t['get']]+t['give']; out.append(dict(lg=r['lg'],w=w,n=n+1,ia=t['ia'],ib=t['ib'],da=(sum(x.pts(a2,j) for j in ws)-base)/len(ws),db=(sum(x.pts(b2,j) for j in ws)-sum(x.pts(b,j) for j in ws))/len(ws)))
D=pd.DataFrame(out); D=D[(D.ia<25)&(D.ib<25)];
def show(lab,q): a,b=boot(q.da,q.lg),boot(q.db,q.lg); print(f"{lab}: {len(q)} | me said {q.ia.mean():+.2f} did {a[0]:+.2f} [{a[1]:+.2f}, {a[2]:+.2f}] helped {(q.da>0).mean():.0%} | them said {q.ib.mean():+.2f} did {b[0]:+.2f} [{b[1]:+.2f}, {b[2]:+.2f}] helped {(q.db>0).mean():.0%} | both {((q.da>0)&(q.db>0)).mean():.0%}")
show('all shown',D)
for n in range(1,6): show(f'place {n}',D[D.n==n])
for w in(6,8,10): show(f'week {w}',D[D.w==w])
