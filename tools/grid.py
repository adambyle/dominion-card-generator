"""Overlay a labeled coordinate grid on an image crop: python tools/grid.py in out x0 y0 x1 y1 step [scale]"""
import sys
from PIL import Image, ImageDraw, ImageFont
src,out,x0,y0,x1,y1,step=sys.argv[1],sys.argv[2],*map(int,sys.argv[3:8])
scale=float(sys.argv[8]) if len(sys.argv)>8 else 1
im=Image.open(src).convert('RGB').crop((x0,y0,x1,y1))
im=im.resize((int(im.width*scale),int(im.height*scale)))
d=ImageDraw.Draw(im)
f=ImageFont.load_default(14)
for x in range((x0//step+1)*step,x1,step):
    X=(x-x0)*scale; d.line([(X,0),(X,im.height)],fill=(255,0,255),width=1); d.text((X+2,2),str(x),fill=(255,0,255),font=f)
for y in range((y0//step+1)*step,y1,step):
    Y=(y-y0)*scale; d.line([(0,Y),(im.width,Y)],fill=(0,255,255),width=1); d.text((2,Y+2),str(y),fill=(0,200,255),font=f)
im.save(out)
