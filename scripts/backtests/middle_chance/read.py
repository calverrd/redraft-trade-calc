"""How good is the guide's middle number (short of his price by less than a flop)? It is what the two odds fits leave: 1 - beats - flops.
A reading, not a test: no form is picked from it. Every season 2012-2025 is called and given odds by fits that hadn't seen it, the way fit_model.py grades its odds.
Run: python scripts/backtests/middle_chance/read.py ROWS.pkl   (history.build's rows with the mended 2020 draft places: a tuple, rows first)."""
import sys,os,pickle,math,numpy as np
sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','preseason'))
import fit_model as F, preseason as P
R=pickle.load(open(sys.argv[1],'rb')); rows=R[0]
ok=F.usable(rows)
ok=[r for r in ok if r['season']<=F.LAST_FIT]; S=sorted({r['season'] for r in ok})
for r in ok: r.setdefault('starter',False)   # fit_model's own fit_odds isn't used here
F.set_calls(ok,S,lambda y:[r for r in ok if r['season']!=y],'left_out')
for r in ok: r.setdefault('starter',False)
from sklearn.linear_model import LogisticRegression as LR
def feats(r): return P.odds_features(r['pos'],r['adp'],r['left_out'])
cls=lambda r: 2 if r['vs_price_ppr']>0 else 0 if r['vs_price_ppr']<=-P.FLOP else 1
A=[];B=[];C=[];T=[];AD=[];PO=[];SE=[]
for s in S:
    tr=[r for r in ok if r['season']!=s]; te=[r for r in ok if r['season']==s]
    X=np.array([feats(r) for r in tr]); Xt=np.array([feats(r) for r in te]); y=np.array([cls(r) for r in tr])
    f=lambda yy,X=X:LR(C=1.0,fit_intercept=False,max_iter=5000).fit(X,yy).predict_proba(Xt)[:,1]
    b,fl=f(y==2),f(y==0); A.append(np.c_[fl,1-b-fl,b])
    M=LR(C=1.0,fit_intercept=False,max_iter=5000).fit(X,y).predict_proba(Xt); B.append(M)
    # the flop chance given he falls short, times the chance he falls short
    sh=y!=2; g=LR(C=1.0,fit_intercept=False,max_iter=5000).fit(X[sh],(y[sh]==0)).predict_proba(Xt)[:,1]; C.append(np.c_[(1-b)*g,(1-b)*(1-g),b])
    T+= [cls(r) for r in te]; AD+=[r['adp'] for r in te]; PO+=[r['pos'] for r in te]; SE+=[s]*len(te)
A,B,C=map(np.vstack,(A,B,C)); T=np.array(T); AD=np.array(AD); PO=np.array(PO); SE=np.array(SE); print('players',len(T),'seasons',len(S),'ranked top',P.MAXADP)
print('leftover under 0:',int((A[:,1]<0).sum()),' under 5%:',int((A[:,1]<.05).sum()))
def ll(Q): q=np.clip(Q,1e-3,None); q=q/q.sum(1,keepdims=True); return -np.log(q[np.arange(len(T)),T])
for n,Q in (('two formulas',A),('one formula, three ways',B),('flop given short',C)):
    print(f'{n:26} log loss {ll(Q).mean():.4f}  brier3 {((Q-np.eye(3)[T])**2).sum(1).mean():.4f}')
for lo,hi in ((1,6),(6.01,12),(12.01,24),(24.01,60),(60.01,120),(120.01,200)):
    m=(AD>=lo)&(AD<=hi); print(f'picks {lo:>6}-{hi:<4} n {m.sum():4}  happened flop/short/beat',[round(100*(T[m]==k).mean()) for k in range(3)],' two',[round(100*x) for x in A[m].mean(0)],' three-way',[round(100*x) for x in B[m].mean(0)],' given',[round(100*x) for x in C[m].mean(0)])
for p in P.POS:
    for lo,hi in ((1,24),(24.01,60)):
        m=(AD>=lo)&(AD<=hi)&(PO==p); 
        if m.sum(): print(p,lo,hi,'n',m.sum(),'happened',[round(100*(T[m]==k).mean()) for k in range(3)],'two',[round(100*x) for x in A[m].mean(0)],'three-way',[round(100*x) for x in B[m].mean(0)],'given',[round(100*x) for x in C[m].mean(0)])
for n,Q in (('two',A),('three-way',B),('given',C)):
    q=np.quantile(Q[:,1],[0,.05,.15,.4,.7,.9,1]); print(n,'middle said->happened',[(round(100*Q[m,1].mean()),round(100*(T[m]==1).mean()),int(m.sum())) for m in ((Q[:,1]>=a)&(Q[:,1]<=b) for a,b in zip(q[:-1],q[1:]))])
print('---low end')
for cut in (.05,.08,.11,.14):
    m=A[:,1]<cut; print(f'under {cut}: n {m.sum()}  happened flop/short/beat',[int((T[m]==k).sum()) for k in range(3)],' two',[round(100*float(x),1) for x in A[m].mean(0)],' given',[round(100*float(x),1) for x in C[m].mean(0)],' three-way',[round(100*float(x),1) for x in B[m].mean(0)], 'pos',{p:int((PO[m]==p).sum()) for p in P.POS})
d=ll(A)-ll(C); by=[d[SE==s].sum() for s in S]; print('given v two, log loss summed by season',[round(float(x),2) for x in by],'better in',sum(x>0 for x in by),'of',len(by))
print('flop moves by more than 2 points for',int((abs(A[:,0]-C[:,0])>.02).sum()),'of',len(T))
