"""The matchup in later weeks: his share of his position group's Schedule Edge, two to four weeks out, on the site's own rest-of-season numbers.
usage: python3 matchup.py   (after step.py; LAB_DIR/edges.pkl from edges.py)"""
from lib import *
E=pd.read_pickle(LAB+'/edges.pkl'); ed={(int(a),int(b),c,d,int(e)):x for a,b,c,d,e,x in zip(E.yr,E.t,E.tm,E.pos,E.w,E.new)}; R=pd.read_pickle(LAB+'/later.pkl')
R['share']=R.new_PPR/R.groupby(['season','k','team','position']).new_PPR.transform('sum').clip(lower=.1); rows=[]
for r in R.itertuples():
    s,k=int(r.season),int(r.k)
    rows+=[(s,k,w,r.pid,r.position,r.new_PPR,r.step,r.share,ed.get((s,k+1,r.team,r.position,w),np.nan),pt.get((s,w,r.pid),0.)) for w in range(k+2,k+5) if w<=17 and (s,r.team,w) in tw]
P=pd.DataFrame(rows,columns=['season','k','w','pid','position','plain rate','step','share','edge','y']).dropna(subset=['edge']); P['step + matchup']=(P.step+P.share*P.edge).clip(lower=0); P['rate + matchup']=(P['plain rate']+P.share*P.edge).clip(lower=0); S=P[P['plain rate']>=5].copy()
rep('5+ points',S,'rate + matchup','plain rate'); rep('5+ points',S,'step + matchup','step'); rep('5+ points',S,'step + matchup','plain rate'); rep('everyone',P,'step + matchup','step')
S['m']=S.share*S.edge; S['fifth']=S.groupby('position').m.transform(lambda s:pd.qcut(s,5,labels=False)); g=S.groupby('fifth').agg(says=('m','mean'),did=('y','mean'),base=('step','mean')); print(f"easiest fifth minus hardest: says {g.says[4]-g.says[0]:.2f}, did {(g.did-g.base)[4]-(g.did-g.base)[0]:.2f}; typical move {np.abs(S.m).mean():.2f}")
