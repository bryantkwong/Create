"""Run the P1P workflow with extra material for submerged service."""
from pathlib import Path
import sys
cad = Path(__file__).resolve().parent
sys.path.insert(0, str(cad.parents[6] / 'tools'))
import p1p

if __name__ == '__main__':
    p1p.MODES['quick'] = ('0.28mm Extra Draft', 3, '15%', 'grid', 4, 3)
    p1p.MODES['light'] = ('0.20mm Standard', 2, '68%', 'grid', 4, 3)
    p1p.build(cad/'guard.sc', p1p.MODES, 'Generic PETG', round_footprint=True)
