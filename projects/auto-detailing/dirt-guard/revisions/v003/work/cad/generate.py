"""Rebuild the command recipe for a face-down, one-piece wash guard."""
from math import sin, cos, pi, asin
from pathlib import Path
import json
cmds = []
def add(command, **params):
    cmds.append(dict(command=command, params=params))

for name, value in [('Deck', 1.88), ('Sump', 24.64), ('Lift', 30), ('Diameter', 246)]:
    add('parameters.add', name=name, expression=f'{value} mm')
add('solid.cylinder', diameter='Diameter', height='Deck', operation='new', body_name='Guard')
add('solid.cylinder', diameter='Lift', height='Deck + 2 mm', base=[0,0,-1], operation='cut', name='Finger lift')
# Radial walls of 2.6 mm remain aligned with all six baffles.
for i, n in enumerate([12, 12, 18, 18, 24, 24, 30, 30, 36, 36, 42]):
    r=20+9.42*i
    R=r+5.7
    angle=2*pi/n
    add('sketch.create', plane='XY', name=f'Cell {i+1}')
    def pt(rad, a):
        return [round(rad*cos(a),8),round(rad*sin(a),8)]
    def ends(rad):
        a=asin(1.3/rad)
        return pt(rad,a),pt(rad,angle-a)
    a,b=ends(r)
    c,d=ends(R)
    add('sketch.arc.three_point',start=a,through=pt(r,angle/2),end=b)
    add('sketch.line',points=[b,d])
    add('sketch.arc.three_point',start=d,through=pt(R,angle/2),end=c)
    add('sketch.line',points=[c,a])
    add('sketch.finish')
    name=f'Drain{i+1}'
    add('solid.extrude',distance='Deck + 1 mm',operation='cut',name=name)
    add('solid.pattern.circular',features=[name],axis='Z',count=n,name=f'Row {i+1}')
add('solid.box',length=94,width=1.72,height='Sump',corner=[17,-0.86,'Deck'],operation='join',name='Vane')
add('solid.pattern.circular',features=['Vane'],axis='Z',count=6,name='Sediment dividers')
# Concentric stiffeners stand on existing solid lands.
for i, radius in enumerate([74.66,121.45]):
    add('sketch.create', plane='XY',offset='Deck',name=f'Hoop {i+1}')
    for rr in [radius-.86,radius+.86]:
        add('sketch.circle.center',center=[0,0],radius=rr)
    add('sketch.finish')
    add('solid.extrude',distance=2.8,operation='join',name=f'Stiffener {i+1}')
add('appearance.assign',bodies=['Guard'],color='#EB6125')
Path(__file__).with_name('guard.json').write_text(json.dumps({'commands':cmds},indent=2))
