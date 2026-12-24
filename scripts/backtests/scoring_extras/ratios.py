"""What Sleeper projected divided by what happened, by stat and season. usage: python3 ratios.py   (after rows.py)"""
import pandas as pd,numpy as np
D=pd.read_pickle(__import__('os').environ['LAB_DIR']+'/extras.pkl'); pd.set_option('display.width',220)
print('players per season',D.groupby('season').size().to_dict()); K=['pass_fd','rush_fd','rec_fd','rush_40p','rec_40p','pass_cmp_40p','rush_td_40p','rec_td_40p','pass_td_40p','pass_int_td','pass_sack','pass_inc','pass_cmp','fum','fum_lost','rec_yd','rush_yd','pass_yd','rec','rush_att','rec_td','rush_td','pass_td','pass_int','rec_0_4','rec_5_9','rec_10_19','rec_20_29','rec_30_39']
out={}
for k in K:
    p,a='p_'+k,'a_'+k
    if p not in D: D[p]=0.
    g=D.groupby('season')[[p,a]].sum(); out[k]=(g[p]/g[a]).round(2)
print(pd.DataFrame(out).T.to_string())
