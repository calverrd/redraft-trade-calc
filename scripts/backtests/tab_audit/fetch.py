"""Raw files for grade.py: Sleeper's archived weekly projections and results, nflverse's weekly rosters and schedule. 2026 stops at Week 15: Weeks 16-18 stay unopened.
usage: TAB_RAW=<folder outside the repo> python3 fetch.py"""
import os, time, urllib.request as u
from concurrent.futures import ThreadPoolExecutor
RAW = os.environ['TAB_RAW']; os.makedirs(RAW, exist_ok=True)


def get(url,f):
    if os.path.exists(f) and os.path.getsize(f)>0: return
    for i in range(3):
        try: d=u.urlopen(u.Request(url,headers={'User-Agent':'league research'}),timeout=60).read(); open(f,'wb').write(d); return
        except Exception as e: err=e; time.sleep(1+i)
    print('failed',f,err)
J=[]
for s in range(2021,2027):
    J.append((f'https://github.com/nflverse/nflverse-data/releases/download/weekly_rosters/roster_weekly_{s}.csv',f'{RAW}/roster_{s}.csv'))
    for w in range(1,(16 if s==2026 else 19)):   # 2026 Weeks 16-18 stay unopened
        for k in ('projections','stats'):
            J.append((f'https://api.sleeper.com/{k}/nfl/{s}/{w}?season_type=regular&position[]=QB&position[]=RB&position[]=WR&position[]=TE',f'{RAW}/{k}_{s}_{w}.json'))
J.append(('https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv', f'{RAW}/games.csv'))
with ThreadPoolExecutor(6) as p: list(p.map(lambda a:get(*a),J))
print(len(J),'files',len(os.listdir(RAW)))
