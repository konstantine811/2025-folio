import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {createNoise2D} from 'simplex-noise'

const $=id=>document.getElementById(id)
const settings={seed:2187,height:9,spacing:47,wind:18,altitude:14}
function sampler({seed,height,spacing,wind}){
  const noise=createNoise2D(()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296))
  const a=wind*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  return (x,z)=>{
    const u=x*c+z*s,v=z*c-x*s
    const phase=u/spacing+.35*noise(u*.005,v*.009)+.09*noise(u*.011+48,v*.021)+.055*Math.sin(v*.17)
    const f=phase-Math.floor(phase)
    // Gradual windward rise and short slip face, rounded at both extremes.
    const rise=f/.73,fall=(1-f)/.27
    const round=Math.max(0,.24-Math.abs(rise-fall))
    const k=Math.min(rise,fall)-round*round/.96
    const profile=k*k*(1.94-.94*k)
    const envelope=.86+.32*noise(u*.009+5,v*.009)
    return height*(profile*envelope+.32*noise(x*.006,z*.006)+.056*noise(x*.023,z*.023)-.45)
  }
}
const renderer=new T.WebGLRenderer({antialias:true})
document.body.prepend(renderer.domElement)
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5))
const scene=new T.Scene(),camera=new T.PerspectiveCamera(53,1,.15,1200)
const controls=new OrbitControls(camera,renderer.domElement)
controls.target.set(0,5,0)
camera.position.set(26,11,42)
controls.maxDistance=120
controls.minDistance=4
controls.maxPolarAngle=Math.PI*.49
controls.enablePan=false
const geo=new T.PlaneGeometry(380,380,620,620).rotateX(-Math.PI/2)
const uniforms={sun:{value:new T.Vector3()},warm:{value:1},angle:{value:0}}
const vertexShader=`varying vec3 p,n;
void main(){p=position;n=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`
const common=`varying vec3 p,n;
uniform vec3 sun;
uniform float warm,angle;
float hash(vec2 p){return fract(sin(dot(p,vec2(41.7,289.1)))*43758.54);}
vec3 horizon(){return mix(vec3(.78,.81,.83),vec3(1.,.685,.46),warm);}
vec3 air(vec3 ray){
float h=max(0.,ray.y);
vec3 high=mix(vec3(.048,.19,.36),vec3(.21,.22,.38),warm);
vec3 sky=mix(horizon(),high,1.-exp(-h*3.6));
float d=length(ray-sun);
return sky+vec3(1.,.63,.28)*(.42*exp(-d*7.)+.25*exp(-d*30.))
+vec3(1.,.89,.62)*(1.-smoothstep(.027,.029,d));
}`
scene.add(new T.Mesh(new T.SphereGeometry(600,60,36),new T.ShaderMaterial({
  uniforms,vertexShader,side:T.BackSide,fragmentShader:common+`
  void main(){
    vec3 r=normalize(p-cameraPosition);
    vec3 color=air(r);
    float a=atan(r.x,r.z);
    for(int i=0;i<3;i++){
      float j=float(i);
      float edge=.062-.023*j+.023*sin(10.*a+j*4.)+.013*sin(24.*a+j)+.008*sin(52.*a-2.*j)+.003*sin(138.*a);
      color=mix(color,mix(vec3(.4,.36,.43),horizon(),.78-.085*j),1.-smoothstep(edge-.001,edge+.001,r.y));
    }
    gl_FragColor=vec4(color,1.);
  }`
})))
const material=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader:common+`
void main(){
  vec3 r=p-cameraPosition;
  float d=length(r);
  vec2 wind=vec2(cos(angle),sin(angle));
  float v=dot(p.xz,vec2(-wind.y,wind.x));
  float phase=dot(p.xz,wind)*24.+1.6*sin(v*1.7)+.5*sin(v*3.9+p.x);
  float detail=(1.-smoothstep(.45,3.,fwidth(phase)))*(1.-smoothstep(6.,38.,d));
  vec3 N=normalize(n+vec3(wind.x,0.,wind.y)*cos(phase)*.115*detail);
  float lambert=dot(N,sun);
  float shade=smoothstep(-.07,.09,lambert);
  vec3 shadow=mix(vec3(.43,.35,.32),vec3(.38,.225,.25),warm);
  vec3 sand=mix(vec3(.93,.82,.685),vec3(.98,.58,.29),warm);
  vec3 color=mix(shadow*(.9+.14*N.y),sand*(.83+.31*max(0.,lambert)),shade);
  color+=.018*sin(phase)*detail+.042*smoothstep(2.,8.,p.y);
  color=mix(color,horizon(),1.-exp(-.000069*d*d));
  color+=.016*(hash(gl_FragCoord.xy)-.5);
  gl_FragColor=vec4(color,1.);
}`})
scene.add(new T.Mesh(geo,material))
let height
function rebuild(){
  height=sampler(settings)
  const p=geo.attributes.position
  for(let i=0;i<p.count;i++)p.setY(i,height(p.getX(i),p.getZ(i)))
  p.needsUpdate=true
  geo.computeVertexNormals()
  // Average neighbouring normals to keep grazing light smooth at the crests.
  const n=geo.attributes.normal,copy=n.array.slice(),stride=3*621
  for(let j=1;j<620;j++)for(let i=1;i<620;i++){
    const b=j*stride+i*3
    for(let p=b;p<b+3;p++)n.array[p]=(copy[p]*4+copy[p-3]+copy[p+3]+copy[p-stride]+copy[p+stride])/8
  }
  n.needsUpdate=true
  geo.computeBoundingSphere()
  uniforms.angle.value=settings.wind*Math.PI/180
}
function render(){
  if(!height)return
  const a=settings.altitude*Math.PI/180
  uniforms.warm.value=Math.max(0,Math.min(1,(40-settings.altitude)/32))
  uniforms.sun.value.set(-.84*Math.cos(a),Math.sin(a),-.543*Math.cos(a)).normalize()
  camera.position.y=Math.max(camera.position.y,height(camera.position.x,camera.position.z)+1.65)
  camera.lookAt(controls.target)
  renderer.render(scene,camera)
}
let frame=0
function update(){
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;rebuild();render()})
}
for(const [key,label,min,max,unit] of [
  ['height','Висота дюн',2,16,' м'],['spacing','Відстань між гребенями',26,85,' м'],
  ['wind','Напрямок вітру',-90,90,'°'],['altitude','Висота сонця',4,68,'°']
]){
  const row=document.createElement('label')
  row.innerHTML=label+'<output></output><input type="range" min="'+min+'" max="'+max+'">'
  $('controls').append(row)
  const input=row.querySelector('input')
  input.value=settings[key]
  const show=()=>row.querySelector('output').value=input.value+unit
  show()
  input.oninput=()=>{settings[key]=Number(input.value);show();key==='altitude'?render():update()}
}
$('seed').onclick=()=>{$('number').textContent=++settings.seed;update()}
$('reset').onclick=()=>location.reload()
function resize(){
  camera.aspect=innerWidth/innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth,innerHeight)
  render()
}
controls.addEventListener('change',render)
window.addEventListener('resize',resize)
rebuild()
controls.update()
resize()
