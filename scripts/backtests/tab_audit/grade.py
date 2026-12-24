"""Two cases the league pages got wrong (docs/reports/tab-audit-dec24.md). A: players whose team today isn't the one they last played for, and whose schedule they were given. B: players with no game yet that
season whom Sleeper projects. usage: TAB_RAW=<fetch.py's folder> python3 grade.py > out.txt"""
import collections, json, os
import numpy as np, pandas as pd
RAW = os.environ['TAB_RAW']
POS=('QB','RB','WR','TE'); T=lambda t:{'LAR':'LA','JAC':'JAX','WSH':'WAS','OAK':'LV'}.get(t,t)
G=pd.read_csv(f'{RAW}/games.csv',low_memory=False); G=G[(G.game_type=='REG')&G.season.between(2021,2026)]
plays=collections.defaultdict(set)
for r in G.itertuples(): plays[(r.season,T(r.away_team))].add(r.week); plays[(r.season,T(r.home_team))].add(r.week)
def load(k,s,w):
    out={}
    for x in json.load(open(f'{RAW}/{k}_{s}_{w}.json')) or []:
        if (x.get('player') or {}).get('position') in POS: out[x['player_id']]=x
    return out
A=[];B=[]
for s in range(2021,2027):
    W=range(1,16 if s==2026 else 18)
    st={w:load('stats',s,w) for w in W}; pj={w:load('projections',s,w) for w in W}
    gp={w:{i for i,x in st[w].items() if (x['stats'].get('gp') or 0)>=1 and (x['stats'].get('off_snp') is None or x['stats'].get('off_snp',0)>0 or x['stats'].get('pts_ppr'))} for w in W}
    ro=pd.read_csv(f'{RAW}/roster_{s}.csv',low_memory=False,dtype={'sleeper_id':str}); ro=ro[(ro.game_type=='REG')&ro.position.isin(POS)&ro.sleeper_id.notna()]
    now={(r.sleeper_id.split('.')[0],r.week):(T(r.team),r.status) for r in ro.itertuples()}
    last={}
    for w in W:
        if w>=4:
            for i,(tm,lw) in last.items():
                n=now.get((i,w))
                if n and n[0]!=tm:
                    for a in range(0,4):
                        x=w+a
                        if x not in st: continue
                        A.append(dict(s=s,w=w,a=a,i=i,old=tm,new=n[0],old_on=x in plays[(s,tm)],new_on=x in plays[(s,n[0])],played=i in gp[x],pts=(st[x].get(i,{}).get('stats',{}) or {}).get('pts_ppr') or 0,proj=(pj[x].get(i,{}).get('stats',{}) or {}).get('pts_ppr') or 0))
            for i,x in pj[w].items():
                p=x['stats'].get('pts_ppr') or 0
                if i in last or p<1: continue
                later=[(st[y].get(i,{}).get('stats',{}) or {}).get('pts_ppr') or 0 for y in range(w+1,w+3) if y in st and T(x.get('team') or '') and y in plays[(s,T(x.get('team')))]]
                B.append(dict(s=s,w=w,i=i,pos=x['player']['position'],proj=p,act=(st[w].get(i,{}).get('stats',{}) or {}).get('pts_ppr') or 0,played=i in gp[w],later=np.mean(later) if later else np.nan,name=x['player']['first_name']+' '+x['player']['last_name']))
        for i in gp[w]: last[i]=(T(st[w][i].get('team') or ''),w)
A=pd.DataFrame(A);B=pd.DataFrame(B)
print('== A. Players whose team today is not the team they last played for (Weeks 4 on, 2021-2025 and 2026 to Week 15)')
print('player-weeks',len(A[A.a==0]),'a season',round(len(A[(A.a==0)&(A.s<2026)])/5),'| players',A.groupby('s').i.nunique().to_dict())
for a,n in ((0,'this week'),(1,'1 week out'),(2,'2 out'),(3,'3 out')):
    d=A[A.a==a]; x=d[~d.old_on&d.new_on]; y=d[d.old_on&~d.new_on]
    print(f'{n}: schedule wrong for {len(x)+len(y)} of {len(d)}. Old team off, new team on: {len(x)}, of whom {int(x.played.sum())} played, {x[x.played].pts.mean():.1f} points each (Sleeper had them at {x[x.played].proj.mean():.1f}); new team off, old team on: {len(y)}, of whom {int(y.played.sum())} played')
x=A[(A.a==0)&~A.old_on&A.new_on&(A.proj>=5)]; print('  this week, Sleeper projects 5+ and the site shows a bye:',len(x),'player-weeks, scored',round(x.pts.mean(),1),'against',round(x.proj.mean(),1),'projected')
print('== B. Players with no game yet this season whom Sleeper projects this week')
for lo,hi in ((1,5),(5,10),(10,40)):
    d=B[(B.proj>=lo)&(B.proj<hi)]; print(f'projected {lo}-{hi}: {len(d)} ({len(d[d.s<2026])/5:.0f} a season), played {d.played.mean():.0%}, projected {d.proj.mean():.1f}, scored {d.act.mean():.1f}; miss with his number {abs(d.act-d.proj).mean():.2f}, with nothing (0) {d.act.abs().mean():.2f}; next two team games {d.later.mean():.1f}')
d=B[B.proj>=5]; print('by position, 5+:',d.groupby('pos').agg(n=('proj','size'),proj=('proj','mean'),act=('act','mean')).round(1).to_dict('index')); print('by season, 5+: better with his number in',[(int(s),round(float((g.act**2).mean()-((g.act-g.proj)**2).mean()),1)) for s,g in d.groupby('s')],'(squared error saved)')
print('2026:',B[(B.s==2026)&(B.proj>=8)].sort_values('w')[['w','name','pos','proj','act']].to_string(index=False))
