"""Collect public Sleeper drafts (rookie drafts of renewed dynasty leagues; redraft snake drafts), several seasons.
No names, usernames, team names or league names are stored; drafts are keyed by a one-way code. Under 1,000 calls a minute."""
import requests, threading, time, json, random, hashlib, sys, os, collections
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
RATE=float(os.environ.get('RATE',9)); MIN=float(os.environ.get('MIN',75)); random.seed(20261224)
SEEDS=[x for x in os.environ.get("SEEDS","").split(",") if x]   # league ids to start from; never written down here
TARGET={('dyn',2026):3000,('dyn',2025):1800,('dyn',2024):1800,('dyn',2023):1500,('dyn',2022):1200,('dyn',2021):900,
        ('red',2026):2200,('red',2025):1500,('red',2024):1500,('red',2023):1000}
B="https://api.sleeper.app/v1"; T0=time.time(); lk=threading.Lock(); nxt=[0.]; calls=collections.Counter(); loc=threading.local()
def get(p):
    s=getattr(loc,'s',None)
    if s is None: s=loc.s=requests.Session()
    for k in range(3):
        with lk:
            w=nxt[0]-time.time(); nxt[0]=max(time.time(),nxt[0])+1/RATE
        if w>0: time.sleep(w)
        calls['n']+=1
        try:
            r=s.get(B+p,timeout=20)
            if r.status_code==404: return None
            if r.status_code==429: calls['429']+=1; time.sleep(25*(k+1)); continue
            if r.ok: return r.json()
        except Exception: calls['err']+=1
        time.sleep(1+k)
    return None
code=lambda x:hashlib.sha256(('draftlab:'+str(x)).encode()).hexdigest()[:14]
done=collections.Counter(); seenL=set(); seenU=set(); users=collections.deque(); fh=open('raw/drafts.jsonl','a'); flk=threading.Lock()
SEASONS=sorted({s for _,s in TARGET},reverse=True)
def fmt(l):
    rp=l.get('roster_positions') or []; sc=l.get('scoring_settings') or {}; st=l.get('settings') or {}
    return dict(teams=l.get('total_rosters'),qb=rp.count('QB'),sf=rp.count('SUPER_FLEX'),te=rp.count('TE'),rb=rp.count('RB'),wr=rp.count('WR'),flex=rp.count('FLEX')+rp.count('REC_FLEX')+rp.count('WRRB_FLEX'),
        k=rp.count('K'),df=rp.count('DEF'),bn=rp.count('BN'),rec=sc.get('rec'),tep=sc.get('bonus_rec_te'),ptd=sc.get('pass_td'),bb=st.get('best_ball'),type=st.get('type'),taxi=st.get('taxi_slots'),idp=sum(x in('DL','LB','DB','IDP_FLEX','DE','DT','CB','S') for x in rp))
def draft(kind,season,l):
    did=l.get('draft_id')
    if not did: return
    d=get(f'/draft/{did}')
    if not d or d.get('status')!='complete' or d.get('type')=='auction': return
    if kind=='red' and d.get('type')!='snake': return
    p=get(f'/draft/{did}/picks')
    if not p: return
    st=d.get('settings') or {}
    rec=dict(id=code(did),kind=kind,season=season,start=d.get('start_time'),last=d.get('last_picked'),type=d.get('type'),teams=st.get('teams'),rounds=st.get('rounds'),pt=st.get('player_type'),rev=st.get('reversal_round'),timer=st.get('pick_timer'),f=fmt(l),
        picks=[[x['pick_no'],x.get('player_id'),(x.get('metadata') or {}).get('position'),1 if x.get('is_keeper') else 0,(x.get('metadata') or {}).get('years_exp'),x.get('roster_id')] for x in p])
    with flk:
        fh.write(json.dumps(rec,separators=(',',':'))+'\n'); done[(kind,season)]+=1
        for x in p:
            u=x.get('picked_by')
            if u and u not in seenU: seenU.add(u); users.append(u)
def user(u,s):
    ls=get(f'/user/{u}/leagues/nfl/{s}') or []; out=[]
    random.shuffle(ls); nr=nd=0
    for l in ls:
        i=l.get('league_id'); t=(l.get('settings') or {}).get('type')
        with flk:
            if i in seenL: continue
        if l.get('status') in('pre_draft','drafting'): continue
        if t==2 and str(l.get('previous_league_id') or '0')!='0' and nd<6: k='dyn'; nd+=1
        elif t==0 and nr<4: k='red'; nr+=1
        else: continue
        if done[(k,s)]>=TARGET.get((k,s),0): continue
        with flk: seenL.add(i)
        out.append((k,s,l))
    return out
for sd in SEEDS:
    for u in get(f'/league/{sd}/users') or []:
        if u['user_id'] not in seenU: seenU.add(u['user_id']); users.append(u['user_id'])
print('seed users',len(users),flush=True); lastp=0
with ThreadPoolExecutor(14) as ex:
    fu={}; 
    while time.time()-T0<MIN*60:
        need=[k for k in TARGET if done[k]<TARGET[k]]
        if not need: break
        while len(fu)<60 and users:
            nd=[k for k in fu.values() if k=='d']
            # pick a season still short of its target, by how short it is
            ss=collections.Counter()
            for k,s in need: ss[s]+=1-done[(k,s)]/TARGET[(k,s)]
            s=random.choices(list(ss),[v+.02 for v in ss.values()])[0]
            i=random.randrange(min(len(users),4000)); users.rotate(-i); u=users.popleft()
            fu[ex.submit(user,u,s)]='u'
            if len(nd)>200: break
        if not fu: print('out of users'); break
        dn,_=wait(list(fu),return_when=FIRST_COMPLETED,timeout=5)
        for f in dn:
            t=fu.pop(f)
            try: r=f.result()
            except Exception as e: calls['exc']+=1; continue
            if t=='u':
                for k,s,l in r: fu[ex.submit(draft,k,s,l)]='d'
        if time.time()-lastp>60:
            lastp=time.time(); fh.flush(); print(f'{(time.time()-T0)/60:.0f}m',dict(calls),{f'{a}{b}':v for (a,b),v in sorted(done.items())},'users',len(users),'q',len(fu),flush=True)
    ex.shutdown(wait=False,cancel_futures=True)
fh.close(); print('end',dict(calls),{f'{a}{b}':v for (a,b),v in sorted(done.items())},flush=True)
