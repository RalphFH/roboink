"""Fit small action MLPs to task-specific state feedback laws with Adam on CPU."""
from pathlib import Path
import json
import numpy as np
from scipy.linalg import solve_continuous_are

OUT = Path("public/cells")
OUT.mkdir(parents=True, exist_ok=True)

def train(name,seed,scale,teacher,width=32,steps=3000,sampler=None):
    rng=np.random.default_rng(seed)
    scale=np.array(scale)
    n=len(scale)
    def batch(size):
        x=rng.normal(size=(size,n))*rng.uniform(.045,1.4,(size,1))
        if sampler: x=sampler(rng,size)/scale
        return x,teacher(x*scale)
    k=batch(1)[1].shape[1]
    # The final input column is the hidden bias. Both weight matrices
    # train. The exported physical scales are applied by the runtime.
    a=rng.normal(0,.55/n**.5,(n+1,width))
    b=rng.normal(0,.18,(width,k))
    m=[np.zeros_like(p) for p in (a,b)]
    v=[np.zeros_like(p) for p in (a,b)]
    for step in range(1,steps+1):
        x,y=batch(256)
        x=np.c_[x,np.ones(len(x))]
        h=np.tanh(x@a)
        error=(h@b-y)/len(x)
        da=x.T@((error@b.T)*(1-h*h))
        db=h.T@error
        lr=(.00035+.009*(1-step/steps)**1.25)*np.sqrt(1-.999**step)/(1-.9**step)
        for j,(p,g) in enumerate(((a,da),(b,db))):
            m[j]=.9*m[j]+.1*g
            v[j]=.999*v[j]+.001*g*g
            p-=lr*m[j]/(np.sqrt(v[j])+1e-8)
    x,y=batch(4000)
    print(name,'held-out normalized RMSE',np.sqrt(np.mean((np.tanh(x@a[:-1]+a[-1])@b-y)**2)))
    layers=[dict(weight=p.T.round(9).tolist(),bias=[0]*p.shape[1],activation=act)
            for p,act in ((a[:-1],'tanh'),(b,'linear'))]
    layers[0]['bias']=a[-1].round(9).tolist()
    (OUT/(name+'.json')).write_text(json.dumps(dict(seed=seed,std=scale.tolist(),layers=layers),separators=(',',':'))+'\n')

def crane():
    gains=[]
    for M,I,limit in [(24,.95,190),(44,.55,260)]:
        m,L=24,1.15
        H=np.array([[M+m,m*L],[m*L,I+m*L**2]])
        A=np.zeros((4,4))
        A[:2,2:]=np.eye(2)
        A[2:]=np.linalg.solve(H,[[0,0,-4,0],[0,-m*9.81*L,0,-.48]])
        B=np.zeros((4,1))
        B[2:]=np.linalg.solve(H,[[1],[0]])
        Q=np.diag([350**2,560**2,156**2,80**2])
        gains.append((B.T@solve_continuous_are(A,B,Q,[[1]]))[0]/limit)
    def teacher(x):
        return -np.tanh(np.stack([x[:,i::2]@g for i,g in enumerate(gains)],axis=1))
    train('crane',52411,[.8,.4,.19,.16,.65,.5,.5,.42],teacher,40,5000)


def insert():
    def sample(r,n):
        # Mix approach offsets with fine alignment and jammed contacts.
        xy=r.normal(size=(n,2))*r.choice([.001,.004,.02,.054],(n,1))
        d=np.linalg.norm(xy,axis=1)
        force=r.uniform(0,42,(n,2))*(r.random((n,2))<.26)
        return np.column_stack([xy,d,force])
    def teach(x):
        dx,dy,d,normal,side=x.T
        rise=np.maximum.reduce([(d-.0036)/.0013,(normal-20)/5,(side-7)/2])
        return np.column_stack([np.tanh(dx/.013),np.tanh(dy/.013),np.tanh(rise)])
    train('insert',6321,[.028,.028,.032,22,15],teach,48,8000,sample)

def carry():
    def sample(r,n):
        return np.column_stack([r.uniform(-.004,.018,n),r.uniform(-.09,.28,n)])
    def teach(x):
        # Reactive grip reflex. Increased downward slip or slip rate raises
        # the squeeze command. Both hands get the same inward displacement.
        return (.5+.5*np.tanh((x[:,0]-.003)/.002+x[:,1]/.045))[:,None]
    train('carry',975,[.008,.13],teach,16,3000,sample)

def coffee():
    def teach(x):
        # Track a table target, brake against the observed cup velocity.
        return np.tanh((x[:,:2]-.065*x[:,2:])/.083)
    train('coffee',721,[.18,.15,.25,.25],teach,32,4000)


def lab():
    def teach(x):
        # Shared squeeze reflex from left/right slip and mean slip rate.
        a,b,speed=x.T
        return (.5+.5*np.tanh((np.maximum(a,b)-.006)/.003+speed/.034))[:,None]
    train('lab',217,[.009,.009,.08],teach,32,5000)


if __name__=='__main__':
    coffee()
    lab()
    crane()
    insert()
    carry()
