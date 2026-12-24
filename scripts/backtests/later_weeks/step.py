"""Later weeks follow next week's number (engines/vorp.js LATER_W). Each season 2022-2025 by weights fit on earlier ones; prints the weights fit on all five.
usage: python3 step.py   (after rates.py; reads LAB_DIR/rosold.pkl, RAW_DIR/sleeper_all.pkl; writes LAB_DIR/later.pkl)"""
from lib import *
for mode in ('late','early'):
    D=frame(mode); out=[]
    for s in range(2022,2026): te=D[D.season==s].copy(); te['step']=app(te,fit(D[D.season<s])); out.append(te)
    R=pd.concat(out); W=fit(D); R['left']=17-R.k; ruled=(R.s<1)&R.play
    R['old rule']=np.where(ruled,np.minimum(R.new_PPR/R.av_new.clip(lower=.01),R.new_PPR*R.left/(R.left-1).clip(lower=1)),R.new_PPR); R['plain rate']=R.new_PPR   # old: the games a player ruled out will miss moved into the weeks after
    print(f"\n## {'Friday: everything as it was known then' if mode=='late' else 'Tuesday: last Friday’s ranks, but the final Sleeper number, so this one flatters'}"); print('weights (up, down):',{p:w.round(2).tolist() for p,w in W.items()})
    rep('everyone',R,'step','old rule'); rep('everyone',R,'step','plain rate'); q=R[(R.new_PPR>=3)&ruled]; rep('out next week, 3+ points',q,'step','old rule'); rep('out next week, 3+ points',q,'old rule','plain rate'); print(f"   their average: old rule {q['old rule'].mean():.1f}, step {q.step.mean():.1f}, really scored {q.y.mean():.1f}")
    rep('has a number next week',R[(R.s>=1)&R.play],'step','old rule'); rep('3+ points, has a number',R[(R.s>=1)&R.play&(R.new_PPR>=3)],'step','plain rate')
    if mode=='late': R.to_pickle(LAB+'/later.pkl')
