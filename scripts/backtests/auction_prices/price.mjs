// The older price rule (value over replacement to a power) on every collected auction, power 0.40 to 1.35, with today's FantasyCalc value-by-position curve on that season's
// kickoff draft order. usage: LAB_DIR=... node price.mjs   (after collect.py and adp.py; writes LAB_DIR/auc_pred.json)
import fs from 'node:fs'; import path from 'node:path'; const R=path.resolve(path.dirname(new URL(import.meta.url).pathname),'../../..')+'/',LAB=process.env.LAB_DIR+'/',J=f=>JSON.parse(fs.readFileSync(f));
const A=await import(R+'assets/js/engines/auction.js'); const D=J(LAB+'auc.json'),ADP=J(LAB+'adp.json'),V=J(R+'data/values_redraft.json').formats,P=J(R+'data/players.json').p;
const M={QB:['QB',['QB']],RB:['RB',['RB']],WR:['WR',['WR']],TE:['TE',['TE']],K:['K',['K']],DEF:['DST',['DST']],FLEX:['FLEX',['RB','WR','TE']],WRRB_FLEX:['RB_WR_FLEX',['RB','WR']],REC_FLEX:['WR_TE_FLEX',['WR','TE']]};
const curve=f=>{const c={};for(const r of V[f]){const p=P[r[0]]?.[1];if(r[1]>0)(c[p]||=[]).push(r[1])}for(const p in c)c[p].sort((a,b)=>b-a);return c}; const C={0:curve('1qb-ppr0'),0.5:curve('1qb-ppr05'),1:curve('1qb-ppr1')};
const AL=[]; for(let a=.4;a<=1.351;a+=.05)AL.push(Math.round(a*100)/100); const out=[];
for(const d of D){
  const slots={}; let bn=0; for(const q of d.pos){if(q==='BN'){bn++;continue} if(!M[q])continue; const [s,e]=M[q]; (slots[s]||={slot:s,count:0,eligible:e}).count++}
  const rec=[0,.5,1].reduce((b,x)=>Math.abs(x-d.rec)<Math.abs(b-d.rec)?x:b,1),ix=rec===1?0:rec===.5?1:2, adp=Object.entries(ADP[d.season]).filter(([,v])=>v[ix]<900&&['QB','RB','WR','TE'].includes(v[3])).sort((a,b)=>a[1][ix]-b[1][ix]);
  const n={},vals=[]; adp.forEach(([id,v],i)=>{const k=n[v[3]]=(n[v[3]]||0)+1,val=C[rec][v[3]][k-1]; vals.push({id,pos:v[3],value:val||1,name:id,rank:i+1,pr:k})});
  const spots=Math.round(d.picks.length/d.teams), st=Object.values(slots),starts=st.reduce((a,x)=>a+x.count,0), settings={numTeams:d.teams,starterSlots:st,benchSlots:Math.max(1,spots-starts),auction:{budget:d.budget}};
  const rows=A.draftVorp(vals,settings,null), teams=Array.from({length:d.teams},()=>({auctionBudget:d.budget})), paid=new Map(d.picks),k=200/d.budget, B=AL.map(a=>A.baseDollars(rows,{settings,teams,alpha:a}).base);
  out.push({id:d.id,season:d.season,half:d.half,teams:d.teams,rec,spots,budget:d.budget,starts,kdst:(slots.K?.count||0)+(slots.DST?.count||0),flex:(slots.FLEX?.count||0)+(slots.RB_WR_FLEX?.count||0)+(slots.WR_TE_FLEX?.count||0),wr:slots.WR?.count||0,rb:slots.RB?.count||0,p:vals.slice(0,Math.min(vals.length,220)).map(v=>[v.id,v.pos,v.rank,v.pr,Math.round((paid.get(v.id)||0)*k*100)/100,...B.map(b=>Math.round((b.get(v.id)||0)*k*100)/100)])});
}
fs.writeFileSync(LAB+'auc_pred.json',JSON.stringify({AL,out})); console.log(out.length);
