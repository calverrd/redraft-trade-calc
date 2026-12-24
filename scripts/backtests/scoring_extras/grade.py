"""Squared error of league points, today's way (Sleeper's own columns) against the rates, over the scoring of the public leagues that use such stats. Prints the numbers extras.js carries.
usage: python3 grade.py   (after rows.py; LAB_DIR/scoring.json: a list of leagues' scoring_settings, nothing else about them)"""
from lib import *
EXK=set(EX_L)|set(EX_B)|{'bonus_fd_'+p.lower() for p in PO}; have=set(c[2:] for c in D if c.startswith('a_')); cnt=collections.Counter()
for sc0 in json.load(open(LAB+'/scoring.json')):
    sc={k:float(v) for k,v in sc0.items() if v and k in have}
    if any(k in EXK for k in sc): cnt[tuple(sorted(sc.items()))]+=1
FDK={'pass_fd','rush_fd','rec_fd'}|{'bonus_fd_'+p.lower() for p in PO}
def grade(T,O,lab):
    c=T.season.values*100+T.week.values; r=np.random.default_rng(1)
    for g,ks in(('any extra',EXK),('first downs',FDK)):
        so=np.zeros(len(T)); sn=so.copy(); lo=so.copy(); ln=so.copy(); re=so.copy(); K=0
        for t,n in cnt.items():
            sc=dict(t)
            if not any(k in ks for k in sc): continue
            base=sum(v*T['p_'+k].values for k,v in sc.items() if 'p_'+k in T and k not in EXK); real=sum(v*T['a_'+k].values for k,v in sc.items()); old=base+sum(v*T['p_'+k].values for k,v in sc.items() if k in EXK and 'p_'+k in T); new=base+sum(v*O[k].values for k,v in sc.items() if k in EXK)
            so+=n*(old-real)**2; sn+=n*(new-real)**2; lo+=n*old; ln+=n*new; re+=n*real; K+=n
        d=(sn-so)/K; G=pd.DataFrame({'d':d,'c':c}).groupby('c').d.agg(['sum','count']).values; b=r.integers(0,len(G),(2000,len(G))); x=G[b,0].sum(1)/G[b,1].sum(1); s=pd.Series(d).groupby(T.season.values).mean(); print(f"{lab}, {g}: {K} leagues, {len(T)} rows: {so.mean()/K:.2f} -> {sn.mean()/K:.2f}, {d.mean():+.3f} [{np.percentile(x,2.5):+.3f}, {np.percentile(x,97.5):+.3f}], seasons {(s<0).sum()}/{len(s)}; average points today {lo.mean()/K:.2f} new {ln.mean()/K:.2f} real {re.mean()/K:.2f}")
out=[]
for s in range(2021,2026): te=D[D.season==s]; out.append(est(te,fit(D[D.season<s])))
O=pd.concat(out); grade(D.loc[O.index],O,'2021-2025 walk-forward')
M=fit(D[D.season.between(2021,2025)]); T=D[(D.season==2026)&(D.week<=15)]; grade(T,est(T,M),'2026 once')
L,B=M; J={'rates':{},'odds':{}}
for (k,p),w in L.items(): J['rates'].setdefault(k,{})[p]=[round(float(x),4) for x in w]
for (k,p),(a,b) in B.items(): J['odds'].setdefault(k,{})[p]=[round(float(a),3),round(float(b),3)]
json.dump(J,open(LAB+'/extras_coef.json','w')); print(json.dumps(J))
