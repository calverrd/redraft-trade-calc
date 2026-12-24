"""Rows: every player with a rest-of-season projection after Weeks 4-14 of 2021-2025, Sleeper's number for his next game, and what he scored a team game two to five weeks out."""
import os; HERE=os.path.dirname(os.path.abspath(__file__)); REPO=os.path.dirname(os.path.dirname(os.path.dirname(HERE))); RAW=os.environ['RAW_DIR']; LAB=os.environ['LAB_DIR']
import json,gzip,numpy as np,pandas as pd,warnings; warnings.filterwarnings('ignore')
from scipy.stats import spearmanr
def frame(mode):
    """mode 'late': the rate and Sleeper's number as a Friday has them (what ships); 'early': the rate as on the Tuesday before."""
    Z=pd.read_pickle(LAB+'/rosold.pkl'); D=Z[Z['mode']==mode].drop(columns='mode').copy(); D['sid']=D.pid.map(m); D=prep(D[D.k<=14]); D['gap']=np.where(D.play,D.s-D.new_PPR,0.); return D
ids=pd.read_csv(RAW+'/db_playerids.csv',low_memory=False); m={g:str(int(s)) for g,s in zip(ids.gsis_id,pd.to_numeric(ids.sleeper_id,errors='coerce')) if isinstance(g,str) and pd.notna(s)}
S=pd.read_pickle(RAW+'/sleeper_all.pkl'); S=S[S.spos.isin(['QB','RB','WR','TE'])&(S.season>=2021)]; sl={(a,b,c):(d or 0) for a,b,c,d in zip(S.season,S.week,S.sid,S.s_pts_ppr.fillna(0))}
g=pd.read_csv(RAW+'/games.csv',low_memory=False); g=g[(g.game_type=='REG')&(g.season>=2021)]; tw={(s,t,w) for s,w,h,a in zip(g.season,g.week,g.home_team,g.away_team) for t in(h,a)}
st=pd.concat([pd.read_csv(RAW+f'/stats_{y}.csv',low_memory=False,usecols=['player_id','season','week','season_type','fantasy_points_ppr']) for y in range(2021,2027)]); st=st[st.season_type=='REG']; pt={(a,b,c):d for a,b,c,d in zip(st.season,st.week,st.player_id,st.fantasy_points_ppr)}
def target(s,k,p,t,last=17):
    ws=[w for w in range(k+2,min(k+5,last)+1) if (s,t,w) in tw]; return (sum(pt.get((s,w,p),0) for w in ws)/len(ws),len(ws)) if ws else (np.nan,0)
def prep(D,last=lambda s:17):
    y=[target(s,k,p,t,last(s)) for s,k,p,t in zip(D.season.astype(int),D.k.astype(int),D.pid,D.team)]; D['y']=[a for a,_ in y]; D['n']=[b for _,b in y]
    D['play']=[(s,t,k+1) in tw for s,k,t in zip(D.season.astype(int),D.k.astype(int),D.team)]; D['s']=[sl.get((s,k+1,i),0.) for s,k,i in zip(D.season.astype(int),D.k.astype(int),D.sid)]; return D[D.n>0].copy()
PO=['QB','RB','WR','TE']
def fit(tr):
    W={}
    for p in PO: t=tr[(tr.position==p)&tr.play]; A=np.c_[t.gap.clip(lower=0),t.gap.clip(upper=0)]; W[p]=np.linalg.lstsq(A,t.y-t.new_PPR,rcond=None)[0]
    return W
def app(d,W): w=np.array([W[p] for p in d.position]); return (d.new_PPR+w[:,0]*d.gap.clip(lower=0)+w[:,1]*d.gap.clip(upper=0)).clip(lower=0)
def rep(lab,q,a,b):
    d=(q[a]-q.y)**2-(q[b]-q.y)**2; c=q.season*100+q.k; G=pd.DataFrame({'d':d,'c':c}).groupby('c').d.agg(['sum','count']).values; r=np.random.default_rng(1); k=r.integers(0,len(G),(2000,len(G))); x=G[k,0].sum(1)/G[k,1].sum(1); s=d.groupby(q.season).mean()
    print(f"{lab}, {a} against {b}: n {len(q)}, squared error {d.mean():+.3f} [{np.percentile(x,2.5):+.3f}, {np.percentile(x,97.5):+.3f}] of {((q[b]-q.y)**2).mean():.1f}, seasons better {(s<0).sum()} of {len(s)} | "+' '.join(f"{p} {d[q.position==p].mean():+.2f}" for p in PO))
