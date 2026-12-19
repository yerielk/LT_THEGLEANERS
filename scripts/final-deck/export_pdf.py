import uno, time, sys
from com.sun.star.beans import PropertyValue
def pv(n,v):
    p=PropertyValue();p.Name=n;p.Value=v;return p
lc=uno.getComponentContext()
res=lc.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver",lc)
for _ in range(60):
    try:
        ctx=res.resolve("uno:socket,host=127.0.0.1,port=2002;urp;StarOffice.ComponentContext");break
    except Exception: time.sleep(1)
desk=ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop",ctx)
doc=desk.loadComponentFromURL("file:///tmp/pdf/d.pptx","_blank",0,(pv("Hidden",True),))
n=0
def paras(t):
    global n
    e=t.createEnumeration()
    while e.hasMoreElements():
        e.nextElement().ParaIsCharacterDistance=False;n+=1
def fix(sh):
    if sh.supportsService("com.sun.star.drawing.GroupShape"):
        for i in range(sh.Count): fix(sh.getByIndex(i))
    elif sh.supportsService("com.sun.star.drawing.TableShape"):
        m=sh.Model
        for r in range(m.Rows.Count):
            for c in range(m.Columns.Count): paras(m.getCellByPosition(c,r))
    else:
        try: paras(sh)
        except Exception: pass
pages=doc.DrawPages
for i in range(pages.Count):
    pg=pages.getByIndex(i)
    for j in range(pg.Count): fix(pg.getByIndex(j))
doc.storeToURL("file:///tmp/pdf/out.pdf",(pv("FilterName","impress_pdf_Export"),))
print("paras",n)
doc.close(True)
try: desk.terminate()
except Exception: pass
