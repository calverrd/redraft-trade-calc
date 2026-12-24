"""The odds on last season's leagues, nothing refit: making the playoffs with and without the projected lineup, the title before the playoffs (not built) and during them.
usage: LEAGUES_DIR=<2025 leagues> python3 last_season.py   (season_replay/collect.py; LAB_DIR/rosold.pkl from later_weeks/rates.py)"""
import os,sys; sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','season_replay')); from league import *
ids=pd.read_csv(RAW+'/db_playerids.csv',low_memory=False); G2S={g:str(int(s)) for g,s in zip(ids.gsis_id,pd.to_numeric(ids.sleeper_id,errors='coerce')) if isinstance(g,str) and pd.notna(s)}
Z=pd.read_pickle(LAB+'/rosold.pkl'); Z=Z[(Z.season==2025)&(Z['mode']=='early')]; RATE={}
for k,p,a,b in zip(Z.k,Z.pid,Z.new_PPR,Z.new_HALF):
    if p in G2S: RATE[(int(k),G2S[p])]=(a,b)
print('rates',len(RATE),sorted(set(k for k,_ in RATE)))
ST=dict(past=.49,now=.65,meanSd=.39,sd=.87); rng=np.random.default_rng(20261219); S=2000; rows=[]; rows2=[]
def seeds_bracket(P):   # order of play: list of rounds as seed indexes with None = bye
    n=1
    while n<P: n*=2
    o=[0]
    while len(o)<n: m=2*len(o); o=[x for s in o for x in(s,m-1-s)]
    return [x if x<P else None for x in o]
for f in sorted(glob.glob(LEAGUES+'/*.gz')):
    i=os.path.basename(f)[:-8]; L=load(i); s=L['league']['settings']; M=L['matchups']; B=L.get('bracket') or []
    if (s.get('divisions') or 0)>1 or s.get('playoff_round_type') not in(0,None) or not B: continue
    ps=s['playoff_week_start']; nP=s.get('playoff_teams') or 6; med=bool(s.get('league_average_match')); sc={k:float(v) for k,v in L['league']['scoring_settings'].items() if v}; sl=[x for x in slots(L['league']['roster_positions']) if set(x[2])&{'QB','RB','WR','TE'}]; half=(sc.get('rec') or 0)<.75
    fin=[g for g in B if g.get('p')==1]; T=[m['roster_id'] for m in M['1']]; n=len(T); ix={t:j for j,t in enumerate(T)}
    if not fin or fin[0].get('w') not in ix or nP>=n or any(len(M.get(str(w)) or [])!=n for w in range(1,ps)): continue
    champ=ix[fin[0]['w']]; made=np.zeros(n); 
    for g in B:
        for t in(g.get('t1'),g.get('t2')):
            if t in ix and not g.get('p',1) in(0,): made[ix[t]]=1
    if made.sum()!=nP: continue
    pts=np.array([[next((m['points'] or 0) for m in M[str(w)] if m['roster_id']==t) for t in T] for w in range(1,ps)])
    if (pts.mean(1)<30).any(): continue
    pr=[]
    for w in range(1,ps):
        d={}; 
        for m in M[str(w)]:
            if m.get('matchup_id') is not None: d.setdefault(m['matchup_id'],[]).append(ix[m['roster_id']])
        pr.append([p for p in d.values() if len(p)==2])
    def table(upto):
        W=np.zeros(n)
        for w in range(upto):
            for a,b in pr[w]: W[a]+=1.*(pts[w,a]>pts[w,b])+.5*(pts[w,a]==pts[w,b]); W[b]+=1.*(pts[w,b]>pts[w,a])+.5*(pts[w,a]==pts[w,b])
            if med: W[np.argsort(-pts[w],kind='stable')[:n//2]]+=1
        return W
    for w in(6,8,10,12,14):
        k=w-1
        if w>=ps: continue
        past=pts[:k]; avg=past.mean(0); lm=past.mean(); sd=np.sqrt(((past-avg)**2).sum()/(k*n-n)); mean=(past.sum(0)+4*lm)/(k+4); now=np.zeros(n)
        for m in M[str(k)]:
            rt=lambda p:(RATE.get((k,p)) or (0,0))[1 if half else 0]; now[ix[m['roster_id']]]=sum(rt(p) for p in lineup([p for p in m['players'] or [] if PPOS.get(p) in('QB','RB','WR','TE')],rt,sl))
        if (now<=0).any() or sd<3: continue
        for tag,mu0,msd,gsd in(('past',mean,sd/np.sqrt(k+4),sd),('now',mean.mean()+ST['past']*(mean-mean.mean())+ST['now']*(now-now.mean()),ST['meanSd']*sd,ST['sd']*sd)):
            mu=mu0+np.broadcast_to(msd,(n,))*rng.standard_normal((S,n)); W=np.broadcast_to(table(k),(S,n)).copy(); PF=np.broadcast_to(past.sum(0),(S,n)).copy()
            for v in range(k,ps-1):
                x=mu+gsd*rng.standard_normal((S,n)); PF+=x
                for a,b in pr[v]: aw=x[:,a]>x[:,b]; W[:,a]+=aw; W[:,b]+=~aw
                if med: r=np.argsort(np.argsort(-x,1),1); W+=r<n//2
            order=np.argsort(-(W*1e6+PF),1); br=seeds_bracket(nP); cur=np.stack([order[:,q] if q is not None else np.full(S,-1) for q in br],1); 
            while cur.shape[1]>1:
                x=mu+gsd*rng.standard_normal((S,n)); a,b=cur[:,0::2],cur[:,1::2]; xa=np.where(a>=0,np.take_along_axis(x,np.maximum(a,0),1),-1e9); xb=np.where(b>=0,np.take_along_axis(x,np.maximum(b,0),1),-1e9); cur=np.where(xa>=xb,a,b)
            po=np.zeros(n); np.add.at(po,order[:,:nP].ravel(),1/S); ti=np.bincount(cur[:,0],minlength=n)/S
            for j in range(n): rows.append((i,w,tag,j,n,nP,po[j],ti[j],made[j],float(j==champ)))
    # during the playoffs, from the real bracket
    R=max(g['r'] for g in fin); 
    for r0 in range(1,R+1):
        w=ps+r0-1
        if w>17 or not M.get(str(w)): continue
        num=weeknum(2025,w,sc); tot={}
        for m in M[str(w)]: l=lineup([p for p in m['players'] or [] if PPOS.get(p) in('QB','RB','WR','TE','K','DEF')],lambda p:num.get(p,(0,0,0))[0],slots(L['league']['roster_positions'])); tot[m['roster_id']]=sum(num.get(p,(0,0,0))[0] for p in l)
        P={}; by={g['m']:g for g in B}
        from scipy.stats import norm
        def dist(gm):   # chances of who wins game gm, seen from the Tuesday of round r0
            g=by[gm]
            def side(t,fr):
                if fr and 'w' in fr and by[fr['w']]['r']>=r0: return dist(fr['w'])
                return {t:1.}
            A,C=side(g['t1'],g.get('t1_from')),side(g['t2'],g.get('t2_from')); o={}
            for a,pa in A.items():
                for c,pc in C.items(): q=norm.cdf((tot.get(a,0)-tot.get(c,0))/np.sqrt(4.69*max(1,tot.get(a,0)+tot.get(c,0)))); o[a]=o.get(a,0)+pa*pc*q; o[c]=o.get(c,0)+pa*pc*(1-q)
            return o
        try: d=dist(fin[0]['m'])
        except KeyError: continue
        # leagues that re-seed link rounds only once they are set: skip when the future isn't linked
        if abs(sum(d.values())-1)>1e-6 or len(d)<2 or (r0<R and len(d)<=2 and r0==1): continue
        for t,q in d.items(): rows2.append((i,r0,R,t,len(d),q,float(t==fin[0]['w'])))
D=pd.DataFrame(rows,columns=['lg','w','tag','t','n','nP','po','ti','made','champ']); E=pd.DataFrame(rows2,columns=['lg','r','R','t','alive','p','won']);
def cal(p,y,b): c=pd.cut(p,b,include_lowest=True); return ' '.join(f"{a:.1%}/{q:.1%}({int(k)})" for a,q,k in pd.DataFrame({'p':p,'y':y}).groupby(c).agg(p=('p','mean'),y=('y','mean'),k=('y','size')).itertuples(index=False) if k)
print('leagues',D.lg.nunique()); X=D[D.tag=='past'].merge(D[D.tag=='now'],on=['lg','w','t'],suffixes=('','2'))
print('Y5 playoffs Brier',((X.po-X.made)**2).mean().round(4),'->',((X.po2-X.made)**2).mean().round(4),'by week',(((X.po2-X.made)**2-(X.po-X.made)**2).groupby(X.w).mean()).round(4).to_dict()); print('   said/did now',cal(X.po2,X.made,[0,.02,.1,.25,.5,.75,.9,.98,1]))
u=1/X.n; v=X.po2/X.nP; print('Y4a title Brier: 1/teams',((u-X.champ)**2).mean().round(5),'playoff odds / field',((v-X.champ)**2).mean().round(5),'past',((X.ti-X.champ)**2).mean().round(5),'now',((X.ti2-X.champ)**2).mean().round(5),'by week now-uniform',(((X.ti2-X.champ)**2-(u-X.champ)**2).groupby(X.w).mean()).round(5).to_dict(),'now-odds/field',(((X.ti2-X.champ)**2-(v-X.champ)**2).groupby(X.w).mean()).round(5).to_dict()); print('   said/did',cal(X.ti2,X.champ,[0,.01,.03,.06,.1,.15,.2,.3,.4,1]))
for r,q in E.groupby('r'): print('Y4b round',r,'leagues',q.lg.nunique(),'Brier',((q.p-q.won)**2).mean().round(4),'1/alive',((1/q.alive-q.won)**2).mean().round(4),cal(q.p,q.won,[0,.05,.1,.2,.3,.4,.5,.6,.7,1]))
# what title.mjs reads: these chances, and the numbers they came from
out={}
for (i,r),q in E.groupby(['lg','r']): out.setdefault(i,{})[int(r)]={str(t):round(p,6) for t,p in zip(q.t,q.p)}
for i in out:
    L=load(i); sc={k:float(v) for k,v in L['league']['scoring_settings'].items() if v}; ps=L['league']['settings']['playoff_week_start']; out[i]['num']={}
    for r in (1,2,3):
        w=ps+r-1
        if w<=17 and L['matchups'].get(str(w)): z=weeknum(2025,w,sc); held={p for m in L['matchups'][str(w)] for p in m['players'] or []}; out[i]['num'][r]={p:round(z[p][0],4) for p in held if p in z}
json.dump(out,open(LAB+'/title_in.json','w'))
