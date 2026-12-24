"""The mix of past scores and projected lineup (STRENGTH in engines/leagueMath.js), and what it leaves unexplained. usage: python3 fit.py dev   (after odds.mjs LEAGUES_DIR dev)"""
import json,os,sys,numpy as np,pandas as pd
D=pd.DataFrame([json.loads(l) for l in open(f"{os.environ['LAB_DIR']}/p1-{sys.argv[1]}.jsonl")]); D=D[(D.sd>3)&(D.avg>30)]; g=D.groupby(['lg','w'])
D['n']=D.fut.map(lambda x:sum(v is not None for v in x)); D['f']=D.fut.map(lambda x:np.mean([v for v in x if v is not None]) if any(v is not None for v in x) else np.nan); D['s']=D.str.map(lambda x:np.mean(x) if len(x) else np.nan)
g=D.groupby(['lg','w']); D['fr']=(D.f-g.f.transform('mean'))/D.sd; D['pr']=(D.avg-g.avg.transform('mean'))*D.g/(D.g+4)/D.sd; D['sr']=(D.s-g.s.transform('mean'))/D.sd; D=D.dropna(subset=['fr','sr'])
A=D[['pr','sr']].values; b=np.linalg.lstsq(A,D.fr.values,rcond=None)[0]; r2=(D.fr-A@b)**2; c=np.linalg.lstsq(np.c_[np.ones(len(D)),1/D.n],r2.values,rcond=None)[0]
print(len(D),'team-weeks,',D.lg.nunique(),'leagues; past',b[0].round(3),'now',b[1].round(3),'| meanSd',np.sqrt(c[0]).round(3),'sd',np.sqrt(c[1]).round(3),'| share of real differences explained: past alone',round(1-((D.fr-D.pr)**2).sum()/(D.fr**2).sum(),3),'both',round(1-r2.sum()/(D.fr**2).sum(),3))
