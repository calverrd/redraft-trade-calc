"""Start/sit: each week's real lineup against the site's best lineup and Sleeper's, from the same roster, in the league's own points. usage: python3 startsit.py"""
from league import *
from byweek import byweek
ids=[os.path.basename(f)[:-8] for f in glob.glob(LEAGUES+'/*.json.gz')]; rows=[]
for n,i in enumerate(ids):
    L=load(i); lg=L['league']; sc={k:float(v) for k,v in (lg['scoring_settings'] or {}).items() if v}; sl=slots(lg['roster_positions']); ps=lg['settings'].get('playoff_week_start') or 15; med=lg['settings'].get('league_average_match')
    for w in range(1,16):
        ms=L['matchups'][str(w)]; num=weeknum(2026,w,sc); real={m['roster_id']:m for m in ms}
        for m in ms:
            P=m.get('players_points') or {}; pool=[p for p in (m.get('players') or []) if PPOS.get(p) in('QB','RB','WR','TE','K','DEF')]; st=[p for p in (m.get('starters') or [])]
            if not st or not pool or not P: continue
            pts=lambda l:sum(P.get(p) or 0 for p in l); V=lambda j:(lambda p:num.get(p,(0,0,0))[j])
            A=lineup(pool,V(0),sl); B=lineup(pool,V(1),sl); H=lineup(pool,lambda p:P.get(p) or 0,sl); act=[p for p in st if p and p!='0']
            dead=sum(1 for p in act if PPOS.get(p) in('QB','RB','WR','TE') and num.get(p,(0,0,0))[2]<1)+(len(sl)-len(act)); opp=[x for x in ms if x['matchup_id']==m['matchup_id'] and x is not m and m['matchup_id'] is not None]
            rows.append(dict(lg=i,w=w,t=m['roster_id'],n=len(ms),act=pts(act),site=pts(A),sl=pts(B),best=pts(H),dead=dead,same=set(act)==set(A),ab=set(A)==set(B),diff=len(set(A)-set(act)),opp=(opp[0]['points'] if opp else np.nan),reg=w<ps,pa=sum(num.get(p,(0,0,0))[0] for p in act),ps=sum(num.get(p,(0,0,0))[0] for p in A),psl=sum(num.get(p,(0,0,0))[1] for p in B)))
P=pd.DataFrame(rows); print('leagues',P.lg.nunique(),'team-weeks',len(P))
for lab,q in (('Weeks 4-14, engaged',P[P.w.between(4,14)&(P.dead==0)]),('Weeks 4-14, all',P[P.w.between(4,14)]),('Weeks 1-3, engaged',P[P.w.between(1,3)&(P.dead==0)]),('Weeks 4-14 regular season, engaged',P[P.w.between(4,14)&(P.dead==0)&P.reg])):
    print(f"\n{lab}: {len(q)} lineups, manager {q.act.mean():.1f}, site {q.site.mean():.1f}, Sleeper {q.sl.mean():.1f}, best {q.best.mean():.1f}; same as site {q.same.mean():.1%}, site=Sleeper {q.ab.mean():.1%}, players changed {q['diff'].mean():.2f}")
    for a,b in (('site','act'),('sl','act'),('site','sl')):
        print(f'   {a}-{b}: {(q[a]-q[b]).mean():+.2f}; by week',byweek(q[a]-q[b],q.w))
    z=q[q.opp.notna()]; win=lambda c:(z[c]>z.opp)+.5*(z[c]==z.opp)
    for a in('site','sl','best'):
        print(f'   wins per 14 games, {a} minus manager: by week',byweek(14*(win(a)-win('act')),z.w))
# "Your lineup now" (engines/lineup.js lineupMoves): how much of a promised gain comes true, by its size
D=P[P.w.between(4,14)&P.reg].copy(); D['p']=D.ps-D.pa; D['r']=D.site-D.act
for l,X in(('nobody out, nobody empty',D[D.dead==0]),('all lineups',D)):
    for lo,hi in((.05,1),(1,2),(2,3),(3,4),(4,6),(6,10),(10,1e9),(1,1e9)):
        g=X[(X.p>=lo)&(X.p<hi)]; print(l,f'promised {lo}-{hi:g}:',len(g),'lineups, promised',round(g.p.mean(),2),'got',byweek(g.r,g.w),'| scored more',round((g.r[g.r!=0]>0).mean(),3))
