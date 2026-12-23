"""Labelled review pages for one module."""
import sys, pickle
from PIL import Image, ImageDraw
new=pickle.load(open(sys.argv[1]+'.pkl','rb')); W=H=1900; BG={'harbour':'#3E7E9C','ground':'#6A6C70','beach':'#D3B87C','street':'#8E8B82','market':'#8E8B82','roofkit':'#8D8B86','winter':'#A9B8BF','industry':'#77777A','site':'#7C7466'}
pages=[]; 
def start():
    global im,d,x,y,h; im=Image.new('RGB',(W,H),'#5F7A4A'); d=ImageDraw.Draw(im); x=y=3; h=0; pages.append([im,0])
start(); last=None
for n in sorted(new,key=lambda n:(new[n]['sheet'],-new[n]['h'],n)):
    q=new[n]['im']; b=q.getbbox(); q=q.crop(b); s=2; q=q.resize((q.width*s,q.height*s),0); w=max(q.width,len(n)*5+2)+5
    if x+w>W: x=3; y+=h+13; h=0
    if y+q.height+12>H: start()
    d.rectangle([x,y,x+w-3,y+q.height+10],fill=BG.get(new[n]['sheet'],'#5F7A4A')); im.paste(q,(x,y),q); d.text((x,y+q.height),n,fill='white',font_size=9); x+=w; h=max(h,q.height); pages[-1][1]+=1
for i,(p,c) in enumerate(pages): p.save(f'q_{sys.argv[1]}_{i:02d}.png'); print(i,c,end=' | ')
