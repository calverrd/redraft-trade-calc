"""The rates and odds (engines/extras.js), fit on any set of seasons."""
import json,gzip,glob,collections,numpy as np,pandas as pd,warnings; warnings.filterwarnings('ignore')
from sklearn.linear_model import LogisticRegression
import os; LAB=os.environ['LAB_DIR']; D=pd.read_pickle(LAB+'/extras.pkl'); D['p_rr_yd']=D.p_rush_yd+D.p_rec_yd
PO=['QB','RB','WR','TE']; EX_L={'pass_fd':('pass_yd',),'rush_fd':('rush_att','rush_yd'),'rec_fd':('rec_yd','rec'),'pass_cmp_40p':('pass_yd',),'rush_40p':('rush_yd',),'rec_40p':('rec_yd',),
 'pass_td_40p':('pass_td',),'pass_td_50p':('pass_td',),'rush_td_40p':('rush_td',),'rush_td_50p':('rush_td',),'rec_td_40p':('rec_td',),'rec_td_50p':('rec_td',),'pass_int_td':('pass_int',),
 'rec_0_4':('rec',),'rec_5_9':('rec',),'rec_10_19':('rec',),'rec_20_29':('rec',),'rec_30_39':('rec',)}
EX_B={'bonus_pass_yd_300':'pass_yd','bonus_pass_yd_400':'pass_yd','bonus_rush_yd_100':'rush_yd','bonus_rush_yd_200':'rush_yd','bonus_rec_yd_100':'rec_yd','bonus_rec_yd_200':'rec_yd','bonus_rush_rec_yd_100':'rr_yd','bonus_rush_rec_yd_200':'rr_yd','bonus_pass_cmp_25':'pass_cmp','bonus_rush_att_20':'rush_att'}
MINB={'pass_yd':100,'pass_cmp':10,'rush_yd':15,'rec_yd':15,'rr_yd':20,'rush_att':5}
def fit(tr):
    L={};Bo={}
    for k,b in EX_L.items():
        for p in PO:
            t=tr[tr.pos==p]
            if b[0]=='pass_int': t=t[t.season>=2021]
            if b[0].startswith('pass') and p!='QB': continue
            X=t[['p_'+x for x in b]].values
            if 'a_'+k not in t or not len(t) or X.sum()<20: continue
            w=np.linalg.lstsq(X,t['a_'+k].values,rcond=None)[0] if len(b)>1 else np.array([t['a_'+k].sum()/X.sum()]); L[k,p]=w
    for k,b in EX_B.items():
        for p in PO:
            t=tr[(tr.pos==p)&(tr['p_'+b]>=MINB[b])]; y=t['a_'+k]>0
            if y.sum()<8: continue
            m=LogisticRegression(C=1e6).fit(np.log(t[['p_'+b]].values),y); Bo[k,p]=(m.intercept_[0],m.coef_[0,0])
    for p in ('WR','TE'): t=tr[tr.pos==p]; L['rush_fd',p]=np.array([0.,t.a_rush_fd.sum()/t.p_rush_yd.sum()])   # too few carries for two rates
    return L,Bo
def est(d,M):
    L,Bo=M; o=pd.DataFrame(0.,index=d.index,columns=list(EX_L)+list(EX_B))
    for (k,p),w in L.items(): i=d.pos==p; o.loc[i,k]=np.clip(d.loc[i,['p_'+x for x in EX_L[k]]].values@w,0,None)
    for (k,p),(a,b) in Bo.items(): x='p_'+EX_B[k]; i=(d.pos==p)&(d[x]>=MINB[EX_B[k]]); o.loc[i,k]=1/(1+np.exp(-(a+b*np.log(d.loc[i,x]))))
    for p in PO: i=d.pos==p; o.loc[i,'bonus_fd_'+p.lower()]=o.loc[i,'rush_fd']+o.loc[i,'rec_fd']+(o.loc[i,'pass_fd'] if p=='QB' else 0)
    return o.fillna(0.)
