import {DoubleSide,LatheGeometry,Vector2,Mesh,IcosahedronGeometry,InstancedMesh,MeshStandardMaterial,Object3D,Color} from 'three'

// Paint in rest coordinates. The filtered edge keeps the shell paste smooth
// through the turn, even on a coarser mobile face.
function facePaint(material,red) {
  const previous=material.onBeforeCompile
  const key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+(red?' vermilion':' emerald')
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer)
    shader.vertexShader='varying vec3 portrait;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n portrait=position;')
    shader.fragmentShader='varying vec3 portrait;\n'+shader.fragmentShader
      .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
        float side=abs(portrait.x),h=portrait.y;
        float wing=(side-.038)/.034;
        float arch=h-1.686-.005*wing-.011*pow(max(0.,wing),3.);
        float r=length(vec2(wing,arch/(arch>0.?.027:.022)));
        float aa=clamp(.53*fwidth(r),.014,.16);
        float shellEdge=1.58+.043*cos(638.*side);
        vec3 kohl=vec3(.008,.004,.015),ivory=vec3(.998,.922,.746);
        vec3 red=vec3(.612,.009,.037),jade=vec3(.003,.085,.06);
        vec3 band=mix(kohl,${red?'red':'jade'},smoothstep(.59-aa,.59+aa,r));
        band=mix(band,kohl,smoothstep(.87-aa,.87+aa,r));
        band=mix(band,${red?'vec3(.98,.59,.077)':'ivory'},smoothstep(1.02-aa,1.02+aa,r));
        band=mix(band,red,smoothstep(1.14-aa,1.14+aa,r));
        band=mix(band,ivory,smoothstep(1.395-aa,1.395+aa,r));
        band=mix(band,${red?'kohl':'jade'},smoothstep(shellEdge-aa,shellEdge+aa,r));
        float mask=(1.-smoothstep(1.72,1.83,r))*smoothstep(.103,.139,portrait.z);
        float mark=abs(side)+max(0.,1.728-h)*.56;
        float brow=(1.-smoothstep(.011,.013,mark))*smoothstep(.146,.17,portrait.z);
        vec3 stripe=mix(red,ivory,smoothstep(.004,.005,mark));
        vec3 ink=mix(band,stripe,brow);
        diffuseColor.rgb=mix(diffuseColor.rgb,ink,.96*max(mask,brow));`)
  }
}

// Keep the embroidered cuff bands attached to the sleeve through elbow bends.
function brocade(material) {
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 textile;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n textile=position;')
    shader.fragmentShader='varying vec3 textile;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec3 local=vec3(abs(textile.x)-.212,textile.y-1.391,textile.z);
        vec3 axis=normalize(vec3(.322,-.176,textile.x<0.?-.022:.051));
        float along=dot(local,axis);
        float edge=abs(along-.257);
        float aa=clamp(fwidth(along),.001,.009);
        float band=1.-smoothstep(.026,.026+aa,edge);
        float stitch=abs(dot(local,vec3(-axis.y,axis.x,0.)));
        float zigzag=abs(edge-.013*abs(sin(stitch*64.)));
        float rib=1.-smoothstep(.003,.003+aa,min(zigzag,abs(edge-.021)));
        if(length(local-axis*along)<.121){
          vec3 border=mix(diffuseColor.rgb*.29,vec3(1.,.593,.119),rib);
          diffuseColor.rgb=mix(diffuseColor.rgb,border,band);
        }`)
  }
}

function beads(label,points,compact){
  const geometry=new IcosahedronGeometry(1,compact?0:1)
  const mat=new MeshStandardMaterial({roughness:.52,metalness:.15})
  const trim=new InstancedMesh(geometry,mat,points.length)
  trim.name=label
  const obj=new Object3D(),tint=new Color()
  points.forEach(([x,y,z,r,c],i)=>{
    obj.position.set(x,y,z)
    obj.scale.set(r,r*1.13,r)
    obj.rotation.set(0,i*2.4,i*.43)
    obj.updateMatrix()
    trim.setMatrixAt(i,obj.matrix)
    trim.setColorAt(i,tint.setHex(c))
  })
  return trim
}

function crownPin(face){
  const {bones,boneInverses}=face.skeleton
  const index=bones.findIndex(b=>b.name==='Head')
  if(index<0)throw Error('Missing head joint')
  return (x,y,z)=>{
    const pin=new Object3D()
    const mount=boneInverses[index]
    pin.position.set(x,y,z).applyMatrix4(mount)
    pin.quaternion.setFromRotationMatrix(mount)
    bones[index].add(pin)
    return pin
  }
}

function crest(pin){
  const shape=[[.105,0],[.123,.032],[.152,.075],[.173,.109]]
  const mesh=new Mesh(new LatheGeometry(shape.map(p=>new Vector2(...p)),48),
    new MeshStandardMaterial({color:0x15111e,roughness:.89,side:DoubleSide,flatShading:true}))
  mesh.name='Plume backing'
  pin(0,2.061,.063).add(mesh)
}

function earrings(pin,red){
  return [-1,1].map(side=>{
    const mount=pin(side*(red?.164:.142),red?1.605:1.565,red?.158:.094)
    const points=[[0,0,0,.007,0xffce55],[0,-.014,0,.007,0xfff7c5],[0,-.033,0,.017,0xe4a128],
      [0,-.034,.011,.011,red?0x146095:0xac142c],[0,-.065,0,.009,0xffde66]]
    for(let n=-1;n<=1;n++)points.push([.012*n,-.053+.004*Math.abs(n),.005,.006,0xfff6d8])
    const drops=beads(side<0?'Left pendant':'Right pendant',points,false)
    mount.add(drops)
    return drops
  })
}

export function costumeFinish(root,red) {
  if(!root?.isObject3D||typeof red!=='boolean')throw TypeError('Invalid performer')
  const face=root.getObjectByName('Dancer_face')
  const silk=root.getObjectsByProperty('isMesh',true).find(o=>o.material.name==='Silk')
  if(!face||!silk)throw Error('Missing performer face or silk')
  facePaint(face.material,red)
  brocade(silk.material)
  const pin=crownPin(face)
  if(red)crest(pin)
  return earrings(pin,red)
}

export function canopy(scene,compact) {
  if(!scene?.isScene||typeof compact!=='boolean')throw Error('Expected the award pavilion')
  const flowers=[]
  for(let j=0;j<=72;j++){
    const t=j%24/24
    const x=6.975*(j/72-.5)
    const y=3.024-.451*Math.sin(Math.PI*t)**.82
    const length=Math.abs(x)<.62?1:j%6===0?10:j%3===0?5:1
    for(let n=0;n<length;n++){
      const tip=n===length-1&&length>1
      const c=tip?0xc82e12:n===length-2?0xfbb21e:0xffefbe
      flowers.push([x,y-.036*(n+.77),-2.081,tip?.034:.021,c])
    }
  }
  scene.add(beads('Flower canopy',flowers,compact))
}
