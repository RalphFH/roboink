"""Rebuild the RoboInk MuJoCo scenes, in SI units."""
from pathlib import Path
from xml.etree.ElementTree import Element, SubElement, indent, tostring, parse, Comment
from copy import deepcopy

OUT = Path(__file__).resolve().parents[1] / "public/cells"
OUT.mkdir(exist_ok=True)

def vec(v):
    return ' '.join(f'{x:.6g}' for x in v)

def scene(title):
    root=Element('mujoco',model=title)
    SubElement(root,'compiler',angle='radian')
    SubElement(root,'option',timestep='.002',integrator='implicitfast',cone='elliptic',impratio='5')
    SubElement(SubElement(root,'default'),'geom',contype='0',conaffinity='0',mass='0')
    return root,SubElement(root,'worldbody')

def save(root,name):
    indent(root)
    (OUT/(name+'.xml')).write_text(tostring(root, encoding='unicode')+'\n')

def box(parent,name,xyz,half,kind='box',**kw):
    return SubElement(parent,'geom',name=name,type=kind,pos=vec(xyz),size=vec(half),**kw)

def rod(parent,name,a,b,r,kind='cylinder',**kw):
    return SubElement(parent,'geom',type=kind,name=name,fromto=vec((*a,*b)),size=str(r),**kw)

def body(parent,name,pos=(0,0,0),mass=0,com=(0,0,0),inertia=(.1,.1,.1)):
    obj=SubElement(parent,'body',name=name,pos=vec(pos))
    if mass:
        SubElement(obj,'inertial',pos=vec(com),mass=str(mass),diaginertia=vec(inertia))
    return obj

def joint(obj,name,axis,limits=None,damping=0,kind='slide'):
    kw={'range':vec(limits)} if limits else {}
    SubElement(obj,'joint',name=name,axis=vec(axis),type=kind,damping=str(damping),**kw)

def motor(act,name,limit):
    SubElement(act,'motor',joint=name,ctrlrange=vec((-limit,limit)))

X,Y,Z=(1,0,0),(0,1,0),(0,0,1)

def crane():
    root,w=scene("Two-axis overhead crane")
    box(w,'floor',(0,0,-.055),(1.97,1.08,.055))
    for s in (-1,1):
        for t in (-1,1):
            tag=f'{s}_{t}'
            x,y=s*1.78,t*.92
            box(w,'base'+tag,(x,y,.065),(.15,.15,.065))
            box(w,'post'+tag,(x,y,1.01),(.068,.07,.90))
            box(w,'steel'+tag,(x-.067*s,y,1.01),(.009,.071,.90))
            box(w,'amber'+tag,(x,y,.225),(.072,.074,.079))
            rod(w,'brace'+tag,(x,y,1.46),(x,y*.57,1.88),.03)
        box(w,'rail'+str(s),(s*1.78,0,1.93),(.085,1.06,.08))
        box(w,'steel_rail'+str(s),(s*1.78,0,2.02),(.042,1.04,.014))
        for i in range(10):
            box(w,f'tick{s}_{i}',(-1.35+i*.30,s*.86,.003),(.073,.012,.003))
    beam=body(w,'bridge',mass=20)
    joint(beam,'travel_y',Y,(-.70,.70),4)
    for s in (-1,1):
        box(beam,'end'+str(s),(s*1.78,0,2.12),(.115,.26,.084))
        box(beam,'amber_beam'+str(s),(0,s*.125,2.115),(1.7,.048,.083))
        box(beam,'steel_lip'+str(s),(0,s*.125,2.21),(1.68,.053,.011))
        for t in (-1,1):
            rod(beam,f'wheel{s}_{t}',(s*1.86,t*.14,2.10),(s*1.91,t*.14,2.10),.066)
    car=body(beam,'car',mass=24)
    joint(car,'travel_x',X,(-1.42,1.42),4)
    box(car,'hoist',(0,0,2.265),(.25,.24,.048))
    rod(car,'drum',(0,-.16,2.35),(0,.16,2.35),.106)
    for s in (-1,1):
        rod(car,'mint_end'+str(s),(0,.16*s,2.35),(0,.19*s,2.35),.092)
    box(car,'hub',(0,0,2.08),(.11,.074,.16))
    # Two passive axes model a fixed-length suspension. The sling, spreader
    # and payload form one rigid assembly, with inertia at the crate centre.
    load=body(car,'cargo',(0,0,1.96),24,(0,0,-1.15),(.55,.95,1.14))
    joint(load,'swing_x',(0,-1,0),None,.48,'hinge')
    joint(load,'swing_y',X,None,.48,'hinge')
    for s in (-1,1):
        for t in (-1,1):
            rod(load,f'cable{s}_{t}',(s*.062,t*.032,0),(s*.285,t*.18,-.922),.009)
            box(load,f'lock{s}_{t}',(s*.284,t*.184,-.95),(.037,.03,.04))
    box(load,'spreader',(0,0,-.926),(.337,.225,.026))
    box(load,'gold_bin',(0,0,-1.15),(.326,.21,.175))
    for s in (-1,1):
        box(load,'rim'+str(s),(0,0,-1.15+s*.176),(.338,.222,.018))
        for i in range(-3,4):
            box(load,f'flute{s}_{i}',(i*.083,s*.213,-1.15),(.014,.006,.135))
        box(load,'stamp'+str(s),(s*.328,0,-1.15),(.006,.09,.04))
    act=SubElement(root,'actuator')
    motor(act,'travel_y',260)
    motor(act,'travel_x',190)
    save(root,'crane')

crane()

def table(w,x,y):
    box(w,'bench',(0,0,-.042),(x,y,.042),contype='4',conaffinity='8')
    for s in [-1,1]:
        box(w,'steel_edge'+str(s),(0,s*y,-.04),(x,.008,.015))
        for t in [-1,1]:
            box(w,f'base{s}_{t}',(s*(x-.055),t*(y-.06),-.133),(.046,.042,.052))

# The upstream arm is imported as a whole. Never reconstruct its kinematic
# tree, inertias or visual geometry in this scene generator.
UR = parse(Path(__file__).parent/'vendor/ur5e/ur5e.xml').getroot()

def ur5e(root,w,act,tag,x,y,gripper=False):
    if root.find('asset') is None:
        root.insert(0, Comment(' UR5e from MuJoCo Menagerie, see licenses/ur5e.txt and tools/vendor/ur5e '))
        root.find('compiler').set('meshdir','ur5e/assets')
        root.find('default').append(deepcopy(UR.find('default/default')))
        # Reserve bit 8 for arm collisions to avoid the task's pad/socket bits.
        collision=root.find(".//default[@class='collision']/geom")
        collision.attrib.update(contype='8',conaffinity='14')
        assets=deepcopy(UR.find('asset'))
        for mesh in assets.findall('mesh'):
            mesh.set('file',mesh.get('file').replace('.obj','.msh'))
        root.insert(list(root).index(w),assets)
    mount=body(w,tag+'_mount',(x,y,0))
    if x<0:
        mount.set('quat','0 0 0 1')
    robot=deepcopy(UR.find('worldbody/body'))
    wrist=robot.find(".//body[@name='wrist_3_link']")
    for obj in robot.iter():
        if 'name' in obj.attrib:
            obj.set('name',tag+'_'+obj.get('name'))
    mount.append(robot)
    for src in UR.find('actuator'):
        a=deepcopy(src)
        for attr in ('name','joint'):
            a.set(attr,tag+'_'+a.get(attr))
        act.append(a)
    if gripper:
        attach_hand(root,wrist,act,tag)
        return
    # Local -Z of the tool points out of the flange. Model its mass as
    # a rigid accessory, keeping the wrist itself completely unchanged.
    site=wrist.find('site')
    holder=body(wrist,tag+'_adapter',(0,0,0),.18,(0,0,-.062),(.0004,.0004,.00015))
    holder.set('pos',site.get('pos'))
    holder.set('quat','1 1 0 0')
    box(holder,'steel_adapter'+tag,(0,0,-.014),(.038,.014),'cylinder')
    box(holder,'dark_adapter'+tag,(0,0,-.032),(.028,.005),'cylinder')
    box(holder,'steel_shaft'+tag,(0,0,-.063),(.016,.028),'cylinder')
    tool=body(holder,tag+'_tool',(0,0,-.17),.28,(0,0,.033),(.00072,.00055,.00048))
    SubElement(tool,'site',name=tag+'_tcp',size='.001')
    return tool

def insert():
    root,w=scene("UR5e connector probe")
    act=SubElement(root,'actuator')
    table(w,.564,.416)
    tool=ur5e(root,w,act,'R',.372,.241)
    box(tool,'steel_collet',(0,0,.079),(.032,.014),'cylinder')
    box(tool,'gold_probe',(0,0,.035),(.024,.016,.035),contype='1',conaffinity='2',friction='.25 .001 .001')
    for x in [-.014,0,.014]:
        box(tool,'stamp'+str(x),(x,0,.0015),(.003,.011,.0015))
    for x in [-.28,.08]:
        box(w,'rail'+str(x),(x,-.10,.014),(.018,.265,.014))
        box(w,'steel_rail'+str(x),(x,-.10,.03),(.009,.25,.005))
    for i in range(7):
        box(w,'tick'+str(i),(-.395,-.31+.07*i,.001),(.025,.004,.001))
    stage=body(w,'socket',(-.1,-.1,0),4,(0,0,.055))
    for name,axis in [('fixture_x',X),('fixture_y',Y)]:
        joint(stage,name,axis,(-.102,.102),6)
        SubElement(act,'position',joint=name,kp='4400',kv='214',forcerange='-36 36')
    box(stage,'pad_stage',(0,0,.048),(.182,.124,.014))
    box(stage,'mint_stage',(0,0,.065),(.165,.118,.005))
    contact={'contype':'2','conaffinity':'1','friction':'.22 .001 .001','solref':'.004 1'}
    box(stage,'dark_floor',(0,0,.072),(.101,.086,.004),**contact)
    for s in [-1,1]:
        box(stage,'blue_x'+str(s),(s*.05875,0,.106),(.03225,.074,.030),**contact)
        box(stage,'blue_y'+str(s),(0,s*.04625,.106),(.0265,.02775,.030),**contact)
        box(stage,'steel_latch'+str(s),(.118*s,0,.093),(.024,.046,.023))
        for t in [-1,1]:
            box(stage,f'steel{s}{t}',(s*.141,t*.094,.074),(.009,.005),'cylinder')
            box(stage,f'tick{s}{t}',(s*.071,t*.054,.138),(.006,.002),'cylinder')
    save(root,'insert')

def carry():
    root,w=scene("Opposed UR5e clamping transfer")
    act=SubElement(root,'actuator')
    table(w,.884,.518)
    for s,tag in [(-1,'L'),(1,'R')]:
        tool=ur5e(root,w,act,tag,.74*s,0)
        box(tool,'housing_pad'+tag,(0,0,.043),(.026,.076,.051))
        box(tool,'pad'+tag,(-.031,0,0),(.006,.075,.062),contype='1',conaffinity='2',
            friction='.84 .005 .0001',solref='.004 1',condim='4',priority='2')
        for i in [-1,1]:
            box(tool,f'steel{tag}{i}',(.004,i*.061,0),(.019,.009,.051))
    for s in [-1,1]:
        box(w,'base_plate'+str(s),(0,s*.29,.014),(.258,.167,.014),
            contype='4',conaffinity='2',friction='.7 .002 .0001',solref='.005 1')
        for t in [-1,1]:
            box(w,('mint' if s<0 else 'steel')+'_line'+str(t),(t*.196,s*.29,.029),(.006,.123,.001))
            box(w,('mint' if s<0 else 'steel')+'_dash'+str(t),(0,s*.29+t*.134,.029),(.164,.005,.001))
    box(w,'dark_middle',(0,0,.016),(.33,.063,.016),contype='4',conaffinity='2')
    for i in range(-6,7):
        box(w,'amber_line'+str(i),(i*.048,0,.033),(.011,.049,.001),euler='0 0 -.43')
    box(w,'floor',(0,0,-.09),(.812,.518,.09),contype='4',conaffinity='2',group='3')
    cargo=body(w,'case',(0,.29,.1081),1.35,(0,0,0),(.00738,.013005,.014625))
    SubElement(cargo,'freejoint')
    box(cargo,'gold_case',(0,0,0),(.15,.10,.08),contype='2',conaffinity='5',solref='.004 1')
    for i in (-1,1):
        box(cargo,'dark_strap'+str(i),(.085*i,0,0),(.009,.101,.081))
        box(cargo,'rim'+str(i),(0,0,i*.071),(.15,.102,.007))
        box(cargo,'stamp'+str(i),(0,i*.101,.008),(.042,.002,.024))
    for i in range(7):
        box(cargo,'dark_code'+str(i),(-.028+i*.009,-.104,.008),(.001+i%2*.001,.0008,.015))
    save(root,'carry')

insert()
carry()

# Mount the original Panda Hand frame on the existing attachment site.
# No probe, suction constraint, per-object pad or hidden rigid attachment.
HAND=parse(Path(__file__).parent/'vendor/panda/hand.xml').getroot()

def attach_hand(root,wrist,act,tag):
    hand=deepcopy(HAND)
    # Both upstream models call their defaults "visual" and "collision".
    for obj in hand.iter():
        for attr in ('class','childclass','material'):
            if attr in obj.attrib:
                obj.set(attr,'panda_'+obj.get(attr))
    if root.find('tendon') is None:
        root.insert(1,Comment(' Franka Panda Hand from MuJoCo Menagerie. See licenses/panda.txt. '))
        root.find('compiler').attrib.pop('meshdir')
        for mesh in root.findall('asset/mesh'):
            mesh.set('file','ur5e/assets/'+mesh.get('file'))
        for a in hand.find('asset'):
            if a.tag=='mesh':
                a.set('file','panda/assets/'+a.get('file'))
            elif a.tag=='material':
                a.set('name','panda_'+a.get('name'))
            root.find('asset').append(a)
        defs=hand.find('default/default')
        defs.find(".//default[@class='panda_collision']/geom").attrib.update(contype='1',conaffinity='6')
        root.find('default').append(defs)
        for part in ('contact','tendon','equality'): SubElement(root,part)
    def stamp(obj):
        for n in obj.iter():
            for a in ('name','joint','joint1','joint2','tendon','body1','body2'):
                if a in n.attrib:n.set(a,tag+'_'+n.get(a))
        return obj
    site=wrist.find('site')
    flange=SubElement(wrist,'body',name=tag+'_flange',pos=site.get('pos'),quat=site.get('quat'))
    robot=stamp(hand.find('worldbody/body'))
    # Rotate the mounting about the tool axis so both fingertips are visible.
    swivel=SubElement(flange,'body',name=tag+'_orientation',euler='0 0 1.57079632679')
    swivel.append(robot)
    SubElement(robot,'site',name=tag+'_grasp',pos='0 0 .1029',size='.001')
    for part in ('contact','tendon','equality','actuator'):
        for element in hand.find(part):root.find(part).append(stamp(element))

# Only the movable task objects and scenery vary between these two tables.
def cyl(w,key,pos,r,h,**kw):
    return box(w,key,pos,(r,h),'cylinder',**kw)

def worktop(w,x,y,material):
    box(w,material+'_desk',(0,0,-.019),(x,y,.019),contype='4',conaffinity='11')
    box(w,'walnut_under',(0,0,-.043),(x-.008,y-.008,.006))
    for i in (-1,1):
        for j in (-1,1):
            cyl(w,f'walnut_leg{i}_{j}',(i*(x-.055),j*(y-.055),-.103),.023,.055)

def plant(w,x,y):
    cyl(w,'clay_pot',(x,y,.043),.061,.043)
    cyl(w,'peach_rim',(x,y,.082),.065,.009)
    cyl(w,'coffee_soil',(x,y,.092),.055,.004)
    from math import sin,cos,pi
    for i in range(9):
        a=i*2*pi/9
        r=.045+.014*(i%2)
        tilt=.54+.47*(i%3)/2
        box(w,('fern' if i%2 else 'leaf')+str(i),(x+r*cos(a),y+r*sin(a),.144+.023*(i%3)),
            (.032,.014,.083),'ellipsoid',quat=vec((cos(tilt/2),-sin(a)*sin(tilt/2),cos(a)*sin(tilt/2),0)))

def study(w):
    worktop(w,.524,.364,'birch')
    plant(w,-.408,.229)
    for i,(color,angle) in enumerate([('denim',-.13),('sage',.09),('coral',-.03)]):
        b=body(w,'book'+str(i),(-.19,.257,.015+i*.031))
        b.set('euler',vec((0,0,angle)))
        box(b,'paper_leaf'+str(i),(0,0,0),(.099,.063,.012))
        for side in [-1,1]:
            box(b,color+str(side),(0,0,.013*side),(.104,.066,.002))
        box(b,color+'_back',(-.101,0,0),(.004,.066,.015))
    # Notebook and pen.
    box(w,'denim_book',(.338,-.175,.008),(.082,.115,.008),euler='0 0 -.14')
    box(w,'paper_page',(.338,-.175,.018),(.078,.111,.002),euler='0 0 -.14')
    for i in range(6):
        box(w,'sage_rule'+str(i),(.346-.003*i,-.105-i*.021,.0204),(.055,.0007,.0004),euler='0 0 -.14')
    rod(w,'coral_pen',(.303,-.252,.028),(.391,-.139,.028),.006,'cylinder')

def coffee():
    root,w=scene('Coffee break · UR5e and Panda Hand')
    act=SubElement(root,'actuator')
    study(w)
    ur5e(root,w,act,'R',.348,.153,True)
    drink=body(w,'cup',(-.183,.034,.0601),.082,(0,0,-.005),(.00012,.00012,.000059))
    SubElement(drink,'freejoint')
    # Lidded takeaway cup and insulating sleeve. Only the cylinder contacts
    # the environment, with the same radius as the sleeve.
    cyl(drink,'cream_cup',(0,0,0),.032,.06,contype='2',conaffinity='5',condim='4',
        friction='1.25 .004 .0001',solref='.005 1')
    cyl(drink,'sun_sleeve',(0,0,.001),.0322,.039)
    cyl(drink,'cream_band',(0,0,-.055),.0324,.003)
    cyl(drink,'coffee_lid',(0,0,.062),.034,.004)
    cyl(drink,'coffee_top',(0,0,.068),.030,.003)
    box(drink,'walnut_sip',(0,-.018,.072),(.008,.003,.001))
    cyl(drink,'cream_mark',(0,-.032,.001),.015,.001,quat='1 1 0 0')
    box(drink,'coffee_bean',(0,-.033,.001),(.006,.002,.010),'ellipsoid',euler='0 .5 0')
    target=body(w,'coaster',(.065,-.17,.0026),.075,(0,0,0),(.000105,.000105,.00021))
    for name,axis,limits in [('coaster_x',X,(-.356,.124)),('coaster_y',Y,(-.116,.192))]:
        joint(target,name,axis,limits,3)
        SubElement(act,'position',joint=name,kp='190',kv='5',forcerange='-3 3')
    cyl(target,'teal_coaster',(0,0,0),.079,.0025,contype='4',conaffinity='2',solref='.005 1')
    cyl(target,'foam_rim',(0,0,.00255),.070,.0003)
    cyl(target,'teal_center',(0,0,.0028),.066,.0003)
    save(root,'coffee')

def lab():
    root,w=scene('Sample rack · two UR5e arms and Panda Hands')
    act=SubElement(root,'actuator')
    worktop(w,.867,.443,'slate')
    for side,tag in [(-1,'L'),(1,'R')]:
        ur5e(root,w,act,tag,.737*side,0,True)
    for i in (-1,1):
        box(w,('denim' if i==1 else 'teal')+'_mat',(0,.222*i,.0005),(.274,.119,.0005))
        for j in (-1,1):
            box(w,f'foam_edge{i}_{j}',(.25*j,.222*i,.0011),(.003,.086,.0004))
        # Capped reagent bottles on the two back corners.
        for j in range(3):
            x,y=i*(.55-.084*j),.321
            h=.067-.012*j
            name=str(i)+'_'+str(j)
            cyl(w,'ice_flask'+name,(x,y,h),.034,h)
            cyl(w,'paper_flask'+name,(x,y,h),.0345,.022)
            cyl(w,'denim_neck'+name,(x,y,2*h+.009),.022,.009)
            cyl(w,('coral' if j==1 else 'sky')+'_bottleCap'+name,(x,y,2*h+.021),.024,.007)
    rack=body(w,'rack',(0,.222,.0651),.19,(0,0,-.013),(.00076,.0032,.0036))
    SubElement(rack,'freejoint')
    collision=dict(contype='2',conaffinity='5',solref='.004 1',condim='4',friction='1.15 .004 .001')
    box(rack,'ice_base',(0,0,-.057),(.222,.071,.008),**collision)
    box(rack,'sky_shelf',(0,0,.003),(.146,.066,.007),**collision)
    for s in (-1,1):
        box(rack,'denim_end'+str(s),(s*.142,0,-.019),(.007,.065,.033))
        box(rack,'ice_grip'+str(s),(s*.19,0,-.002),(.024,.027,.049),**collision)
        box(rack,'sky_band'+str(s),(s*.19,0,-.033),(.0241,.0272,.007))
    # Vials seated in the rack are part of this single free rigid load.
    for row in (-1,1):
        for i in range(-2,3):
            x,y=i*.050,.031*row
            tag=str(row)+'_'+str(i)
            color=['teal','sun','coral','lavender','sky'][(i+2+(1 if row>0 else 0))%5]
            cyl(rack,'ice_tube'+tag,(x,y,.008),.016,.057)
            cyl(rack,color+'_liquid'+tag,(x,y,-.026),.0161,.018)
            cyl(rack,'paper_label'+tag,(x,y,.035),.0161,.013)
            cyl(rack,color+'_cap'+tag,(x,y,.073),.019,.009)
    save(root,'lab')

coffee()
lab()
