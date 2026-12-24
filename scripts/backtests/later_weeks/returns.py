"""Players back from injury: do they need an up weight of their own? Missed the team's last game, 5+ points projected next week. Failed its bar; not shipped.
usage: python3 returns.py   (after rates.py)"""
from lib import *
D=frame('late')
def missed(s,k,p,t):
    n=0
    for w in range(k,0,-1):
        if (s,t,w) not in tw: continue
        if (s,w,p) in pt: break
        n+=1
    return n
D['miss']=[missed(int(s),int(k),p,t) for s,k,p,t in zip(D.season,D.k,D.pid,D.team)]
D['ret']=(D.miss>=1)&(D.s>=5)&(D.gap>0)&D.play
out=[]
for s in range(2022,2026):
    tr=D[D.season<s]; te=D[D.season==s].copy(); W=fit(tr); te['step']=app(te,W); q=tr[tr.ret]
    f=lambda x: float((x.gap*(x.y-x.new_PPR)).sum()/(x.gap**2).sum())
    u=f(q); us=f(q[q.miss<=2]); ul=f(q[q.miss>2]); te['R1']=np.where(te.ret,te.new_PPR+u*te.gap,te.step); te['R2']=np.where(te.ret,te.new_PPR+np.where(te.miss<=2,us,ul)*te.gap,te.step)
    print(s,'n train',len(q),'weights: all',round(u,2),'1-2',round(us,2),'3+',round(ul,2)); out.append(te)
R=pd.concat(out); q=R[R.ret]
print('return rows',len(q),'all seasons weight',round(f(D[D.ret]),2),'1-2',round(f(D[D.ret&(D.miss<=2)]),2),'3+',round(f(D[D.ret&(D.miss>2)]),2)); print('weight by position',{p:(round(f(D[D.ret&(D.position==p)]),2),int((D.ret&(D.position==p)).sum())) for p in PO})
rep('returns',q,'R1','step'); rep('returns',q,'R2','step'); rep('returns',q,'R2','R1'); rep('everyone',R,'R1','step')
print('means: rate %.2f next %.2f step %.2f R1 %.2f R2 %.2f real %.2f'%tuple(q[c].mean() for c in ['new_PPR','s','step','R1','R2','y']))
for lab,x in (('1-2 missed',q[q.miss<=2]),('3+ missed',q[q.miss>2]),('gap 5+',q[q.gap>=5])): print(lab,len(x),{c:round(x[c].mean(),2) for c in ['new_PPR','s','step','R1','R2','y']})
