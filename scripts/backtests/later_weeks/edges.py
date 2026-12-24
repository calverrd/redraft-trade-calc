"""Schedule Edge ratings as they stood each week of 2021-2026, by fits on earlier seasons: the dynasty repo's own lab (scripts/backtests/sched_edge_v2, form B).
usage: DYN_REPO=<dynasty-trade-calc checkout> python3 edges.py   (needs LAB_DIR/se_loo.pkl from that lab's se_build.py, se_rel.py, se_loo.py; writes LAB_DIR/edges.pkl)"""
import os,re,sys
D=os.environ['DYN_REPO']+'/scripts/backtests/'; sys.path[:0]=[D+'sched_edge_v2',D+'stack_lab']; src=open(D+'sched_edge_v2/se_confirm_b.py').read().split("a=A[A.ah>=1]; cmp(")[0].replace("SEAS=[2026] if VETO else list(range(2014,2026))","SEAS=list(range(2021,2027))")
src=re.sub(r"_HERE=.*?\n",f"_HERE='{D}sched_edge_v2'; LAB='{os.environ['LAB_DIR']}'\n",src,1); exec(compile(src,'se','exec')); A[['yr','t','tm','pos','w','ah','new']].to_pickle(os.environ['LAB_DIR']+'/edges.pkl'); print(len(A),'offense-games')
