"""Orthographic rendering utilities for the home page miniatures."""
import math as m
import numpy as np
from PIL import Image
from embreex.rtcore_scene import EmbreeScene
from embreex.mesh_construction import TriangleMesh
from pathlib import Path
import time
from contextlib import contextmanager

TRIS,ALBEDO=[],[]
PI=m.pi
F=np.float32
T=np.eye(3)
O=np.zeros(3)
def rotation(ax,ay,az):
    a,b,c=np.deg2rad([ax,ay,az])
    s,h=m.sin,m.cos
    return (np.array([[h(c),-s(c),0],[s(c),h(c),0],[0,0,1]]) @
        np.array([[h(b),0,s(b)],[0,1,0],[-s(b),0,h(b)]]) @
        np.array([[1,0,0],[0,h(a),-s(a)],[0,s(a),h(a)]]))

@contextmanager
def at(x=0,y=0,z=0,ax=0,ay=0,az=0,scale=1):
    global T,O
    t,o=T,O
    O=O+T@[x,y,z]
    T=T@rotation(ax,ay,az)*scale
    try:
        yield
    finally:
        T,O=t,o

def faces(v,idx,value=1):
    a=(np.array(v,dtype=float) @ T.T+O)[np.asarray(idx)]
    if a.shape[1]==4:
        a=np.vstack((a[:,[0,1,2]],a[:,[2,3,0]]))
    TRIS.append(a)
    ALBEDO.extend([value]*len(a))

def loft(rings,v=1,cap=True):
    n=len(rings[0])
    f=[]
    for k in range(1,len(rings)):
        for j in range(n):
            i=n*(k-1)+j
            e=n*(k-1)+(j+1)%n
            f.append((i,e,e+n,i+n))
    nodes=np.vstack(rings)
    faces(nodes,f,v)
    if cap:
        for r in [rings[0],rings[-1]]:
            faces(r,[(0,j,j+1) for j in range(1,n-1)],v)

def rect(x,y,z,w,d):
    return [(x+a*w/2,y+b*d/2,z) for a,b in [(-1,-1),(-1,1),(1,1),(1,-1)]]

def box(x,y,z,w,d,h,v=1,b=0):
    b=min(b,.45*min(w,d,h))
    rings=[rect(x,y,z-h/2,w,d),rect(x,y,z+h/2-b,w,d)]
    if b: rings.append(rect(x,y,z+h/2,w-2*b,d-2*b))
    loft(rings,v)

def reel(x,y,profile,v=1,n=32,cap=True):
    t=np.arange(n)*2*PI/n
    ca,sa=np.cos(t),np.sin(t)
    loft([np.column_stack((x+r*ca,y+r*sa,np.full_like(t,z))) for z,r in profile],v,cap)

def cyl(x,y,z,r,h,v=1,n=32):
    reel(x,y,[(z-h/2,r),(z+h/2,r)],v,n)
def hoop(x,y,z,r,h,w,v=1,n=48):
    a=z-h/2
    reel(x,y,[(a,r-w),(a,r),(a+h,r),(a+h,r-w),(a,r-w)],v,n,False)

def line(a,b,r=.012,v=.98,n=7):
    off=np.array(b)-a
    length=np.linalg.norm(off)
    if length<1e-6: return
    mid=(off/2+a)
    with at(*mid,ay=m.degrees(m.acos(off[2]/length)),az=m.degrees(m.atan2(off[1],off[0]))):
        cyl(0,0,0,r,length,v,n)

def pipe(pts,r=.012,v=1):
    for a,b in zip(pts,pts[1:]): line(a,b,r,v)

def normalize(q):
    return q/np.maximum(np.linalg.norm(q,axis=-1,keepdims=True),1e-8)

def render(name,ang,el,span,width,height,cx,cy,samples,out=Path('.')):
    # Orthographic camera, diffuse skylight with ambient occlusion, soft sun
    # and a transparent shadow catcher so the paper grid shows through.
    t0=time.time()
    triangles=np.ascontiguousarray(np.vstack(TRIS),dtype=F)
    vals=np.array(ALBEDO,dtype=F)
    scene=EmbreeScene()
    mesh=TriangleMesh(scene,triangles)
    a,b=np.deg2rad([ang,el])
    right=np.array([np.cos(a),-np.sin(a),0],F)
    up=np.array([np.sin(a)*np.sin(b),np.cos(a)*np.sin(b),np.cos(b)],F)
    eye=np.cross(right,up)
    sun=normalize(np.array([.94,-.30,1.3],F))
    s1=normalize(np.cross(sun,[0,1,0]))
    s2=np.cross(sun,s1)
    rng=np.random.default_rng(4111)
    def projection(point):
        return round((np.dot(point,right)-cx)/span*width+width/2),round(height/2-(np.dot(point,up)-cy)/span*width)
    screen=triangles.reshape(-1,3)@np.stack([right,up]).T
    print(name,len(triangles),'extent',screen.min(0),screen.max(0),'canvas',width,height,flush=True)
    for p in MARKS: print('marker',projection(p),flush=True)
    rgba=np.empty((height,width,4),dtype=np.uint8)
    for start in range(0,height,128):
        yi,xi=np.mgrid[start:min(start+128,height),0:width]
        xx=(xi.ravel().astype(F)+.5-width/2)*(span/width)+cx
        yy=(height/2-yi.ravel().astype(F)-.5)*(span/width)+cy
        ori=xx[:,None]*right+yy[:,None]*up+eye*F(120)
        dirs=np.full_like(ori,-eye)
        hit=scene.run(ori,dirs,output=1)
        ground=hit['primID']<0
        n=normalize(hit['Ng'])
        n[n@eye<0]*=-1
        n[ground]=[0,0,1]
        dist=hit['tfar']
        dist[ground]=ori[ground,2]/eye[2]
        pt=ori+dist[:,None]*dirs+n*F(.00035)
        ao=np.zeros(len(n),F)
        direct=np.zeros_like(ao)
        light=n@sun
        floor=np.maximum(.0,light)
        # Cosine-weighted hemisphere and a disk shaped light. Each pixel has its
        # own sample rotation, preventing bands near the model's contact edges.
        tangent=normalize(np.cross(n,np.where((np.abs(n[:,2])>.8)[:,None],np.array([0,1,0],F),np.array([0,0,1],F))))
        bitan=np.cross(n,tangent)
        phase=rng.random(len(n),dtype=F)*(2*PI)
        for i in range(samples):
            r=(i+.5)/samples
            f=phase+F(2.399963*i)
            u,w=np.cos(f)*F(m.sqrt(r)),np.sin(f)*F(m.sqrt(r))
            d=tangent*u[:,None]+bitan*w[:,None]+n*F(m.sqrt(1-r))
            z=scene.run(pt,d,query='DISTANCE')
            ao+=1/(1+z*F(1.7))
            if i%2==0:
                d=sun+(u[:,None]*s1.astype(F)+w[:,None]*s2.astype(F))*F(.105)
                z=scene.run(pt,d,query='DISTANCE')
                direct+=(z>100)
        ao/=samples
        direct/=m.ceil(samples/2)
        # AO is strongest on recessed windows and inside the eaves.
        sky=(.65+.14*n[:,2])*(1-.91*ao)
        brightness=sky+.31*floor*direct
        tone=(brightness*vals[hit['primID']])**.65
        rgb=tone[:,None]*np.array([249,245,239],F)+np.maximum(1-tone[:,None],0)*np.array([3,7,15],F)
        alpha=np.ones(len(n),F)
        rgb[ground]=[38,38,47]
        alpha[ground]=((1-direct)*.255+ao*.87)[ground]
        border=np.minimum(np.minimum(xi,width-1-xi),np.minimum(yi,height-1-yi)).ravel()
        alpha[ground]*=np.clip(border[ground]/(width*.042),0,1)
        rgba[start:start+len(yi)]=np.clip(np.column_stack((rgb,alpha*255)).reshape(len(yi),width,4),0,255).astype(np.uint8)
    im=Image.fromarray(rgba)
    im.save(out/(name+'.webp'),quality=94,method=5)
    print(name,'done',round(time.time()-t0,2),flush=True)
MARKS=[]
