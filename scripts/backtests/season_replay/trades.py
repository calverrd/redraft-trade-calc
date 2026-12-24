"""Trades: did the side the calc favored gain more lineup points through Week 14, and is the projected lineup change honest? usage: python3 trades.py OLD NEW   (tags of two replay.mjs runs)"""
import sys; from league import *
from byweek import byweek
rd=lambda v:{(r['lg'],r['w'],r['a'],r['b'],tuple(r['ga']),tuple(r['gb'])):r for r in map(json.loads,open(f'{LAB}/trades-{v}.jsonl'))}
A,B=rd(sys.argv[1]),rd(sys.argv[2]); out=[]
for k in sorted(set(A)&set(B)):
    r,z=A[k],B[k]
    x=lg(k[0]); w=r['w']; a,b=x.ro[w-1].get(r['a']),x.ro[w-1].get(r['b'])
    if not a or not b: continue
    ws=range(w,15); a2=[p for p in a if p not in r['gb']]+r['ga']; b2=[p for p in b if p not in r['ga']]+r['gb']
    da=sum(x.pts(a2,j)-x.pts(a,j) for j in ws)/len(ws); db=sum(x.pts(b2,j)-x.pts(b,j) for j in ws)/len(ws)
    out.append(dict(lg=k[0],w=w,gap=r['gap'],gapz=z['gap'],rawA=z['rawA'],rawB=z['rawB'],mkA=r['mkA'],mkB=r['mkB'],ia=r['ia']/r['weeks'],ib=r['ib']/r['weeks'],iaz=z['ia']/z['weeks'],ibz=z['ib']/z['weeks'],da=da,db=db,na=len(r['ga']),nb=len(r['gb']),ga=r['ga'],gb=r['gb']))
D=pd.DataFrame(out)
B=D[D[['ia','ib','iaz','ibz']].abs().max(axis=1)<25].copy(); B['y']=B.da-B.db; B['mk']=(B.mkA-B.mkB)/(B.mkA+B.mkB).clip(lower=1); B['imp']=B.ia-B.ib; B['impz']=B.iaz-B.ibz; B=B[B.y!=0]; print(len(B),'trades',B.lg.nunique(),'leagues')
print('the calc, share right minus half: by week',byweek((B.gap*B.y>0)*1.-.5,B.w))
def bt(v,g): d=pd.DataFrame({'v':v,'g':g}).groupby('g').v.agg(['sum','count']).values; r=np.random.default_rng(1); k=r.integers(0,len(d),(4000,len(d))); x=d[k,0].sum(1)/d[k,1].sum(1); return f"{v.mean():+.1%} [{np.percentile(x,2.5):+.1%}, {np.percentile(x,97.5):+.1%}]"
R={c:np.where(B[c]==0,.5,(B[c]*B.y>0).astype(float)) for c in('gap','mk','imp','impz')}
for c,l in(('gap','the calc'),('mk','market values alone'),('imp','projected lineup change, old'),('impz','projected lineup change, new')): print(l,'named the side that gained more:',bt(R[c],B.lg),'' if c=='gap' else '| minus the calc '+bt(R[c]-R['gap'],B.lg))
B['b']=pd.cut(B.gap.abs(),[-.01,.05,.15,.3,.5,2]); print(B.groupby('b').size().to_dict())
for b,q in B.groupby('b'): print('  gap',b,len(q),'calc right',(q.gap*q.y>0).mean().round(3),'lineup number right',(q.impz*q.y>0).mean().round(3))
dis=B[(B.gap*B.impz<0)&(B.gap.abs()>.05)]; print('they disagree',len(dis),f'({len(dis)/len(B):.0%}): lineup number right',bt((dis.impz*dis.y>0).astype(float).values,dis.lg.values))
z=lambda D:pd.concat([D[['lg','iaz','da']].set_axis(['lg','z','d'],axis=1),D[['lg','ibz','db']].set_axis(['lg','z','d'],axis=1)],ignore_index=True)
b=z(B); print('a point of projected change was worth',((b.z*b.d).sum()/(b.z**2).sum()).round(2)); b['bin']=pd.cut(b.z,[-25,-6,-4,-2,-.5,.5,2,4,6,25]); print(b.groupby('bin')[['z','d']].mean().round(2).assign(right=b.groupby('bin').apply(lambda q:((q.z*q.d)>0).mean()).round(2),n=b.groupby('bin').size()).T.to_string())
w=B[(B.iaz>.25)&(B.ibz>.25)]; print('both projected to gain',len(w),f'{len(w)/len(B):.0%}','both did',((w.da>0)&(w.db>0)).mean().round(2),'mean',w.da.mean().round(2),w.db.mean().round(2)); print('real trades: mean gain a side',pd.concat([B.da,B.db]).mean().round(2))
