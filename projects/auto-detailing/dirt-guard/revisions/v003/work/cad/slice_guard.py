"""Slice this support-free revision with the stock P1P Generic PETG flow cap."""
from pathlib import Path
import sys
cad = Path(__file__).resolve().parent
sys.path.insert(0, str(cad.parents[6] / 'tools'))
import p1p

if __name__ == '__main__':
    p1p.MODES['quick'] = ('0.28mm Extra Draft', 2, '15%', 'grid', 4, 3)
    p1p.MODES['light'] = ('0.24mm Draft', 2, '15%', 'grid', 3, 3)
    p1p.build(cad/'guard.sc', ['quick','balanced','light','strong','fine'], 'Generic PETG', round_footprint=True)
