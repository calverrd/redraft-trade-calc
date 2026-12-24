"""Kickoff draft position, 2025 and 2026, from Sleeper's season projections. usage: LAB_DIR=... python3 adp.py   (writes LAB_DIR/adp.json)"""
import json,os,urllib.request as u
out={}
for y in (2025,2026):
    q="&".join(f"position%5B%5D={p}" for p in ("QB","RB","WR","TE")); d=json.load(u.urlopen(u.Request(f"https://api.sleeper.com/projections/nfl/{y}?season_type=regular&{q}&order_by=adp_ppr",headers={"User-Agent":"league research"}),timeout=60))
    out[y]={str(x["player_id"]):(x["stats"].get("adp_ppr") or 999,x["stats"].get("adp_half_ppr") or 999,x["stats"].get("adp_std") or 999,x["player"]["position"]) for x in d if x.get("stats")}
json.dump(out,open(os.environ["LAB_DIR"]+"/adp.json","w")); print({y:len(v) for y,v in out.items()})
