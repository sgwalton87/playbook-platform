import json,csv,pathlib,sys
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from pypdf import PdfReader
import zipfile,xml.etree.ElementTree as ET
out=pathlib.Path(sys.argv[1])
rows=json.loads((out/'snapshot.json').read_text())
stem=out/'Playbook-December-2026-r1'
with stem.with_suffix('.csv').open('w') as f:
 writer=csv.writer(f)
 writer.writerow(['Release','Award','Revision','Cutoff','Stage','Unique learners','Starter denominator','Rate percent'])
 for row in rows:writer.writerow(['SYNTHETIC DRAFT',*['N/A' if n is None else n for n in row]])
c=canvas.Canvas(str(stem.with_suffix('.pdf')),pagesize=(612,792))
c.setTitle('Playbook | December 2026 pilot | Synthetic draft')
navy='#102B46'
teal='#076854'
def box(x,y,w,h,color):
 c.setFillColor(HexColor(color));c.rect(x,y,w,h,fill=1,stroke=0)
def text(x,y,s,size=12,color=navy,bold=False):
 c.setFillColor(HexColor(color));c.setFont('Helvetica-Bold' if bold else 'Helvetica',size);c.drawString(x,y,s)
box(0,644,612,148,navy)
text(40,751,'PLAYBOOK    /    INTERNAL DRAFT    /    FICTIONAL DATA',11,'#FFBF85',True)
text(40,696,'December 2026 pilot outcomes',29,'#FFFFFF',True)
text(40,664,'Cypress pilot    /    DEMO-01    /    Revision 1    /    Cutoff 3 January 2027',12,'#FFFFFF')
text(40,603,'12 of 16 starters finished the activity.',22,navy,True)
text(40,577,'Nine starters saved a next step. Each person counts once per stage.')
for i,r in enumerate(rows):
 y=515-i*84
 text(40,y,r[3],14,navy,True)
 text(220,y,str(r[4])+' learners',13,teal,True)
 if i>1:text(385,y,f'{r[4]} / {r[5]}    ({r[6]}%)',13,navy,True)
 box(40,y-26,525,12,'#DFEAEE');box(40,y-26,525*r[4]/20,12,teal)
box(40,109,525,105,'#ECF4F3')
text(56,188,'How to read this sample',13,navy,True)
text(56,164,'Each bar uses all 20 enrolled learners. Both rates use the 16 starters.',11)
text(56,145,'The activity window covers 1-31 December. Counts do not measure learning gains.',11)
text(56,126,'No external submission or individual disclosure is authorized.',11)
text(40,54,'Source    /    Synthetic learning events, DEMO-01    /    Pilot rehearsal',10)
c.save()
pdf=PdfReader(stem.with_suffix('.pdf')).pages[0].extract_text()
assert all(x in pdf for x in ['20 learners','16 learners','12 learners','9 learners','75%','56.25%'])
assert [int(x['Unique learners']) for x in csv.DictReader(stem.with_suffix('.csv').open())]==[20,16,12,9]
with zipfile.ZipFile(stem.with_suffix('.xlsx')) as z:
 root=ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
 values={n.attrib['r']:n.findtext('{*}v') for n in root.findall('.//{*}c')}
 assert [float(values[k]) for k in ['B6','B7','B8','B9','D8','D9']]==[20,16,12,9,.75,.5625]
print('Passed PDF, CSV and XLSX checks')
