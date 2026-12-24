"""Brier score, calibration and log loss, odds without and with the projected lineups. usage: python3 grade.py test   (after odds.mjs LEAGUES_DIR test)"""
import json,os,numpy as np,pandas as pd,sys
D=pd.DataFrame([json.loads(l) for l in open(f"{os.environ['LAB_DIR']}/p1-{sys.argv[1]}.jsonl")]); D=D[(D.sd>3)&(D.avg>30)]
D['b1']=(D.odds-D.made)**2; D['b2']=(D.odds2-D.made)**2; D['rec']=D.groupby(['lg','w']).wins.transform(lambda x:x.rank(pct=True)); D['b0']=(D.groupby(['w','nP','T',D.wins]).made.transform('mean')-D.made)**2
g=D.groupby('lg')[['b1','b2']].agg(['sum','count']); r=np.random.default_rng(1); a=(g['b2']['sum']-g['b1']['sum']).values; n=g['b1']['count'].values; k=r.integers(0,len(a),(4000,len(a))); x=a[k].sum(1)/n[k].sum(1)
print(len(D),'team-weeks',D.lg.nunique(),'leagues | Brier today',D.b1.mean().round(4),'new',D.b2.mean().round(4),'diff',(D.b2-D.b1).mean().round(4),np.percentile(x,[2.5,97.5]).round(4),'| record alone (fit in sample)',D.b0.mean().round(4)); print(D.groupby('w')[['b1','b2','b0']].mean().round(4).T.to_string())
for c in('odds','odds2'): D['bin']=pd.cut(D[c],[-.01,.02,.1,.25,.5,.75,.9,.98,1]); print(D.groupby('bin')[[c,'made']].mean().round(3).assign(n=D.groupby('bin').size()).T.to_string())
ll=lambda p:-(D.made*np.log(p.clip(.002,.998))+(1-D.made)*np.log((1-p).clip(.002,.998))).mean(); print('log loss',ll(D.odds).round(4),ll(D.odds2).round(4)); d=(D.odds2-D.odds).abs(); print('average move',d.mean().round(3),'moved 10+ points',(d>.1).mean().round(3))
