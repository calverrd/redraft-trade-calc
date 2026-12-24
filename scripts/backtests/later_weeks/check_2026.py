"""2026, looked at once after the weights were set: the step and the matchup on this season's rest-of-season rows (cutoffs Weeks 4-12, graded through Week 15).
usage: python3 check_2026.py   (LAB_DIR/ros26.pkl: rows like rosold.pkl's for 2026, columns rate and av)"""
from lib import *
Z=pd.read_pickle(LAB+'/ros26.pkl'); import importlib.util as iu; sp=iu.spec_from_file_location('L',REPO+'/scripts/backtests/ros_lab/ros_lab.py'); L=iu.module_from_spec(sp); sp.loader.exec_module(L); ST=[c[2:] for c in Z.columns if c.startswith('f_')]
Z['new_PPR']=L.score(Z[[f'f_{x}' for x in ST]].set_axis(ST,axis=1).assign(position=Z.position.values),'PPR').values*Z.avail2; Z['av_new']=Z.avail2; Z['season']=2026
E=pd.read_pickle(LAB+'/edges.pkl'); ed={(int(a),int(b),c,d,int(e)):x for a,b,c,d,e,x in zip(E.yr,E.t,E.tm,E.pos,E.w,E.new)}; W=fit(frame('late'))
for mode in ('late','early'):
    D=Z[(Z['mode']==mode)&(Z.k<=12)].drop(columns='mode').copy(); D=prep(D,last=lambda s:15); D['gap']=np.where(D.play,D.s-D.new_PPR,0.); D['step']=app(D,W); D['left']=17-D.k; ruled=(D.s<1)&D.play; D['plain rate']=D.new_PPR; D['old rule']=np.where(ruled,np.minimum(D.new_PPR/D.av_new.clip(lower=.01),D.new_PPR*D.left/(D.left-1)),D.new_PPR); print('\n##',mode)
    rep('everyone',D,'step','old rule'); rep('everyone',D,'step','plain rate'); q=D[ruled&(D.new_PPR>=3)]; rep('out next week, 3+ points',q,'step','old rule'); print(f"   their average: old rule {q['old rule'].mean():.1f}, step {q.step.mean():.1f}, really scored {q.y.mean():.1f}")
    if mode=='late':
        D['share']=D.new_PPR/D.groupby(['k','team','position']).new_PPR.transform('sum').clip(lower=.1); rows=[(2026,int(r.k),w,r.pid,r.position,r.new_PPR,r.step,r.share,ed.get((2026,int(r.k)+1,r.team,r.position,w),np.nan),pt.get((2026,w,r.pid),0.)) for r in D.itertuples() for w in range(int(r.k)+2,int(r.k)+5) if w<=15 and (2026,r.team,w) in tw]
        P=pd.DataFrame(rows,columns=['season','k','w','pid','position','plain rate','step','share','edge','y']).dropna(subset=['edge']); P['step + matchup']=(P.step+P.share*P.edge).clip(lower=0); S=P[P['plain rate']>=5]; rep('5+ points',S,'step + matchup','step'); rep('5+ points',S,'step + matchup','plain rate')
