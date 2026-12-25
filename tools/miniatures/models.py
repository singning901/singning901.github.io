"""Optional asset generator. Run from a scratch directory with numpy, pillow
and embreex (4.4.0.post1) installed. Hexo uses the pre-rendered WebP assets.

Example: python path/to/models.py city 1.5 60
Use the same scale for train and city. Output goes to the current directory.
Check the marker coordinates against miniatures.css when changing the camera.
"""
import argparse
import math as m
from itertools import product
import numpy as np
from model_engine import MARKS, at, box, cyl, hoop, line, loft, pipe, rect, reel, render

def camera():
    # Wax-print proofs and two strips of contact film
    for i,ang in enumerate([7,-3,1]):
        with at(.1,.0,.03+.045*i,az=ang):
            box(0,0,0,5.05,2.82,.04,1,.009)
            box(0,0,.022,4.71,2.51,.008,.8)
    with at(-.43,.28,.16):
        # grip, bottom plate and cast housing
        box(0,0,.13,3.60,1.12,.26,.91,.055)
        box(0,0,.89,3.52,1.04,1.41,.87,.08)
        box(0,0,1.54,3.61,1.12,.28,1,.05)
        box(0,0,1.365,3.54,1.085,.045,.44)
        box(-1.35,-.45,.75,.74,.56,1.24,.75,.12)
        for i in range(18):
            box(-1.70+i*.04,-.739,.79,.012,.038,1.07,.76)
        for i in range(29):
            box(-1.769,-.48+i*.034,.75,.018,.015,1.10,.72)
        # pentaprism housing
        loft([rect(.13,-.17,1.65,1.36,1.16),rect(.13,-.17,2.09,.79,.96),rect(.13,-.17,2.13,.69,.87)])
        box(.13,-.710,1.73,.98,.081,.095,.76)
        box(.13,0,2.15,.61,.53,.05,.66)
        for sign in [-1,1]:
            box(.13+sign*.246,0,2.21,.075,.55,.091)
            for side in [-1,1]: box(.13+sign*.15,side*.09,2.18,.105,.103,.03,.55)
            with at(sign*1.796,0,1.22,ax=90):
                hoop(0,0,0,.115,.12,.043,.89,16)
        # engraved selector wheels
        for x,y,r,h in [(-1.19,0,.39,.26),(1.26,.05,.355,.23),(-1.52,-.39,.153,.18)]:
            cyl(x,y,1.694,r+.019,.05,.58,48)
            cyl(x,y,1.69+h/2,r,h,.93,56)
            cyl(x,y,1.69+h,r*.81,.038,1,50)
            for a in range(32):
                with at(x,y,1.70+h/2,az=a*360/32):
                    box(r,0,0,.029,.02,h*.79,.77)
                    if a%3==0: box(.65*r,0,h/2+.011,.07,.017,.011,.49)
        box(.63,.235,1.735,.19,.33,.11,.84)
        # rangefinder, screwheads
        box(1.34,-.535,1.194,.57,.042,.25,.51)
        box(1.34,-.562,1.194,.48,.023,.15,.24)
        for x in (-1.31,1.59):
            for z in (.14,1.51):
                with at(x,-.573,z,ax=90): cyl(0,0,0,.044,.015,.5,14)
        # stepped barrel aimed forwards
        with at(.13,-.51,.849,ax=90):
            for r,z,h,v in [(.829,.066,.155,.75),(.798,.162,.09,1),(.75,.223,.044,.4),(.763,.30,.111,.97),(.744,.535,.389,.67),(.741,.764,.064,.99),(.723,.816,.028,.35),(.743,.884,.094,.92),(.71,.964,.056,.45)]:
                cyl(0,0,z,r,h,v,80)
            for a in range(78):
                with at(az=a*360/78):
                    box(.748,0,.548,.045,.039,.343,.90)
                    if a%3==0: box(.723,0,.886,.055,.011,.077,.36)
            for i in range(6):
                hoop(0,0,1.01-i*.021,.743-i*.053,.12,.059,1-i*.099,80)
            cyl(0,0,.915,.48,.018,.225,80)
            reel(0,0,[(.925,.39),(.953,.33),(.99,.23),(1.005,.14),(1.01,.065)],.40,72)
            hoop(0,0,.935,.423,.04,.019,.77)
    # film canister
    for x,y in [(2.17,.38),(2.57,-.53)]:
        cyl(x,y,.632,.336,.954,.87,40)
        for z in [.173,.244,.91,1.08]:
            cyl(x,y,z,.363,.047,.62 if z==.91 else 1,40)
        hoop(x,y,1.14,.18,.105,.071)
        cyl(x,y,1.1,.116,.012,.35)
        for i in range(7):
            with at(x,y,.68,az=(i-3)*13):
                box(0,-.341,0,.04,.015,.19,.38)
    MARKS.append((-1.62,.28,2.14))

def hall(x,y,z,w,d,h,stories=1,roof=.19,n=9):
    with at(x,y,z):
        box(0,0,h/2,w*.97,d*.97,h,.81,.024)
        for level in range(stories):
            top=h*(level+1)/stories
            wh=h/stories*.5
            for side in [-1,1]:
                box(0,side*d*.486,top-wh*.89,w*.94,.021,wh,.29)
                box(side*w*.486,0,top-wh*.89,.021,d*.94,wh,.32)
                for k in range(n+1):
                    box((k/n-.5)*w*.94,side*.494*d,top-wh*.89,.038,.038,wh,.89)
                for k in range(6):
                    box(side*w*.488,(k/5-.5)*d*.94,top-wh*.89,.042,.034,wh,.94)
            box(0,0,top,w+roof,d+roof,.084,1,.014)
            box(0,0,top-.074,w+roof*.60,d+roof*.60,.044,.94)
            box(0,0,top-.13-wh,w+.089,d+.089,.042,.86)
        box(0,0,h+.075,w*.87,d*.86,.095,.94,.02)
        for k in [1,-1]:
            box(0,k*d*.42,h+.132,w*.9,.038,.049)
            box(k*w*.437,0,h+.132,.035,d*.83,.049)

def cooling(x,y,z,r,h):
    with at(x,y,z):
        def rad(t):return r*(.676+.324*((t-.69)/.69)**2)
        prof=[(h*(.11+.89*i/14),rad(i/14)) for i in range(15)]
        reel(0,0,prof,1,60,False)
        reel(0,0,[(u,s-.044) for u,s in prof],.64,60,False)
        cyl(0,0,.2*h,r*.86,.03,.25,60)
        hoop(0,0,h-.005,rad(1)+.023,.083,.076,1,60)
        hoop(0,0,h-.116,rad(1),.036,.068,.96)
        hoop(0,0,h*.11,r+.01,.062,.049)
        cyl(0,0,.045,r*1.07,.09,.87,64)
        for i in range(26):
            with at(az=i*360/26):
                for s in [1,-1]:
                    line([r*1.025,.093*s,.08],[r*.976,0,h*.115],.018,.89)
                # shell formwork
                for a,b in zip(prof,prof[1:]):
                    line([a[1]+.003,0,a[0]],[b[1]+.003,0,b[0]],.009,1,5)
        for s in [-1,1]:
            pipe([(0,s*rad(1),h),(0,s*rad(1),h+.067),(.195,s*rad(1)*.99,h+.067),(.195,s*rad(1)*.99,h)],.013)

def plant():
    box(.39,.12,.075,7.35,3.27,.15,.92,.014)
    box(.39,.12,.19,7.23,3.18,.115,1,.021)
    box(-.67,-1.49,.126,4.51,.93,.25,1,.02)
    cooling(-2.03,.47,.24,.925,2.57)
    cooling(-.12,.77,.24,.79,2.26)
    for i in range(2):
        with at(1.46+.86*i,1.18,.22):
            h=3.16-i*.35
            reel(0,0,[(0,.254),(h,.136)],.95,32,False)
            reel(0,0,[(h-.5,.124),(h,.116)],.4,32,False)
            cyl(0,0,h-.43,.118,.02,.29)
            hoop(0,0,h,.155,.052,.04)
            for u in [.63,.81,.97]:
                hoop(0,0,h*u,.25,.043,.114)
                hoop(0,0,h*u+.091,.236,.013,.012,.73)
                for j in range(8):
                    with at(az=45*j):
                        box(.23,0,h*u+.045,.015,.014,.096,.72)
            for sign in [-1,1]:
                line([sign*.043,-.245,.9],[sign*.043,-.14,h],.013,.8)
            for j in range(15):
                box(0,-.245+j*.0068,.95+j*(h-.95)/15,.10,.012,.022,.59)
    hall(1.67,-.03,.25,2.55,1.31,1.27,2,.13)
    for i in range(4):
        with at(.68+i*.63,.01,1.71):
            box(0,0,0,.48,.83,.14,.9)
            for j in range(6):box(0,-.35+j*.14,.081,.41,.039,.032)
    hall(3.36,.51,.25,.8,1.62,1.06,1,.095,4)
    hall(2.25,-1.11,.25,1.92,.61,.63,1,.11)
    for i in range(5):
        with at(-2.25+i*.71,-1.24,.23):
            cyl(0,0,.412,.323,.79,.97)
            for z in [.09,.65,.808]:cyl(0,0,z,.345,.04,1)
            cyl(0,0,.85,.27,.053,.79)
            hoop(0,0,.925,.323,.016,.016)
            for a in range(8):
                with at(az=45*a):box(.319,0,.87,.016,.017,.12,.77)
            pipe([(0,0,.83),(0,0,1.02),(0,.48,1.02),(0,.48,.59)],.036)
    for i in range(3):
        pipe([(-2.96,-.7,.2),(-2.96,-.7,.52+i*.115),(.21,-.7,.52+i*.115),(.21,-1.19,.52+i*.115),(1.45,-1.19,.52+i*.115)],.051)
    for x in np.arange(-2.67,1.4,.43):
        box(x,-1.727,.38,.063,.06,.35)
        box(x,-1.727,.56,.33,.046,.082)
    for y in [-1.72,-1.81]:line([-2.8,y,.62],[1.46,y,.62],.037)
    for a in range(4):
        with at(3.41,-.64-a*.21,.27):
            box(0,0,.21,.54,.127,.42,.8)
            for i in range(6): box(-.24+.093*i,0,.23,.04,.167,.4)
            for x in [-.17,.17]:cyl(x,0,.53,.031,.24,.56,9)
    MARKS.append((1.46,1.18,3.38))

def gantry(x,y,z,h):
    with at(x,y,z):
        box(0,0,.24,.92,.85,.48,.9,.04)
        for a,b in product([-1,1],repeat=2):
            box(a*.352,b*.27,h/2,.115,.09,h)
            box(a*.296,b*.27,h/2,.05,.165,h,.81)
            box(a*.44,b*.31,h+.62,.145,.12,.82)
        box(0,0,h/2,.41,.37,h,.58)
        for i in range(8):
            box(0,0,h*i/8,.56,.48,.053,.89)
        for i in range(3):
            box(0,0,h-.19+i*.16,1.03+i*.302,.95+i*.162,.094,.85+i*.072,.022)
        hall(0,0,h+.17,1.33,1,.45,1,.46,7)
        box(0,0,h+.84,.73,.62,.15)
        cyl(0,0,h+1,.117,.34,.91)
        cyl(0,0,h+1.26,.036,.39,.92,14)
        for a,b in product([-1,1],repeat=2):
            box(a*.676,b*.41,h+.73,.096,.11,.62)
        # Sweeping helical gallery wrapped around the lift shaft
        for k in range(108):
            f=k/107
            with at(az=f*504-102):
                u=.55+f*(h-.92)
                box(.62,0,u,.23,.08,.041,.95)
                box(.734,0,u+.122,.016,.077,.021,.67)
                if k%3==0:box(.728,0,u+.057,.018,.014,.129,.71)
        for sign in [-1,1]:
            for j in range(3):
                line([sign*.41,.05,h-.67+j*.065],[sign*(.82-j*.072),.05,h+.15],.042,.76)

def viaduct(start,end,y,z):
    w=end-start
    with at((start+end)/2,y,0):
        for x in np.linspace(-w*.47,w*.47,int(w/.98)+1):
            box(x,0,.108,.343,.68,.216,.85)
            box(x,0,z*.5,.174,.374,z-.055,.88)
            loft([rect(x,0,z-.39,.16,.35),rect(x,0,z-.141,.52,.69)])
            box(x,0,z-.109,.58,.73,.084)
        box(0,0,z-.032,w,.628,.099,.86)
        for side in [-1,1]:
            box(0,side*.311,z+.066,w,.064,.15)
            box(0,side*.133,z+.041,w,.038,.06,.54)
            box(0,side*.311,z+.162,w,.023,.024,.72)
        for x in np.linspace(-w*.49,w*.49,int(w/.23)):box(x,0,z+.021,.058,.472,.022,.7)

def city():
    # A cascade of waterfront terraces, tied together by a stepped flood barrier.
    for i in range(14):
        with at(-7.3+i*1.098,1.59):
            h=2.36+(.19 if i in [5,6,7] else 0)
            box(0,0,h/2,1.092,.84,h,.94,.03)
            box(0,-.427,1.254,.989,.029,1.965,.78)
            for k in [-1,1]:
                box(k*.515,-.456,h*.54,.085,.16,h*1.08,1,.016)
                box(k*.463,-.489,h*.47,.028,.084,h*.83,.59)
            box(.486,0,h+.114,.142,1.06,.215,1,.023)
            box(0,0,h+.025,1.03,.84,.089,.97)
            box(0,-.472,h-.097,.943,.095,.06)
            if i in [1,4,6,7,10,12]:
                for j in range(-2,3):
                    box(.161*j,-.453,h*.5,.131,.048,h*.82,.97)
                    box(.161*j,-.482,h*.85,.091,.06,.17,.67)
            else:
                for j,k in product(range(4),range(6)):
                    box((j-1.5)*.209,-.446,.37+k*.312,.105,.03,.112,.18)
                    box((j-1.5)*.209,-.461,.30+k*.312,.128,.049,.026,.92)
            for k in range(4):
                box(-.33+k*.23,-.52,h-.109,.042,.066,.079,.74)
    # The operations tower is part of the back wall.
    gantry(-.24,.63,.01,3.42)
    MARKS.append((-.24,.63,4.88))
    # Plaza supports, catwalks and planted, stepped roof terraces
    rng=np.random.default_rng(410)
    for j,(start,end,y,z) in enumerate([(-5.77,5.72,.02,1.06),(-5,7.18,-1.51,.71),(-3.5,4.72,-2.94,.36)]):
        length=end-start
        for x in np.arange(start+.16,end,.57):
            box(x,y-.55,z/2,.128,.16,z,.81)
            box(x,y-.55,z-.1,.31,.47,.157)
        box((start+end)/2,y,z-.086,length,1.62,.173,.85,.031)
        box((start+end)/2,y,z+.018,length+.098,1.63,.074,1,.023)
        for i,x in enumerate(np.arange(start+.68,end-.38,1.343)):
            if abs(x)<.73 and j==0: continue
            h=rng.uniform(.32,.57)
            levels=2 if i%3==0 or (i==5 and j==0) else 1
            hall(x,y+rng.uniform(-.12,.10),z+.061,1.08,.86,h*levels,levels,.235,5)
            if i%3==1:
                hall(x,y,z+.115+h*levels,.66,.53,.24,1,.11,4)
            elif i%2==0:
                for a in range(3):box(x-.18+a*.18,y-.089,z+.27+h*levels,.138,.24,.08,.87)
            if j<2:
                for k in range(7):
                    box(x+.63,y-.649-k*.067,z-.039*k,.287,.067,.057,.87)
        for i,x in enumerate(np.arange(start+.134,end,.239)):
            box(x,y-.798,z+.118,.019,.024,.15,.76)
        box((start+end)/2,y-.799,z+.19,length,.02,.018,.81)
    # Elevated track with signal masts
    viaduct(-9.54,9.23,-4.0,.48)
    for x in [-7.44,-3.54,1.76,7.6]:
        box(x,-3.68,.979,.044,.035,.95,.64)
        box(x,-3.929,1.425,.043,.755,.041)
    for x in [-6.72,6.97]:
        hall(x,-.159,.09,1.324,1.526,.72,1,.16,6)
        for side in [-1,1]:
            for k in range(3):
                box(x+side*.3,-.547+.29*k,.99,.39,.173,.148,.9,.032)
    for i in range(10):
        with at(-7.91+.353*i,-1.91):
            box(0,0,.16,.301,1.13,.32,.97)
            for k in range(3):cyl(0,-.42+k*.41,.438,.103,.229,.76,10)
    for k in range(5):
        box(7.16,-2.31-k*.143,.124,3.149,.085,.214,1,.022)

def train():
    # A matching orthographic projection keeps both bogies on the viaduct.
    for i in [-1,0,1]:
        with at(i*1.849,0,az=180 if i==-1 else 0):
            for x in [-.59,.59]:
                box(x,0,.071,.35,.34,.127,.37)
            end=.22 if i else 0
            loft([rect(0,0,.121,1.82,.477),rect(0,0,.345,1.82,.477),
                  rect(-end/2,0,.537,1.82-end,.434),rect(-end/2,0,.602,1.771-end,.34)],1)
            for s in [-1,1]:
                box(-end*.5,s*.237,.361,1.8-end,.016,.169,.22)
                for j in range(6):
                    box(-.75+j*(1.5-end)/5,s*.24,.376,.036,.019,.239,.91)
                box(-end*.5,s*.24,.206,1.81-end,.022,.038,.44)
            if i:
                with at(.787,0,.451,ay=47): box(.01,0,0,.038,.43,.229,.25)
            box(-.1,0,.615,.67,.337,.05,.92,.021)
            for j in range(6):
                box(-.32+j*.083,0,.65,.039,.28,.022,.79)
            if i==0:
                for sign in [-1,1]:
                    box(.917*sign,0,.317,.174,.421,.413,.46)

def writer():
    # Mechanics of a manual typewriter, with carriage, key bank and paper guides.
    with at(-.52,-.09,.0):
        box(0,0,.181,3.93,2.884,.36,.84,.071)
        box(0,.567,.607,3.80,1.52,.704,.98,.098)
        box(0,.49,.924,3.009,1.061,.181,.41,.07)
        for x in [-1.71,1.71]:
            box(x,.246,.787,.445,1.775,.74,1,.104)
            with at(x,-.827,.489,ax=21):box(0,0,0,.397,1.373,.515,1,.071)
        with at(0,-.856,.563,ax=17):
            box(0,0,-.18,3.14,1.396,.228,.36)
            for row in range(4):
                for j in range(10+row%2):
                    x=(j-4.5-row%2*.5)*.277
                    y=(row-1.5)*.278
                    cyl(x,y,.024,.076,.23,.48,14)
                    cyl(x,y,.147,.117,.088,.94,22)
                    cyl(x,y,.191,.086,.016,.63,22)
                    hoop(x,y,.201,.111,.016,.019,1,22)
            box(0,-.697,.082,2.15,.209,.156,.95,.043)
        for j in range(32):
            t=(j-15.5)/15.5
            line((t*1.32,.27,1.035),(t*.47,.76,1.28-.36*m.sqrt(1-t*t)),.026,.72)
        for j in [-1,1]:
            box(j*1.6,.78,1.222,.236,1.003,.24,.91,.043)
            cyl(1.26*j,.22,1.196,.296,.081,.44)
            hoop(1.26*j,.22,1.25,.23,.038,.096,.94)
            with at(1.82*j,.828,1.398,ay=90):
                cyl(0,0,0,.18,.89,.83)
                cyl(0,0,j*.38,.22,.229,1)
            box(j*1.23,.647,1.51,.098,.126,.378,.92)
        with at(0,.829,1.37,ay=90):cyl(0,0,0,.236,3.539,.37)
        box(0,.491,1.387,3.633,.076,.095,.75)
        with at(0,.973,1.973,ax=-21):
            box(0,0,0,2.575,.029,1.42)
            for i in range(6):
                box(-.22,-.015,.47-.102*i,1.496-(i%3)*.103,.01,.029,.57)
            box(-.65,-.015,-.15,.674,.011,.048,.3)
        line((-1.92,.579,1.29),(-2.18,.138,1.63),.045)
        box(-2.29,.139,1.63,.357,.157,.084,.81,.024)
    for i,a in enumerate([-5,4,-8]):
        with at(2.145,-.81,.153+.315*i,az=a):
            box(0,0,0,1.424,1.345,.285,.75)
            for sign in [-1,1]:
                box(0,0,sign*.137,1.491,1.382,.048,.96)
            for j in range(4):
                box(0,-.674,.045*j-.072,1.424,.017,.021,.86)
    MARKS.append((-.52,1.233,2.64))

def views():
    # Geometry, azimuth, elevation, view width, resolution, camera offset
    return {
        'camera': (camera, 33, 20, 8.2, 680, 345, 0, .84),
        'plant': (plant, 29, 20, 10.65, 680, 345, .18, 1.53),
        'city': (city, 24, 18, 22.6, 1280, 460, .30, 1.18),
        'writer': (writer, 28, 22, 8.56, 680, 345, -.08, 1.03),
        'train': (train, 24, 18, 6.78, 384, 104, 0, .24)
    }
def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('name', choices=views())
    parser.add_argument('scale', type=float, nargs='?', default=1.5)
    parser.add_argument('samples', type=int, nargs='?', default=60)
    args = parser.parse_args()
    func, ang, el, span, w, h, x, y = views()[args.name]
    if not args.scale >= 1 / h or args.samples < 1:
        parser.error('Expected a positive image size and at least one sample.')
    func()
    render(args.name, ang, el, span, int(w*args.scale), int(h*args.scale), x, y, args.samples)

if __name__ == '__main__':
    main()
