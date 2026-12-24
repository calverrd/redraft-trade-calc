"""One row per player-week with 5+ projected PPR points, 2018-2026: Sleeper's projected stats (p_) and the real ones (a_).
usage: python3 rows.py   (RAW_DIR/sleeper/{proj,stats}/<season>-<week>.json.gz: lists of {player_id, pos, stats} from Sleeper's projections and stats; writes LAB_DIR/extras.pkl)"""
import json,gzip,collections,numpy as np,pandas as pd
import os; RAW=os.environ['RAW_DIR']; LAB=os.environ['LAB_DIR']
ld=lambda k,s,w: {r['player_id']:r for r in json.load(gzip.open(f'{RAW}/sleeper/{k}/{s}-{w}.json.gz','rt'))}
rows=[];keys=collections.Counter();akeys=collections.Counter()
for s in range(2018,2027):
    for w in range(1,19):
        try: a,b=ld('proj',s,w),ld('stats',s,w)
        except FileNotFoundError: continue
        for i,r in a.items():
            p=r['pos']; p='RB' if p=='FB' else p; st=r['stats']
            if p not in('QB','RB','WR','TE') or (st.get('pts_ppr') or 0)<5: continue
            x=b.get(i,{}).get('stats',{}); f=lambda d,t:{t+k:float(v) for k,v in d.items() if isinstance(v,(int,float)) and not k.startswith(('adp','pos_','rank','gms','tm_','penalty','def_','idp','kr','pr'))}
            keys.update(k for k,v in st.items() if v); akeys.update(k for k,v in x.items() if v); rows.append({'season':s,'week':w,'sid':i,'pos':p,**f(st,'p_'),**f(x,'a_')})
D=pd.DataFrame(rows).fillna(0.); D.to_pickle(LAB+'/extras.pkl'); print(D.shape); print('proj',[k for k,_ in keys.most_common(80)]); print('actual',[k for k,_ in akeys.most_common(140)])
