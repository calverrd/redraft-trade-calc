"""Fits the direct curve on half the 2026 auctions and grades it, and the older rule at its best power, on the other half and on 2025.
usage: LAB_DIR=... python3 grade.py   (after price.mjs; prints the PRICE numbers engines/auction.js carries)"""
import os
import json,numpy as np,pandas as pd
from scipy.optimize import minimize
LAB=os.environ['LAB_DIR']; J=json.load(open(LAB+'/auc_pred.json')); AL=J['AL']; rows=[]
for d in J['out']:
    for p in d['p']: rows.append((d['id'],d['season'],d['half'],d['teams'],d['rec'],d['spots'],d['kdst'],d['starts'],d['wr'],d['rb'],d['flex'],p[0],p[1],p[2],p[3],p[4],*p[5:]))
D=pd.DataFrame(rows,columns=['id','season','half','teams','rec','spots','kdst','starts','wr','rb','flex','pid','pos','rank','pr','paid']+[f'a{a}' for a in AL]); D['fit']=(D.season==2026)&(D.half==0); D['x']=D['rank']/D.teams
T=D[D['rank']<=120].copy(); S={'fit half, 2026':T[T.fit],'test half, 2026':T[(T.season==2026)&(T.half==1)],'2025, all':T[T.season==2025]}
print('power -> average miss in $ of 200:'); print(pd.DataFrame({k:[np.abs(v[f'a{a}']-v.paid).mean() for a in AL] for k,v in S.items()},index=AL).round(2).T.to_string())
best=AL[int(np.argmin([np.abs(S['fit half, 2026'][f'a{a}']-S['fit half, 2026'].paid).mean() for a in AL]))]; print('best power on the fit half:',best)
PO=['QB','RB','WR','TE']
def direct(q,th):
    """share of the money above the $1 minimum: position weight x exp(-(rate x round)^shape), over the players bought; sums to the league's money"""
    a=np.exp(th[:4]);b=np.exp(th[4]); w=np.exp(np.r_[th[5:8],0.]); ix=q.pos.map({p:i for i,p in enumerate(PO)}).values; s=w[ix]*np.exp(-(a[ix]*q.x.values)**b); s=np.where(q['rank'].values<=q.teams.values*(q.spots.values-q.kdst.values),s,0); g=q.id.values; u,inv=np.unique(g,return_inverse=True); tot=np.bincount(inv,s); mb=1.; pool=(200*q.teams.values-q.teams.values*q.spots.values*mb); return np.where(s>0,mb+s/tot[inv]*pool,0)
F=D[D.fit]; m=(F['rank']<=120).values
loss=lambda th:np.abs(direct(F,th)[m]-F.paid.values[m]).mean()
x0=np.r_[np.log([.25]*4),0.,0,0,0]; r=minimize(loss,x0,method='Nelder-Mead',options=dict(maxiter=6000,xatol=1e-3,fatol=1e-4,adaptive=True)); r=minimize(loss,r.x,method='Nelder-Mead',options=dict(maxiter=6000,xatol=1e-4,fatol=1e-5,adaptive=True)); th=r.x; print('direct curve: rates',np.exp(th[:4]).round(3),'shape',np.exp(th[4]).round(3),'weights QB RB WR TE',np.r_[np.exp(th[5:8]),1].round(3),'fit miss',round(r.fun,3)); np.save(LAB+'/auc_th.npy',th)
D['c']=direct(D,th); D['live']=D['a1.2']; D['b']=D[f'a{best}']; T=D[D['rank']<=120]
rng=np.random.default_rng(1)
def ci(q,a,b): d=np.abs(q[a]-q.paid)-np.abs(q[b]-q.paid); g=pd.DataFrame({'d':d,'i':q.id}).groupby('i').d.mean().values; bb=g[rng.integers(0,len(g),(2000,len(g)))].mean(1); return f"{g.mean():+.2f} [{np.percentile(bb,2.5):+.2f}, {np.percentile(bb,97.5):+.2f}]"
def top(q,c,n=12): x=q[q['rank']<=250]; return (x.sort_values(c,ascending=False).groupby('id').head(n).groupby('id')[c].sum()/(200*x.groupby('id').teams.first())).mean()
for lab,q in (('test half 2026',T[(T.season==2026)&(T.half==1)]),('2025',T[T.season==2025]),('test 2026, 12 teams',T[(T.season==2026)&(T.half==1)&(T.teams==12)]),('test 2026, 10 teams',T[(T.season==2026)&(T.half==1)&(T.teams==10)]),('2025, 10 teams',T[(T.season==2025)&(T.teams==10)])):
    print(f"\n{lab}: {q.id.nunique()} drafts; miss live {np.abs(q.live-q.paid).mean():.2f}, power {best} {np.abs(q.b-q.paid).mean():.2f}, direct {np.abs(q.c-q.paid).mean():.2f} | power-live {ci(q,'b','live')} direct-live {ci(q,'c','live')} direct-power {ci(q,'c','b')}\n   money on the 12 dearest: real {top(q,'paid'):.1%}, live {top(q,'live'):.1%}, power {top(q,'b'):.1%}, direct {top(q,'c'):.1%}")
q=T[(T.season==2026)&(T.half==1)&(T.teams==12)]; q=q.assign(bk=pd.cut(q['rank'],[0,3,6,12,24,36,60,90,120])); print('\n12 teams, 2026 test: average price by ADP'); print(q.groupby('bk')[['paid','live','b','c']].mean().round(1)); print(q[q['rank']<=60].groupby('pos')[['paid','live','b','c']].mean().round(1))
D.to_pickle(LAB+'/auc_D.pkl')
