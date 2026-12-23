import sys,importlib
from PIL import Image,ImageDraw
from relief import REG
def view(names,f,k=2,W=1500,bg='#6B7F58'):
    im=Image.new('RGB',(W,6000),bg); d=ImageDraw.Draw(im); x=y=6; h=0
    for n in names:
        q=REG[n]['im']; q=q.resize((q.width*k,q.height*k),0)
        if x+q.width>W: x=6;y+=h+16;h=0
        im.paste(q,(x,y),q); d.text((x+2,y+q.height),n,fill='white'); x+=max(q.width,len(n)*6)+6; h=max(h,q.height)
    im.crop((0,0,W,y+h+18)).save(f); print(f,im.size[0],y+h+18,len(names))
if __name__=='__main__':
    importlib.import_module(sys.argv[1]); a=[n for n in REG if REG[n]['sheet'] in sys.argv[3].split(',')]; i=int(sys.argv[4]); j=int(sys.argv[5]); view(a[i:j],sys.argv[2],int(sys.argv[6]) if len(sys.argv)>6 else 2)
