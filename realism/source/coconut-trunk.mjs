import * as T from 'three'

function ring(body,center,radius,y,tone,ridge,phase,first) {
  const {xyz,rgb,tri,uv,sides}=body
  const offset=xyz.length/3
  for(let j=0;j<=sides;j++){
    const a=j*2*Math.PI/sides
    const rib=Math.sin(3*a+phase)
    const size=radius*(1+.037*rib+.026*Math.sin(7*a+.6*y))
    const height=y+ridge*(.023*Math.cos(2*a+.76*y)+.019*(Math.sin(a+.41*y)+.43*Math.sin(5*a+3.1*y)))
    xyz.push(center.x+size*Math.cos(a),height,center.z+size*Math.sin(a))
    rgb.push(tone.r*(1+.08*rib),tone.g,tone.b)
    uv.push(j/sides*.918,height*.882)
    if(first||!j)continue
    const k=offset+j,i=k-1,h=sides+1
    tri.push(i-h,i,k-h,k-h,i,k)
  }
}

function shaft(body,foot,top,seed) {
  const h=top.y-foot.y
  const steps=Math.round(h/.124)
  const size=.827+seed*.21
  const p=new T.Vector3(),tone=new T.Color()
  for(let i=0;i<=steps;i++){
    const t=i/steps
    const arch=Math.sin(t*Math.PI)
    p.lerpVectors(foot,top,t)
    p.x+=arch*(.45-seed*.8)+.127*Math.sin(t*2*Math.PI)
    p.z+=arch*.29*Math.sin(seed*7.92)
    const flare=.14*(1-t)**22+.075*t**13
    const r=size*(.185-.067*t+flare+.008*Math.sin(11*t+seed))
    const y=p.y+.028*arch*Math.cos(1.63*i)+.061*Math.sin(10*t)
    const light=.72+.153*Math.sin(1.25*i+seed)+.29*arch
    ring(body,p,r,y,tone.setHex(0x675747).multiplyScalar(light),1,seed,i===0)
    ring(body,p,r+.007,y+.014,tone.setHex(0x9b8b70).multiplyScalar(light),1,seed,false)
    ring(body,p,r+.004,y+.028,tone.setHex(0x80725e).multiplyScalar(light),1,seed,false)
  }
}

function fruit(body,top,seed) {
  const p=new T.Vector3(),tone=new T.Color()
  const nuts={...body,sides:8}
  for(let i=0;i<12;i++){
    const a=seed*4.03+Math.floor(i/4)*2.16+(i%4)*.413
    const scale=.86+.096*Math.sin(13.37*i+seed)
    const reach=i%4<2?.352:.298
    const base=top.y-(i%4<2?.14:.383)+.044*Math.cos(3.47*i)
    const shell=[0x92a534,0xaea331,0x719330,0xb9a24a][(Math.floor(seed*6)+Math.floor(i/4))%4]
    for(let j=0;j<=6;j++){
      const f=j/6
      const radius=Math.sin(f*Math.PI)*.155*scale*(1.16-f*.28)
      const d=reach+.084-.145*f
      p.set(top.x+Math.cos(a)*d,0,top.z+Math.sin(a)*d)
      ring(nuts,p,radius,base+(f-.5)*.44*scale,tone.setHex(shell).multiplyScalar(.93-.66*f**3),0,a,j===0)
    }
    ring(nuts,p,.024,base+.19*scale,tone.setHex(0x74681d),0,a,false)
    ring(nuts,top,.017,top.y+.028,tone,0,a,false)
  }
}

export function trunks(markers,compact) {
  if(!markers?.length || markers.length>12)throw Error('Missing coconut palm locations')
  const body={xyz:[],rgb:[],tri:[],uv:[],sides:compact?8:12}
  for(const {foot,top} of markers){
    const seed=.5+.5*Math.sin(foot.x*18.15+foot.z)
    shaft(body,foot,top,seed)
    fruit(body,top,seed)
  }
  const mesh=new T.BufferGeometry()
  mesh.setAttribute('position',new T.Float32BufferAttribute(body.xyz,3))
  mesh.setAttribute('color',new T.Float32BufferAttribute(body.rgb,3))
  mesh.setAttribute('uv',new T.Float32BufferAttribute(body.uv,2))
  mesh.setIndex(body.tri)
  mesh.computeVertexNormals()
  mesh.computeBoundingBox()
  mesh.computeBoundingSphere()
  return mesh
}
