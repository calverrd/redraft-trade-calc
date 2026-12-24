"""How much of a player's projection is still to come at halftime, and whether a hot first half carries on. usage: python3 halftime.py   (RAW_DIR: pbp/<season>.parquet from nflverse, db_playerids.csv, sleeper/proj/)"""
import pandas as pd,numpy as np,gzip,json
import os; RAW=os.environ['RAW_DIR']; C=['season','week','season_type','qtr','play_type','passer_player_id','rusher_player_id','receiver_player_id','passing_yards','rushing_yards','receiving_yards','complete_pass','pass_touchdown','rush_touchdown','interception','fumble_lost','fumbled_1_player_id','two_point_conv_result','td_player_id']
ids=pd.read_csv(RAW+'/db_playerids.csv',low_memory=False); g2s={g:str(int(s)) for g,s in zip(ids.gsis_id,pd.to_numeric(ids.sleeper_id,errors='coerce')) if isinstance(g,str) and pd.notna(s)}; R=[]
for y in range(2022,2027):
    p=pd.read_parquet(f'{RAW}/pbp/{y}.parquet',columns=[c for c in C if c!='season']); p=p[p.season_type=='REG']; p['h']=np.where(p.qtr<=2,1,2); a=[]
    f=lambda i,v:a.append(pd.DataFrame({'id':p[i],'w':p.week,'h':p.h,'v':v}).dropna(subset=['id']))
    f('passer_player_id',p.passing_yards.fillna(0)*.04+4*p.pass_touchdown.fillna(0)-2*p.interception.fillna(0)); f('rusher_player_id',p.rushing_yards.fillna(0)*.1+6*p.rush_touchdown.fillna(0)); f('receiver_player_id',p.receiving_yards.fillna(0)*.1+p.complete_pass.fillna(0)+6*(p.pass_touchdown.fillna(0)*(p.td_player_id==p.receiver_player_id))); f('fumbled_1_player_id',-2*p.fumble_lost.fillna(0))
    q=pd.concat(a); q=q.groupby(['id','w','h']).v.sum().unstack(fill_value=0).reset_index(); q['s']=y; R.append(q)
Q=pd.concat(R); Q['sid']=Q.id.map(g2s); P=[]
for y in range(2022,2027):
    for w in range(1,19):
        try: d=json.load(gzip.open(f'{RAW}/sleeper/proj/{y}-{w}.json.gz','rt'))
        except FileNotFoundError: continue
        P+=[(y,w,r['player_id'],r['pos'],r['stats'].get('pts_ppr') or 0) for r in d if (r['stats'].get('pts_ppr') or 0)>=5 and r['pos'] in('QB','RB','WR','TE')]
P=pd.DataFrame(P,columns=['s','w','sid','pos','p']); D=P.merge(Q[['s','w','sid',1,2]],on=['s','w','sid'],how='inner'); D['dev']=D[1]-D.p/2; print(len(D),'games; averages: projection',D.p.mean().round(2),'first half',D[1].mean().round(2),'second',D[2].mean().round(2))
for lab,q in [('all',D)]+[(k,g) for k,g in D.groupby('pos')]:
    b,*_=np.linalg.lstsq(q[['p','dev']].values,q[2].values,rcond=None); by=[np.linalg.lstsq(g[['p','dev']].values,g[2].values,rcond=None)[0] for _,g in q.groupby('s')]; print(lab,'second half =',b.round(3),'x (projection, points above half of it)','by season',[x.round(2).tolist() for x in by])
