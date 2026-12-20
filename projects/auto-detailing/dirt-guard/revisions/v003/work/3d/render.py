import bpy, math
from pathlib import Path
from mathutils import Vector
root=Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
s=bpy.context.scene
s.render.engine='CYCLES'
s.cycles.samples=12
s.cycles.use_denoising=True
s.render.resolution_x=1600
s.render.resolution_y=730
s.render.resolution_percentage=100
s.world=bpy.data.worlds.new('Softbox')
s.world.color=(0.55,0.59,0.65)
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
def material(name,c):
 m=bpy.data.materials.new(name)
 m.diffuse_color=(*c,1)
 m.use_nodes=True
 b=m.node_tree.nodes.get('Principled BSDF')
 b.inputs['Base Color'].default_value=(*c,1)
 b.inputs['Roughness'].default_value=.36
 return m
stl=root.parents[4]/'scratch/v3.stl' if not (root/'exports/guard-v003-p1p').exists() else next(root.glob('exports/guard*/*.stl'))
bpy.ops.wm.stl_import(filepath=str(stl),global_scale=.01)
o=bpy.context.object
o.data.materials.append(material('Citrus PETG',(.95,.136,.016)))
bev=o.modifiers.new('Highlight','BEVEL')
bev.width=.0013
bev.segments=2
bev.limit_method='ANGLE'
o.location=(-1.345,0,.2652)
o.rotation_euler=(math.pi,0,.31)
t=o.copy()
s.collection.objects.link(t)
t.location=(1.345,0,0)
t.rotation_euler=(0,0,.31)
bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.001))
bpy.context.object.data.materials.append(material('Porcelain',(.71,.75,.78)))
def aim(ob,at):
 ob.rotation_euler=(Vector(at)-ob.location).to_track_quat('-Z','Y').to_euler()
for pos,power,size in [((-3,-4,6),630,4),((3,2,4),320,3)]:
 bpy.ops.object.light_add(type='AREA',location=pos)
 l=bpy.context.object
 l.data.energy=power
 l.data.shape='DISK'
 l.data.size=size
 aim(l,(0,0,0))
bpy.ops.object.camera_add(location=(0,-7,7.7))
s.camera=bpy.context.object
aim(s.camera,(0,0,.2))
s.camera.data.type='ORTHO'
s.camera.data.ortho_scale=5.75
s.render.filepath=str(root/'review/guard.png')
bpy.ops.wm.save_as_mainfile(filepath=str(root/'work/3d/guard.blend'))
bpy.ops.render.render(write_still=True)
