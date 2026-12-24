"""Who to drop: what the site's drop really cost against the manager's, for his own pickup. usage: python3 drops.py TAG   (a drops.mjs run)
Cost = points of the team's lineups, set by Sleeper's number each week, with nobody dropped, minus the same without him: over 4 weeks and through Week 15."""
import sys, random; from league import *
from byweek import byweek
rows=[json.loads(l) for l in open(f'{LAB}/drops-{sys.argv[1]}.jsonl')]; random.seed(1); rows=random.sample(rows,min(16000,len(rows))); out=[]; QBS={}
def pick(c,tie=.05,qb=0): m=[(i,k+(qb if PPOS.get(i)=='QB' else 0),v) for i,k,v in c]; lo=min(x[1] for x in m); return min([x for x in m if x[1]<=lo+tie],key=lambda x:(x[2],x[1],str(x[0])))[0]
for r in rows:
    x=lg(r['lg']); w=r['w']; ro=x.ro[w-1].get(r['t']); c=r['c']
    if len(c)<6 or not ro or r['d'] not in ro or r['a'] in ro: continue
    if r['lg'] not in QBS: QBS[r['lg']]=sum(p in('QB','SUPER_FLEX') for p in load(r['lg'])['league']['roster_positions'])
    B=ro+[r['a']]; full=[x.pts(B,j) for j in range(w,16)]; memo={}
    def P(d):
        if d not in memo: memo[d]=[x.pts([p for p in B if p!=d],j) for j in range(w,16)]
        return memo[d]
    last=sum(PPOS.get(p)=='QB' for p in ro)-1<=QBS[r['lg']] and PPOS.get(r['a'])!='QB'   # engines/waivers.js keepQb
    ps={'manager':r['d'],'least cost':pick(c),'site':pick(c,qb=1 if last else 0),'any QB +1':pick(c,qb=1),'ties 1':pick(c,1),'ties 4':pick(c,4),'lowest value':min(c,key=lambda z:(z[2],z[1]))[0]}
    out.append(dict(w=w,**{f'{k}|{h}':sum(full[:h])-sum(P(d)[:h]) for k,d in ps.items() for h in(4,99)}))
D=pd.DataFrame(out); print(len(D),'moves')
for h,l in((4,'4 weeks'),(99,'through Week 15')):
    print(l,{k:round(D[f'{k}|{h}'].mean(),2) for k in('manager','least cost','site')})
    for a,b in(('manager','site'),('least cost','site'),('least cost','any QB +1'),('least cost','ties 1'),('least cost','ties 4'),('least cost','lowest value')): print('   ',b,'saves over',a,byweek(D[f'{a}|{h}']-D[f'{b}|{h}'],D.w))
