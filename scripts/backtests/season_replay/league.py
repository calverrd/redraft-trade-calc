"""A public league as it stood each week of 2026, and what any roster would have scored: its best lineup by Sleeper's own projection for the week, real points in the league's scoring.
Env: LEAGUES_DIR (<hash>.json.gz a league: {league, matchups, tx}), RAW_DIR (sleeper/{proj,stats}/2026-<week>.json.gz), LAB_DIR (players_nfl.json, nocons.pkl). Nothing here names a league or a person."""
import json,gzip,glob,os,numpy as np,pandas as pd,functools
RAW,LAB=os.environ['RAW_DIR'],os.environ['LAB_DIR']; REPO=os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))); LEAGUES=os.environ['LEAGUES_DIR']; SLOT={'QB':('QB',),'RB':('RB',),'WR':('WR',),'TE':('TE',),'K':('K',),'DEF':('DEF',),'FLEX':('RB','WR','TE'),'WRRB_FLEX':('RB','WR'),'REC_FLEX':('WR','TE'),'SUPER_FLEX':('QB','RB','WR','TE')}
PL=json.load(open(LAB+'/players_nfl.json')); PPOS={i:('RB' if x.get('position')=='FB' else x.get('position')) for i,x in PL.items()}
_PJ=json.load(open(REPO+'/data/players.json'))['p']; PPOS.update({i:('DEF' if r[1]=='DST' else r[1]) for i,r in _PJ.items() if r[1] in('QB','RB','WR','TE','K','DST')})   # the site's own positions win (a two-way player)
SKIP=('adp','pts_','gms','pos_adp','rank')
PPR={'pass_yd':.04,'pass_td':4,'pass_int':-2,'pass_2pt':2,'rush_yd':.1,'rush_td':6,'rush_2pt':2,'rec':1,'rec_yd':.1,'rec_td':6,'rec_2pt':2,'fum_lost':-2}
QB6={'pass_yd':.04,'pass_td':6,'pass_int':-4,'rush_yd':.1,'rush_td':6,'fum_lost':-2}
@functools.lru_cache(None)
def proj(s,w):
    """{id: (pos, {stat: value})}, Sleeper's last archived projection for the week."""
    out={}
    for r in json.load(gzip.open(f'{RAW}/sleeper/proj/{s}-{w}.json.gz','rt')):
        st={k:v for k,v in r['stats'].items() if isinstance(v,(int,float)) and v and not k.startswith(SKIP) and k!='gp'}; p=r['pos']; p='RB' if p=='FB' else p
        if r['stats'].get('pts_ppr') or p in('K','DEF'): out[r['player_id']]=(p,st,r['stats'].get('pts_std') or 0)
    return out
dot=lambda st,sc:sum(v*sc[k] for k,v in st.items() if k in sc)
_Z=pd.read_pickle(LAB+'/nocons.pkl'); _Z=_Z[_Z.season>=2022]; MIX={}
for s,w,i,m,sl in zip(_Z.season,_Z.week,_Z.sid,_Z['E+ model, ranks missing'],_Z.sl): MIX[(int(s),int(w),str(i))]=float(max(m,0)-sl)
def weeknum(s,w,sc,fix=None):
    """{id: (site, sleeper, ppr)} in a league's scoring. fix: optional replacement of the stat line (first downs)."""
    qb6=(sc.get('pass_td') or 4)>=5; out={}
    for i,(p,st,std) in proj(s,w).items():
        if p in('K','DEF'): out[i]=(std,std,std); continue
        ln=fix(i,p,st) if fix else st; sl=max(0.,dot(ln,sc)); pp=dot(st,PPR); m=MIX.get((s,w,i)); si=sl
        if pp>=1 and m is not None:
            k=max(.8,min(1.6,dot(st,QB6)/pp)) if (p=='QB' and qb6 and pp>0) else 1.; si=max(0.,sl+k*m)
        out[i]=(si,sl,pp)
    return out
def slots(rp): 
    s=[(len(SLOT[p]),j,SLOT[p]) for j,p in enumerate([p for p in rp if p not in('BN','IR','TAXI')])]; return sorted(s)
def lineup(ids,val,sl):
    """The site's rule: narrowest slots first, the best player left who fits. Returns the ids."""
    by={}
    for i in ids: by.setdefault(PPOS.get(i),[]).append(i)
    for p in by: by[p].sort(key=lambda i:(-val(i),i))
    at={p:0 for p in by}; out=[]
    for _,_,el in sl:
        b=None
        for p in el:
            if p in by and at[p]<len(by[p]):
                c=by[p][at[p]]
                if b is None or val(c)>val(b[1]): b=(p,c)
        if b: at[b[0]]+=1; out.append(b[1])
    return out
def load(i): return json.load(gzip.open(f'{LEAGUES}/{i}.json.gz','rt'))
def boot(v,g,n=2000,seed=1,w=None):
    """mean of v with groups g resampled: (mean, lo, hi)"""
    d=pd.DataFrame({'v':np.asarray(v,float),'g':np.asarray(g)}); a=d.groupby('g').v.agg(['sum','count']).values; r=np.random.default_rng(seed); k=r.integers(0,len(a),(n,len(a))); m=a[k,0].sum(1)/a[k,1].sum(1); return d.v.mean(),*np.percentile(m,[2.5,97.5])
@functools.lru_cache(None)
def stats(w): return {r['player_id']:{k:v for k,v in r['stats'].items() if isinstance(v,(int,float)) and v} for r in json.load(gzip.open(f'{RAW}/sleeper/stats/2026-{w}.json.gz','rt'))}
class Lg:
    def __init__(s,i):
        L=load(i); s.L=L; s.sc={k:float(v) for k,v in L['league']['scoring_settings'].items() if v}; s.sl=slots(L['league']['roster_positions']); s.num={}; s.act={}; s.ro={w:{str(m['roster_id']):[p for p in m['players'] or [] if PPOS.get(p) in SLOTP] for m in L['matchups'][str(w)]} for w in range(1,16)}
    def n(s,w):
        if w not in s.num: s.num[w]={k:v[1] for k,v in weeknum(2026,w,s.sc).items()}
        return s.num[w]
    def a(s,p,w):
        if (p,w) not in s.act: s.act[(p,w)]=dot(stats(w).get(p,{}),s.sc)
        return s.act[(p,w)]
    def pts(s,ids,w): n=s.n(w); return sum(s.a(p,w) for p in lineup(ids,lambda p:n.get(p,0),s.sl))
SLOTP={'QB','RB','WR','TE','K','DEF'}; G={}
def lg(i):
    if i not in G: G[i]=Lg(i)
    return G[i]
