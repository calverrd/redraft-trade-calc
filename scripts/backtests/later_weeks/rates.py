"""The rest-of-season projection as it stood after each of Weeks 4-14, 2021-2025, by fits on earlier seasons: ros_lab run 1 to 4, with last Friday's ranks (early) and this Friday's (late).
usage: python3 rates.py   (RAW_DIR: stats_<y>.csv, ep_<y>.csv, games.csv, injuries_<y>.csv, roster_weekly_<y>.csv, db_fpecr.parquet, db_playerids.csv; writes LAB_DIR/rosold.pkl)"""
import sys,os,json,numpy as np,pandas as pd,importlib.util as iu,warnings,tempfile; warnings.filterwarnings('ignore')
import os; REPO=os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))); R=REPO+'/scripts/backtests/ros_lab/'; RAW=os.environ['RAW_DIR']; W=os.environ['LAB_DIR']
s=iu.spec_from_file_location('L',R+'ros_lab.py'); L=iu.module_from_spec(s); s.loader.exec_module(L); L.DATA=RAW; L.SEASONS=list(range(2015,2026)); p=W+'/preds.csv.gz'
if not os.path.exists(p):
    df,tg=L.load(); K=list(range(4,15)); fr={(y,k):L.cutoff_frame(df,tg,y,k) for y in range(2016,2026) for k in (K if y>=2018 else L.CUTOFFS)}; out=[]
    for S in L.TEST:
        tr=pd.concat([fr[(y,k)] for y in range(2016,S) for k in L.CUTOFFS]); M=L.fit_models(tr,{}); out+=[L.baseline_std(tr,L.predict(M,fr[(S,k)],None,tg,{})) for k in K]; print(S,flush=True)
    pd.concat(out).to_csv(p,index=False)
sys.argv=['run4',p,RAW,RAW,W]; src=open(R+'run4.py').read().replace("HERE = os.path.dirname(os.path.abspath(__file__))",f"HERE = {R!r}").split('lines = ["# ROS lab, run 4')[0]; exec(compile(src,'run4','exec'))
res=[]
for m in('early','late'):
    D=attach(base,m); ev=D.k.isin([4,6,8,10,12,14]); D=pd.concat([apply(fit(D[(D.season<S)&ev],m),D[D.season==S],m) for S in range(2021,2026)]); D['mode']=m; res.append(D)
Z=pd.concat(res); keep=['pid','name','position','team','season','k','mode','games','ecr','tag','av_new','new_PPR','new_HALF','new_TEP6','std_pts_PPR','ros_PPR','ros_games','ros_team_games']; Z[keep].to_pickle(W+'/rosold.pkl'); print(Z.groupby(['mode','season']).size())
