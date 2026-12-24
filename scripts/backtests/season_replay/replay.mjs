// The site's own Waivers list and Trade Calc on real leagues as they stood on each Tuesday, Weeks 5-13, and the pickups and trades their managers made.
// usage: LEAGUES_DIR=... LAB_DIR=... [SEASON=2025] node replay.mjs TAG [SITE_ROOT]   (another checkout to compare with; default this one. LAB_DIR/ros/{site,values}-<week>.json, ros/overall.json,
// wk/{sl,m}-<week>.json: the data files as they stood; writes LAB_DIR/waivers-TAG.jsonl and trades-TAG.jsonl)
// NO_WEEK=1: without any number for the coming week. The archived one is the week's last, which knows Friday's injury news; a Tuesday reader's gain lies between the two.
import fs from 'node:fs'; import zlib from 'node:zlib';
import path from 'node:path'; const LAB=process.env.LAB_DIR+'/',[TAG,SITE]=process.argv.slice(2),R=SITE||path.resolve(path.dirname(new URL(import.meta.url).pathname),'../../..')+'/',J=f=>JSON.parse(fs.readFileSync(f));
const {makeIndex}=await import(R+'assets/js/adapters/players.js'),{syncSleeper}=await import(R+'assets/js/adapters/sleeper.js'),T=await import(R+'assets/js/engines/trade.js'),W=await import(R+'assets/js/engines/waivers.js'),L=await import(R+'assets/js/engines/lineup.js');
const index=makeIndex(J(R+'data/players.json')),overall=J(LAB+'ros/overall.json'),SK=['QB','RB','WR','TE'],posOf=i=>index.player(i)?.pos;
const ros={},vals={}; const wk={}; for(let w=5;w<=13;w++) wk[w]={sleeper:J(LAB+`wk/sl-${w}.json`),week:J(LAB+`wk/m-${w}.json`),depth:null}; for(let k=4;k<=14;k++){vals[k]=J(LAB+`ros/values-${k}.json`); for(const m of ['site']) ros[m+k]=J(LAB+`ros/${m}-${k}.json`);}
const DIR=process.env.LEAGUES_DIR+'/',files=fs.readdirSync(DIR).filter(f=>f.endsWith('.gz')).sort();
const DAY0={2025:Date.UTC(2025,8,2,6),2026:Date.UTC(2026,8,8,6)}[process.env.SEASON||2026];   // the Tuesday before Week 1, 1 am Central
const thu=w=>DAY0+(w-1)*7*864e5+66*36e5;   // Thursday 7 pm Central of week w
const wkOf=ms=>Math.floor((ms-DAY0)/(7*864e5))+1;   // the week a move is for: Tuesday to Monday (Sleeper files Wednesday's claims under the week before)
const wo=fs.createWriteStream(LAB+`waivers-${TAG}.jsonl`),to=fs.createWriteStream(LAB+`trades-${TAG}.jsonl`); let n=0,t0=Date.now();
for(const f of files){
  const D=JSON.parse(zlib.gunzipSync(fs.readFileSync(DIR+f))),id=f.slice(0,-8);
  const ALL=Object.values(D.tx).flat().filter(t=>t.status==='complete').sort((a,b)=>a.status_updated-b.status_updated);
  for(let w=5;w<=13;w++){
    const k=w-1,prev=D.matchups[k]; if(!prev?.length) continue;
    const tx=ALL.filter(t=>wkOf(t.status_updated)===w);
    const adds=tx.filter(t=>(t.type==='waiver'||t.type==='free_agent')&&t.adds).flatMap(t=>Object.entries(t.adds).filter(([p])=>SK.includes(posOf(p))).map(([p,r])=>({p,r:String(r),at:t.status_updated,type:t.type,bid:t.settings?.waiver_bid??null})));
    const trades=w<=12?tx.filter(t=>t.type==='trade'&&t.roster_ids?.length===2&&t.adds&&!(t.draft_picks||[]).length&&!(t.waiver_budget||[]).length):[];
    if(!adds.length&&!trades.length) continue;
    const stub=async p=>{ if(/^\/league\/\d+$/.test(p)) return {...D.league,league_id:id,status:'in_season',settings:{...D.league.settings,type:0,max_keepers:0}};
      if(p.endsWith('/rosters')) return prev.map(m=>({roster_id:m.roster_id,owner_id:'u'+m.roster_id,players:m.players||[],starters:m.starters||[],reserve:[],settings:{wins:0,losses:0}}));
      if(p.endsWith('/users')||p.endsWith('/traded_picks')||p.endsWith('/drafts')) return []; if(p==='/state/nfl') return {week:w,season:D.league.season,season_type:'regular'};
      const m=p.match(/matchups\/(\d+)$/); if(m) return Number(m[1])<=k?D.matchups[m[1]]:(D.matchups[m[1]]||[]).map(x=>({roster_id:x.roster_id,matchup_id:x.matchup_id,points:0,starters:[],starters_points:[]})); return null; };
    let state; try{ ({state}=await syncSleeper(id,{index,fetchJson:stub})); }catch(e){ console.log('skip',e.message); break; }
    const tab=m=>T.buildValueTable({ros:ros[m+k],values:vals[k],names:i=>index.player(i),settings:state.settings,state,news:process.env.NO_WEEK?{}:wk[w]});
    const table=tab('site'); let ppg=null;
    if(adds.length){ const taken=new Set(state.teams.flatMap(t=>t.roster)),best=overall[k].find(i=>!taken.has(i)&&SK.includes(posOf(i))&&ros['site'+k].players[i]);
      for(const tm of state.teams){ const mine=adds.filter(a=>a.r===tm.teamId); if(!mine.length) continue;
        const top=tb=>W.waiverBoards({state,table:tb,usage:null,teamId:tm.teamId}).bids.filter(b=>SK.includes(b.r.pos)).slice(0,5).map(b=>[b.r.id,Math.round(b.gain*100)/100]);
        const base=L.rosLineupPoints(tm.roster,table.proj,state.settings.starterSlots).total,gain=p=>table.proj.players[p]?L.rosLineupPoints([...tm.roster,p],table.proj,state.settings.starterSlots).total-base:0;
        wo.write(JSON.stringify({lg:id,w,t:tm.teamId,adds:mine.map(a=>({p:a.p,early:a.at<thu(w),type:a.type,bid:a.bid,free:!taken.has(a.p),g:Math.round(gain(a.p)*100)/100})),site:top(table),ecr:best})+'\n'); } }
    if(trades.length){ const S=state.settings,v=T.nextYearValues(table);
      for(const t of trades){ const [a,b]=t.roster_ids.map(String),ga=[],gb=[]; for(const [p,r] of Object.entries(t.adds)) (String(r)===a?ga:gb).push(p); if(!ga.length||!gb.length) continue;
        const all=[...ga,...gb]; if(!all.every(p=>SK.includes(posOf(p)))) continue; const ta=state.teams.find(x=>x.teamId===a),tb=state.teams.find(x=>x.teamId===b); if(!ta||!tb||!gb.every(p=>ta.roster.includes(p))||!ga.every(p=>tb.roster.includes(p))) continue;
        const E=T.evaluateTrade(ga.map(id=>({kind:'player',id})),gb.map(id=>({kind:'player',id})),{table,settings:S,discount:.2,keeper:false,vals:v,vpd:0,state});   // side A = what team a gets
        const ia=T.lineupImpact({team:ta,give:gb,get:ga,table,settings:S}).change,ib=T.lineupImpact({team:tb,give:ga,get:gb,table,settings:S}).change;
        to.write(JSON.stringify({lg:id,w,a,b,ga,gb,gap:E.gap,rawA:E.rawA,rawB:E.rawB,mkA:ga.reduce((s,p)=>s+(table.byId.get(p)?.market||0),0),mkB:gb.reduce((s,p)=>s+(table.byId.get(p)?.market||0),0),ia,ib,weeks:table.proj.weeks.length})+'\n'); } }
  }
  if(++n%10===0) console.log(n,'of',files.length,Math.round((Date.now()-t0)/1000)+'s');
}
wo.end(); to.end(); console.log('done',n);
