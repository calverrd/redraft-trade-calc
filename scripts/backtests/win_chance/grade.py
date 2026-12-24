"""Fits beta and v on the first set of leagues, grades the chance to win on the second at five moments of a week. usage: python3 grade.py   (after rows.py)"""
import numpy as np,pandas as pd; from scipy.optimize import minimize; from scipy.stats import norm
import os; LAB=os.environ['LAB_DIR']; MO=['before Thursday','Sunday morning','after early games','after late games','before Monday']
def long(D): return pd.concat([pd.DataFrame({'lg':D.lg,'w':D.w,'t':t,'win':D.win,'so':D[f'sa{t}']-D[f'sb{t}'],'dr':D[f'ra{t}']-D[f'rb{t}'],'sr':D[f'ra{t}']+D[f'rb{t}'],'tot':D.ra0+D.rb0}) for t in range(5)],ignore_index=True)
A,B=(long(pd.read_pickle(f'{LAB}/g2_{t}.pkl')) for t in('dev','test')); A,B=(x[(x.sr>0)&x.tot.between(120,480)] for x in(A,B))
def P(x,D): return norm.cdf((D.so+x[0]*D.dr)/np.sqrt(x[1]*D.sr))
ll=lambda p,y:-(y*np.log(np.clip(p,1e-6,1-1e-6))+(1-y)*np.log(np.clip(1-p,1e-6,1-1e-6))).mean()
x=minimize(lambda x:ll(P(x,A),A.win),[.8,4],method='Nelder-Mead').x; print('beta',x[0].round(3),'v',x[1].round(3),len(A),len(B)); 
for t in range(5): a=A[A.t==t]; print(' alone at',MO[t],minimize(lambda z:ll(P(z,a),a.win),[.8,4],method='Nelder-Mead').x.round(3))
B['p']=P(x,B); 
for t in range(5):
    q=B[B.t==t]; p=q.p.where(q.p>=.5,1-q.p); w=q.win.where(q.p>=.5,1-q.win); b=pd.cut(p,[.5,.6,.7,.8,.9,.97,1],include_lowest=True); T=pd.DataFrame({'said':p,'did':w}).groupby(b).mean().round(3).assign(n=w.groupby(b).size()); print(f"{MO[t]}: {len(q)} games, Brier {((q.p-q.win)**2).mean():.4f}, right side {(w>.5).mean():.1%} |",' '.join(f"{r.said:.0%}/{r.did:.0%}({int(r.n)})" for r in T.itertuples()))
for lo,hi in((120,220),(220,300),(300,480)): q=B[B.tot.between(lo,hi)]; p=q.p.where(q.p>=.5,1-q.p); w=q.win.where(q.p>=.5,1-q.win); print('two teams project',lo,hi,len(q),'said',p.mean().round(3),'did',w.mean().round(3))
