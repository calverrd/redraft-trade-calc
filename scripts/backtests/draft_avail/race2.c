/* The race with needs (PLAN.md). Rows for every draft, c and m. */
#include <math.h>
#include <stdlib.h>
#include <string.h>
#define MX 2048
static double Sf(int f,double z){ if(f==0) return exp(-exp(z)); if(f==1) return 0.5*erfc(z*0.7071067811865476); return 1/(1+exp(z)); }
/* expected arrivals by u; g: each name's head start on the log clock after t0 (needs), floor t0 */
static double arr(int f,int n,const double*lx,double is,const double*w,const double*g,double t0,double u){ double e=0;
  for(int i=0;i<n;i++) if(w[i]>0){ double v=u+g[i]; if(v<t0) v=t0; e+=1-Sf(f,(v-lx[i])*is)*w[i]; } return e; }
static double solve(int f,int n,const double*lx,double is,const double*w,const double*g,double t0,double t,double lo,double hi){
  double a=arr(f,n,lx,is,w,g,t0,lo)-t,b=arr(f,n,lx,is,w,g,t0,hi)-t,u=lo; int sd=0; if(a>=0) return lo; if(b<=0) return hi;
  for(int k=0;k<60;k++){ u=k%4==3?(lo+hi)/2:(lo*b-hi*a)/(b-a); double v=arr(f,n,lx,is,w,g,t0,u)-t; if(fabs(v)<1e-5||hi-lo<1e-7) return u;
    if(v<0){ lo=u; a=v; if(sd==-1) b/=2; sd=-1; } else { hi=u; b=v; if(sd==1) a/=2; sd=1; } } return u; }
/* pos: 0 QB 1 RB 2 WR 3 TE 4 K 5 DST. w: [sf][pos][0,1,2+] multipliers. team, tpos: by pick. g speeds a position's clock from t0 on: log T moves by -log g. */
static long one(int d,const int*off,const int*T,const int*sf,const double*x,const int*pos,const int*pick,const int*toff,const int*team,const int*tpos,int nx,int f,double a,double s,const double*w,
          const int*cs,int nc,const int*ms,int nm,int add,double*P,unsigned char*Y,int*Dn,short*C,short*M,float*R,unsigned char*Q,double*ll,long*cnt,long r){
  double lx[MX],ow[MX],aw[MX],gi[MX],z0[MX]; unsigned char av[MX]; double is=1/s; int b=off[d],n=off[d+1]-b,N=n+nx; ll[d]=0; cnt[d]=0; const int*tm=team+toff[d],*tp=tpos+toff[d]; double mx=0;
  for(int i=0;i<n;i++) if(x[b+i]>mx) mx=x[b+i]; for(int i=0;i<N;i++){ lx[i]=log((i<n?x[b+i]:mx+1+(i-n))+a); ow[i]=1; z0[i]=0; }
  for(int q=0;q<nc;q++){ int c=cs[q]; if(c>=T[d]) break; int gone=0; for(int i=0;i<n;i++){ int p=pick[b+i]; av[i]=!(p>0&&p<=c); gone+=!av[i]; } for(int i=n;i<N;i++) av[i]=(i-n)>=c-gone;
    double t0=c>0?solve(f,N,lx,is,ow,z0,-1e9,c,-8,14):-8; for(int i=0;i<N;i++){ double S0=c>0?Sf(f,(t0-lx[i])*is):1; if(S0<1e-12) S0=1e-12; aw[i]=av[i]?1/S0:0; }
    int have[64][6]; memset(have,0,sizeof have); for(int p=0;p<c;p++) if(tm[p]<64&&tp[p]>=0) have[tm[p]][tp[p]]++;
    for(int z=0;z<nm;z++){ int m=ms[z]; if(c+m>=T[d]) break; double g[6];
      for(int k=0;k<6;k++){ g[k]=0; for(int p=c;p<c+m;p++){ int h=tm[p]<64?have[tm[p]][k]:0; g[k]+=w[sf[d]*18+k*3+(h>2?2:h)]; } g[k]=log(g[k]/m); }
      for(int i=0;i<N;i++) gi[i]=i<n?g[pos[b+i]]:0;
      double u=solve(f,N,lx,is,aw,gi,c>0?t0:-1e9,m,c>0?t0:-8,18);
      for(int i=0;i<n;i++) if(av[i]&&x[b+i]<=c+m+add){ double v=u+gi[i]; if(c>0&&v<t0) v=t0; double y0=Sf(f,(v-lx[i])*is)*aw[i]; if(y0<.005)y0=.005; if(y0>.995)y0=.995;
        int p=pick[b+i],y=!(p>0&&p<=c+m); ll[d]-=y?log(y0):log(1-y0); cnt[d]++; if(P){P[r]=y0;Y[r]=y;Dn[r]=d;C[r]=c;M[r]=m;R[r]=x[b+i];Q[r]=pos[b+i];} r++; } } }
  return r; }
long run2(int D,const int*off,const int*T,const int*sf,const double*x,const int*pos,const int*pick,const int*toff,const int*team,const int*tpos,int nx,int f,double a,double s,const double*w,
          const int*cs,int nc,const int*ms,int nm,int add,double*P,unsigned char*Y,int*Dn,short*C,short*M,float*R,unsigned char*Q,double*ll,long*cnt){
  long r=0; if(P){ for(int d=0;d<D;d++) r=one(d,off,T,sf,x,pos,pick,toff,team,tpos,nx,f,a,s,w,cs,nc,ms,nm,add,P,Y,Dn,C,M,R,Q,ll,cnt,r); return r; }
  #pragma omp parallel for schedule(dynamic,4)
  for(int d=0;d<D;d++) one(d,off,T,sf,x,pos,pick,toff,team,tpos,nx,f,a,s,w,cs,nc,ms,nm,add,0,0,0,0,0,0,0,ll,cnt,0);
  return 0; }
