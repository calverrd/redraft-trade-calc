// The League page's playoff odds as they stood on the Tuesdays of Weeks 6, 8, 10 and 12 of 2026, without and with each team's projected lineup, and who made it.
// usage: LAB_DIR=... node odds.mjs LEAGUES_DIR TAG   (LEAGUES_DIR: one <hash>.json.gz a public league, {league, matchups: {week: rows}}; LAB_DIR/ros/site-<week>.json, LAB_DIR/wk/{sl,m}-<week>.json: the
// rest-of-season and weekly files as they stood then; writes LAB_DIR/p1-TAG.jsonl)
// NO_WEEK=1: without any number for the coming week. The archived one is the week's last, which knows Friday's injury news; a Tuesday reader's gain lies between the two.
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path'; const R=path.resolve(path.dirname(new URL(import.meta.url).pathname),'../../..')+'/',LAB=process.env.LAB_DIR+'/',[DIR0,TAG]=process.argv.slice(2),J=f=>JSON.parse(fs.readFileSync(f)),DIR=DIR0+'/';
const {makeIndex}=await import(R+'assets/js/adapters/players.js'),{syncSleeper}=await import(R+'assets/js/adapters/sleeper.js'),V=await import(R+'assets/js/engines/vorp.js'),L=await import(R+'assets/js/engines/lineup.js'),M=await import(R+'assets/js/engines/leagueMath.js');
const index=makeIndex(J(R+'data/players.json')),out=fs.createWriteStream(LAB+`p1-${TAG}.jsonl`); let n=0; const W=[6,8,10,12],ros={},news={}; for(const w of W){ ros[w]=J(LAB+`ros/site-${w-1}.json`); news[w]={sleeper:J(LAB+`wk/sl-${w}.json`),week:J(LAB+`wk/m-${w}.json`),depth:null}; }
const files=fs.readdirSync(DIR).filter(f=>f.endsWith('.gz')).sort();
for(const f of files){ const D=JSON.parse(zlib.gunzipSync(fs.readFileSync(DIR+f))),id=f.slice(0,-8);
  for(const w of W){ const k=w-1,prev=D.matchups[k]; if(!prev?.length) continue;
    // records after week k, from the results
    const rec={}; for(const m of prev) rec[m.roster_id]={wins:0,losses:0,ties:0,pf:0}; const med=!!D.league.settings.league_average_match;
    for(let x=1;x<=k;x++){ const g={},rows=D.matchups[x]||[]; for(const m of rows){ if(m.matchup_id!=null) (g[m.matchup_id]||=[]).push(m); if(rec[m.roster_id]) rec[m.roster_id].pf+=m.points||0; }
      for(const q of Object.values(g)) if(q.length===2&&rec[q[0].roster_id]&&rec[q[1].roster_id]){ const [a,b]=q,d=a.points-b.points; rec[a.roster_id][d>0?'wins':d<0?'losses':'ties']++; rec[b.roster_id][d<0?'wins':d>0?'losses':'ties']++; }
      if(med){ const s=[...rows].sort((a,b)=>b.points-a.points),h=Math.floor(s.length/2); s.forEach((m,i)=>{ if(rec[m.roster_id]) rec[m.roster_id][i<h?'wins':'losses']++; }); } }
    const stub=async p=>{ if(/^\/league\/\d+$/.test(p)) return {...D.league,league_id:id,status:'in_season',settings:{...D.league.settings,type:0,max_keepers:0,leg:w}};
      if(p.endsWith('/rosters')) return prev.map(m=>({roster_id:m.roster_id,owner_id:'u'+m.roster_id,players:m.players||[],starters:m.starters||[],reserve:[],settings:{wins:rec[m.roster_id].wins,losses:rec[m.roster_id].losses,ties:rec[m.roster_id].ties,fpts:Math.floor(rec[m.roster_id].pf),fpts_decimal:Math.round((rec[m.roster_id].pf%1)*100)}}));
      if(p.endsWith('/users')||p.endsWith('/traded_picks')||p.endsWith('/drafts')) return []; if(p==='/state/nfl') return {week:w,season:D.league.season,season_type:'regular'};
      const m=p.match(/matchups\/(\d+)$/); if(m) return Number(m[1])<=k?D.matchups[m[1]]:(D.matchups[m[1]]||[]).map(x=>({roster_id:x.roster_id,matchup_id:x.matchup_id,points:0,starters:[],starters_points:[]})); return null; };
    let state; try{ ({state}=await syncSleeper(id,{index,fetchJson:stub})); }catch(e){ console.log('skip',e.message); break; }
    if((state.settings.divisions||[]).length>1) break; const {regEnd}=V.fantasyWeeks(state.settings); if(regEnd<w||regEnd>14) break; if(state.settings.playoffs.teams>=state.teams.length) break;
    const od=M.playoffOdds(state,{sims:2000});const st2=M.projectedStrength(state,V.buildProjections({ros:ros[w],settings:state.settings,state,news:process.env.NO_WEEK?{}:news[w]})),od2=st2?M.playoffOdds(state,{sims:2000,strength:st2}):od; if(od.status!=='simulated') continue; const sc=M.teamScoring(state),proj=V.buildProjections({ros:ros[w],settings:state.settings,state,news:process.env.NO_WEEK?{}:news[w]});
    const wk=proj.weeks.filter(x=>x<=regEnd); const str=Object.fromEntries(state.teams.map(t=>[t.teamId,wk.map(x=>L.teamWeek(t.roster,i=>{const p=proj.players[i]; return p?{pos:p.pos,value:p.weekly[x]||0}:null;},state.settings.starterSlots,null).total)]));
    // the truth: final regular-season table
    const cur={}; for(const m of prev) cur[m.roster_id]={w:0,pf:0}; for(let x=1;x<=regEnd;x++){ const rows=D.matchups[x]||[],g={}; for(const m of rows){ if(cur[m.roster_id]) cur[m.roster_id].pf+=m.points||0; if(m.matchup_id!=null)(g[m.matchup_id]||=[]).push(m); } for(const q of Object.values(g)) if(q.length===2){ const d=q[0].points-q[1].points; if(cur[q[0].roster_id]) cur[q[0].roster_id].w+=d>0?1:d<0?0:.5; if(cur[q[1].roster_id]) cur[q[1].roster_id].w+=d<0?1:d>0?0:.5; } if(med){ [...rows].sort((a,b)=>b.points-a.points).slice(0,Math.floor(rows.length/2)).forEach(m=>{ if(cur[m.roster_id]) cur[m.roster_id].w++; }); } }
    const tb=Object.keys(cur).sort((a,b)=>cur[b].w-cur[a].w||cur[b].pf-cur[a].pf),nP=state.settings.playoffs.teams;
    for(const t of state.teams){ const i=t.teamId; out.write(JSON.stringify({lg:id,w,t:i,T:state.teams.length,nP,left:regEnd-k,wins:rec[i].wins+rec[i].ties/2,pf:rec[i].pf,avg:sc[i].avg,mean:sc[i].mean,sd:sc[i].sd,g:sc[i].games,str:str[i].map(x=>Math.round(x*10)/10),odds:od.odds[i].playoff,odds2:od2.odds[i].playoff,made:+(tb.indexOf(String(i))<nP),fut:Array.from({length:regEnd-k},(_,j)=>(D.matchups[w+j]||[]).find(m=>String(m.roster_id)===String(i))?.points??null)})+'\n'); } }
  if(++n%50===0) console.log(n,'of',files.length); }
out.end();
