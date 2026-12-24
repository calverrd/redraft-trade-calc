// The trade finder (engines/finder.js) for one random team a league on the Tuesdays of Weeks 6, 8 and 10, from what the site knew then.
// usage: LEAGUES_DIR=... LAB_DIR=... node swaps.mjs TAG [every nth league, default 1] [first one, default 0]   (LAB_DIR/ros/{site,values}-<week>.json, wk/{sl,m}-<week>.json: the data files as they stood;
// writes LAB_DIR/swaps-TAG.jsonl)
// NO_WEEK=1: without any number for the coming week. The archived one is the week's last, which knows Friday's injury news; a Tuesday reader's gain lies between the two.
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path'; const R=path.resolve(path.dirname(new URL(import.meta.url).pathname),'../../..')+'/',LAB=process.env.LAB_DIR+'/',DIR=process.env.LEAGUES_DIR+'/',[TAG,ST=1,OFF=0]=process.argv.slice(2),J=f=>JSON.parse(fs.readFileSync(f)),SK=['QB','RB','WR','TE'];
const {makeIndex}=await import(R+'assets/js/adapters/players.js'),{syncSleeper}=await import(R+'assets/js/adapters/sleeper.js'),T=await import(R+'assets/js/engines/trade.js'),F=await import(R+'assets/js/engines/finder.js');
const index=makeIndex(J(R+'data/players.json')),posOf=i=>index.player(i)?.pos,out=fs.createWriteStream(LAB+`swaps-${TAG}.jsonl`),W=[6,8,10],ros={},vals={},wk={}; for(const w of W){ ros[w]=J(LAB+`ros/site-${w-1}.json`); vals[w]=J(LAB+`ros/values-${w-1}.json`); wk[w]={sleeper:J(LAB+`wk/sl-${w}.json`),week:J(LAB+`wk/m-${w}.json`),depth:null}; }
let seed=7; const rnd=()=>(seed=(seed*48271)%2147483647)/2147483647; let n=0,t0=Date.now();
const files=fs.readdirSync(DIR).filter(f=>f.endsWith('.gz')).sort().filter((_,i)=>i%Number(ST)===Number(OFF));
for(const f of files){ const D=JSON.parse(zlib.gunzipSync(fs.readFileSync(DIR+f))),id=f.slice(0,-8);
  for(const w of W){ const k=w-1,prev=D.matchups[k]; if(!prev?.length) continue;
    const stub=async p=>{ if(/^\/league\/\d+$/.test(p)) return {...D.league,league_id:id,status:'in_season',settings:{...D.league.settings,type:0,max_keepers:0}};
      if(p.endsWith('/rosters')) return prev.map(m=>({roster_id:m.roster_id,owner_id:'u'+m.roster_id,players:m.players||[],starters:m.starters||[],reserve:[],settings:{wins:0,losses:0}}));
      if(p.endsWith('/users')||p.endsWith('/traded_picks')||p.endsWith('/drafts')) return []; if(p==='/state/nfl') return {week:w,season:D.league.season,season_type:'regular'};
      const m=p.match(/matchups\/(\d+)$/); if(m) return Number(m[1])<=k?D.matchups[m[1]]:(D.matchups[m[1]]||[]).map(x=>({roster_id:x.roster_id,matchup_id:x.matchup_id,points:0,starters:[],starters_points:[]})); return null; };
    let state; try{ ({state}=await syncSleeper(id,{index,fetchJson:stub})); }catch(e){ break; }
    const S=state.settings,table=T.buildValueTable({ros:ros[w],values:vals[w],names:i=>index.player(i),settings:S,state,news:process.env.NO_WEEK?{}:wk[w]}),ctx={table,settings:S,discount:.2,keeper:false,vals:T.nextYearValues(table),vpd:0,state};
    const A=state.teams[Math.floor(rnd()*state.teams.length)],nw=table.proj.weeks.length; if(F.offers(A,table).length<6||nw<3) continue;
    out.write(JSON.stringify({lg:id,w,a:A.teamId,top:F.findTrades(A,state.teams,ctx).map(x=>({b:x.teamId,give:x.give,get:x.get,ia:x.mine,ib:x.theirs,gap:x.gap}))})+'\n'); }
  if(++n%25===0) console.log(n,'of',files.length,Math.round((Date.now()-t0)/1000)+'s'); }
out.end();
