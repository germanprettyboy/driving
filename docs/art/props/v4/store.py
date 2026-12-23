"""Renders one module and stores its new entries."""
import sys, pickle, importlib, relief
import alls; base=set(relief.REG); m=sys.argv[1]
if m=='s7': import s6; base|=set(relief.REG)
if m=='s8': import s6, s7; base|=set(relief.REG)
importlib.import_module(m); new={n:r for n,r in relief.REG.items() if n not in base}
pickle.dump(new,open(m+'.pkl','wb')); from collections import Counter
print(m,len(new),Counter(r['sheet'] for r in new.values()),'skipped',relief.DOUBLE,'still at the edge',relief.WIDE)
