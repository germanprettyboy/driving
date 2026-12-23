import pickle, alls, relief, numpy as np
A={n:np.array(r['im']).astype(int) for n,r in relief.REG.items()}
for m in ('s6','s7','s8'): A.update({n:np.array(r['im']).astype(int) for n,r in pickle.load(open(m+'.pkl','rb')).items()})
print(len(A)); S={}
for n,a in A.items(): S.setdefault(a.shape,[]).append(n)
out=[]
for ns in S.values():
    for i,a in enumerate(ns):
        for b in ns[i+1:]:
            d=np.abs(A[a]-A[b]).max(2); on=(A[a][...,3]>0)|(A[b][...,3]>0); v=(d>14)[on].mean()
            if v<.03: out.append((round(float(v),3),a,b))
print(len(out)); print(*sorted(out),sep='\n')
print('area px', sum((a.shape[0]+2)*(a.shape[1]+2) for a in A.values())/2048**2)
