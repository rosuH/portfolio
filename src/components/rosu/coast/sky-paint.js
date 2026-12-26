// The afternoon sky, painted once into a texture and then only looked up.
// Texels are spent on the band the camera can see: elevation -4..34 degrees is
// stored evenly, the plain wash above it is squeezed into the last rows. East
// and west lie one above the other, so no side is longer than 4096 texels.
import * as T from 'three';
import { composeClouds } from './sky-clouds.js';
import { HORIZON, SUN } from './world.js';

const LOW = -4, HIGH = 34, SHARE = .94;
const rowOf = el => el < HIGH ? Math.max(0, (el - LOW) / (HIGH - LOW)) * SHARE : SHARE + (el - HIGH) / (90 - HIGH) * (1 - SHARE);
const sunAzimuth = Math.atan2(SUN.z, SUN.x), sunElevation = Math.asin(SUN.y / SUN.length());
// Each half repeats this share of its neighbours, so filtering finds no seam.
const LAP = 1 / 256;

const noiseGLSL = `
  // Integer hash: sin() hashes band and repeat on phone GPUs.
  uint scramble(uvec3 q) {
    q=q*uvec3(1664525u,22695477u,214013u)+1013904223u;
    q.x+=q.y*q.z; q.y+=q.z*q.x; q.z+=q.x*q.y; q^=q>>16u;
    q.x+=q.y*q.z; q.y+=q.z*q.x;
    return q.x^q.y;
  }
  float hash(vec3 p) { return float(scramble(uvec3(ivec3(p)+4096))>>8)/16777216.; }
  vec2 hash2(vec3 p) { uint h=scramble(uvec3(ivec3(p)+4096)); return vec2(h&65535u,h>>16)/65536.; }
  float noise(vec3 p) {
    vec3 c=floor(p), f=p-c; f=f*f*(3.-2.*f);
    vec2 o=vec2(0.,1.);
    return mix(
      mix(mix(hash(c),hash(c+o.yxx),f.x),mix(hash(c+o.xyx),hash(c+o.yyx),f.x),f.y),
      mix(mix(hash(c+o.xxy),hash(c+o.yxy),f.x),mix(hash(c+o.xyy),hash(c+1.),f.x),f.y),f.z);
  }
  float fbm(vec3 p) { return .53*noise(p)+.27*noise(p*2.03+7.)+.13*noise(p*4.1+19.)+.07*noise(p*8.3+31.); }
  // Water running back into a drying wash: pale within, a frilled darker rim.
  // One drop per cell at most; frill bends the rim, columns closes the circle.
  float backrun(vec2 p,float frill,float columns,float seed) {
    vec2 c=floor(p); float mark=0.;
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) {
      vec2 q=c+vec2(i,j); vec3 key=vec3(mod(q.x,columns),q.y,seed);
      vec2 kind=hash2(key+vec3(0.,0.,1.));
      if(kind.x<.42) continue;
      float inside=.20+.34*kind.y-length((q+.2+.6*hash2(key)-p)*vec2(1.,1.2))+frill;
      float m=inside>0. ? exp(-inside*20.)-.8*exp(-inside*5.) : exp(inside*60.);
      if(abs(m)>abs(mark)) mark=m;
    }
    return mark;
  }
`;

const placeGLSL = `
  const float LOW=${LOW.toFixed(1)}, HIGH=${HIGH.toFixed(1)}, SHARE=${SHARE};
  const vec3 HORIZON=${HORIZON};
  const vec2 SUN=vec2(${sunAzimuth.toFixed(5)},${sunElevation.toFixed(5)});
`;

// Colour of clear air. Clouds borrow it for their haze, so both agree.
const airGLSL = `
  vec3 clearAir(float azimuth, float el) {
    float toward=.5+.5*cos(azimuth-SUN.x);
    float warm=toward*toward*toward;
    vec3 sky=mix(vec3(.690,.850,.848),vec3(.455,.700,.782),smoothstep(5.,30.,el));
    sky=mix(sky,vec3(.350,.580,.700),smoothstep(26.,90.,el));
    sky=mix(sky,vec3(.945,.892,.815),.44*warm*(1.-smoothstep(12.,60.,el)));
    vec3 cream=mix(vec3(.978,.916,.848),vec3(1.,.900,.765),warm);
    sky=mix(sky,cream,exp(-pow(max(el,0.)/mix(7.4,12.,warm),1.4)));
    // Blue run into cream turns green; a breath of rose keeps it clean.
    sky+=vec3(.034,.002,.014)*exp(-(el-8.5)*(el-8.5)/25.);
    // The sea mist has this colour, whatever the direction.
    return mix(HORIZON,sky,smoothstep(-.6,3.4,el));
  }
`;

const washVertex = `
  uniform vec2 span; varying vec2 at;
  void main() {
    at=vec2(radians(span.x+span.y*position.x),position.y*.5+.5);
    gl_Position=vec4(position.xy,0.,1.);
  }`;

const washFragment = placeGLSL + noiseGLSL + airGLSL + `
  varying vec2 at;
  void main() {
    float el=at.y<SHARE ? mix(LOW,HIGH,at.y/SHARE) : mix(HIGH,90.,(at.y-SHARE)/(1.-SHARE));
    // Noise lives on a cylinder round the viewer, so the wrap has no seam.
    vec3 ring=vec3(cos(at.x),sin(at.x),0.);
    float band=(1.-smoothstep(24.,33.,el))*smoothstep(.5,8.,el);
    // The wash was laid in broad strokes on a tilted sheet: colour runs down
    // unevenly, one stroke dries warmer than the next.
    float run=fbm(ring*2.4+vec3(3.,11.,el*.10))-.5, stroke=fbm(ring*4.+vec3(17.,2.,el*.42+2.*run))-.5;
    vec3 paint=clearAir(at.x,el+band*(7.*run+3.5*stroke));
    paint+=band*(vec3(.085,.030,-.015)*run+vec3(.030,.028,.032)*stroke);
    // Where clouds once were wetted in, and where water crept back.
    vec3 cell=ring*57.3+vec3(5.,8.,el);
    float frill=1.05*(noise(cell*.16)-.5)+.22*(noise(cell*.52+3.)-.5)+.09*(noise(cell*1.7+9.)-.5);
    float creep=backrun(vec2(degrees(at.x)/20.,el/14.+.3),frill,18.,5.);
    creep*=creep>0. ? smoothstep(.40,.72,noise(cell*.13+21.)) : 1.;
    paint=pow(paint,vec3(1.)+vec3(.24,.15,.10)*creep*band);

    // High ice: long fibres combed along a gently sagging wind.
    float bend=el-2.2*sin(at.x*2.+1.)-5.*noise(ring*1.7+5.);
    float veil=smoothstep(.50,.80,noise(ring*2.3+vec3(20.,4.,bend*.13)));
    float fibre=fbm(ring*7.+vec3(9.,2.,bend*1.15+1.6*noise(ring*5.+2.)));
    float ice=veil*smoothstep(.36,.76,fibre)*smoothstep(7.,14.,el)*band;
    paint=mix(paint,vec3(.970,.945,.880),ice*.42);

    vec3 look=vec3(cos(radians(el))*ring.xy,sin(radians(el)));
    vec3 sun=vec3(cos(SUN.y)*vec2(cos(SUN.x),sin(SUN.x)),sin(SUN.y));
    float off=degrees(acos(clamp(dot(look,sun),-1.,1.)));
    paint=mix(paint,vec3(1.,.950,.800),.62*exp(-off*off/520.)+.36*exp(-off*off/34.));
    paint+=(hash(vec3(gl_FragCoord.xy,3.))-.5)/255.;
    gl_FragColor=vec4(paint,1.);
  }`;

const cloudVertex = placeGLSL + `
  uniform vec2 span; attribute vec4 place, form; attribute float wrap;
  varying vec2 at, spot; flat varying vec4 build; flat varying vec3 sunward; flat varying vec2 air;
  void main() {
    // place: azimuth, base, size, haze. form: first lobe, lobes, seed, half width.
    // Draw a little below the base and above the crown.
    vec2 corner=vec2(position.x*form.w,mix(-.30,1.22,position.y*.5+.5));
    float middle=radians(place.y+.5*place.z);
    spot=vec2(place.x+corner.x*place.z/cos(middle),place.y+corner.y*place.z);
    at=corner; build=form; air=place.zw;
    // Sun seen from this cloud: to the right, up, and towards the eye.
    float turn=SUN.x-radians(place.x);
    vec3 light=vec3(cos(SUN.y)*sin(turn),sin(SUN.y),-cos(SUN.y)*cos(turn));
    // Raked sideways, as a painter would, so frontal light still shows form.
    float ahead=light.z*cos(middle)-light.y*sin(middle);
    sunward=normalize(vec3(light.x,light.y*cos(middle)+light.z*sin(middle),ahead*(ahead>0.?.12:.45)));
    gl_Position=vec4((spot.x+wrap-span.x)/span.y,(spot.y-LOW)/(HIGH-LOW)*SHARE*2.-1.,0.,1.);
  }`;

const cloudFragment = placeGLSL + noiseGLSL + airGLSL + `
  uniform highp sampler2D lobeMap; uniform float texel;
  varying vec2 at, spot; flat varying vec4 build; flat varying vec3 sunward; flat varying vec2 air;

  float smax(float a,float b,float k) { float h=max(k-abs(a-b),0.)/k; return max(a,b)+h*h*k*.25; }

  // x: distance inside the outline, y: how far the surface swells to the eye.
  vec2 mass(vec2 p) {
    float edge=-9., swell=-9.;
    int first=int(build.x), last=first+int(build.y);
    for(int i=first;i<last;i++) {
      vec4 l=texelFetch(lobeMap,ivec2(i&63,i>>6),0);
      vec2 q=p-l.xy;
      if(abs(q.x)>l.z+.3) continue;
      q.y*=q.y<0.?2.1:1.;
      float d=length(q)/l.z;
      edge=smax(edge,(1.-d)*l.z,min(.03,.30*l.z));
      swell=smax(swell,l.w+l.z*(sqrt(max(0.,1.-d*d)+.06)-.25-1.6*max(0.,d-1.)),.17);
    }
    return vec2(edge,swell);
  }

  void main() {
    // A brush has one size: arc is measured in degrees, so a small cloud is a few
    // plain strokes and not a tall one shrunk.
    float seed=build.z*13., size=air.x, tall=smoothstep(2.6,6.,size);
    vec2 arc=at*size;
    vec2 drift=vec2(noise(vec3(at*1.9,seed)),noise(vec3(at*1.9,seed+5.)))-.5;
    vec2 hand=vec2(noise(vec3(arc*1.1,seed+9.)),noise(vec3(arc*1.1,seed+14.)))-.5;
    vec2 nib=vec2(noise(vec3(arc*3.7,seed+19.)),noise(vec3(arc*3.7,seed+24.)))-.5;
    vec2 p=at+.17*drift+(.58*hand+.15*nib)/max(size,3.4);
    vec2 here=mass(p);
    if(here.x<-.10) discard;
    float rise=clamp(p.y,0.,1.);
    vec3 veil=clearAir(radians(spot.x),spot.y);

    // Light on the large forms only.
    float tilt=min(sunward.z,-.10)-1.35*(mass(p+sunward.xy*.10).y-here.y)/.10;
    float lit=.5+.5*tilt/(1.+abs(tilt)), blocked=0.;
    for(int i=1;i<=3;i++) {
      float s=.07+.11*float(i*i)*.8;
      blocked=max(blocked,(mass(p+sunward.xy*s).y-here.y-sunward.z*s)/(.18+.7*s));
    }
    // Clouds lit from the front would go blank; let those darken downwards.
    float front=smoothstep(-.15,.10,sunward.z);
    float tone=lit*(1.-.62*smoothstep(0.,1.,blocked))+mix(.32,.66,front)*rise-mix(.10,.34,front);
    tone=mix(.24+.62*rise,tone,tall);
    // Edges of a wash follow the hand, not the form.
    tone+=.20*(noise(vec3(arc*.62,seed+70.))-.5)+.09*(noise(vec3(arc*2.3,seed+75.))-.5);

    // Three flat washes on white paper. Each one stops dry here and runs there.
    float damp=smoothstep(.36,.64,noise(vec3(at*2.6,seed+60.))), wet=smoothstep(.36,.64,noise(vec3(at*2.2,seed+65.)));
    float w1=mix(.03,.20,damp), w2=mix(.022,.17,wet);
    float touch=.42*(noise(vec3(arc*vec2(.55,.95)+hand,seed+110.))-.5);
    float middle=1.-smoothstep(.62-w1,.62+w1,tone+touch), shade=1.-smoothstep(.40-w2,.40+w2,tone), deep=1.-smoothstep(.06,.34,tone);
    vec3 paint=mix(vec3(1.,.982,.925),vec3(.972,.905,.828),middle);
    paint=mix(paint,vec3(.752,.762,.822),shade*mix(.62,1.,tall));
    paint=mix(paint,vec3(.655,.690,.775),.70*deep*tall);
    // Lavender takes up warm light off the sea towards the foot.
    paint+=vec3(.060,.022,-.018)*shade*(1.-smoothstep(.05,.42,rise+.3*drift.x));
    float dregs=(tone-.40+1.4*w2)/(1.1*w2), pool=(1.-wet)*exp(-dregs*dregs);
    float creep=backrun(arc/3.4+seed*.37,.9*nib.x*.12+.22*hand.y,4096.,seed)*shade*tall;
    paint=pow(paint,vec3(1.)+vec3(1.,.9,.7)*(.20*pool+.34*creep));

    // Crisp where sun meets sky, lost along the base and the lee side.
    float strokes=noise(vec3(arc.x*.50,arc.y*2.6,seed+80.)), loose=noise(vec3(at*2.3,seed+30.));
    float foot=1.-smoothstep(.0,.34,rise+.30*(strokes-.5)+.18*(loose-.5));
    float lost=clamp(1.02-1.75*tone+1.2*(loose-.5)+.9*foot,0.,1.);
    float width=mix(1.3*texel/size,.20,lost*lost);
    float cover=smoothstep(0.,width,here.x+.16*lost*(strokes-.5));
    cover*=1.-.88*foot*smoothstep(.30,.62,loose+.25*(strokes-.5));
    // Air bleeds back into the wet parts.
    paint=mix(paint,veil,.42*shade*smoothstep(.46,.74,noise(vec3(at*vec2(2.2,3.),seed+90.))));

    float haze=clamp(air.y+.34*(1.-smoothstep(2.,11.,spot.y)),0.,1.);
    paint=mix(paint,veil,haze);
    cover*=1.-.55*air.y;
    // The blue was painted round the white, and gathers along that edge.
    float rim=.42*(1.-lost)*(1.-haze)*exp(min(here.x,0.)*size*3.2)*(1.-cover);
    float alpha=cover+rim;
    gl_FragColor=vec4(mix(veil*vec3(.80,.87,.90),paint,cover/max(alpha,1e-3)),alpha);
  }`;

function cloudLayer(span, texel) {
  const { lobes, clouds } = composeClouds();
  // A cloud across the seam is drawn on both ends of the sheet.
  const drawn = clouds.flatMap(cloud => {
    const reach = cloud.half * cloud.size * 1.2, copies = [[cloud, 0]];
    if (cloud.azimuth + reach > 178) copies.push([cloud, -360]);
    if (cloud.azimuth - reach < -178) copies.push([cloud, 360]);
    return copies;
  });
  const geometry = new T.InstancedBufferGeometry();
  geometry.instanceCount = drawn.length;
  geometry.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const instanced = (name, size, pick) => geometry.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(drawn.flatMap(pick)), size));
  instanced('place', 4, ([c]) => [c.azimuth, c.base, c.size, c.haze]);
  instanced('form', 4, ([c]) => [c.first, c.count, c.seed, c.half]);
  instanced('wrap', 1, ([, wrap]) => [wrap]);
  const rows = Math.ceil(lobes.length / 256), data = new Float32Array(rows * 256);
  data.set(lobes);
  const lobeMap = new T.DataTexture(data, 64, rows, T.RGBAFormat, T.FloatType);
  lobeMap.needsUpdate = true;
  const layer = new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms: { span, lobeMap: { value: lobeMap }, texel: { value: texel } }, vertexShader: cloudVertex, fragmentShader: cloudFragment,
    transparent: true, depthTest: false, depthWrite: false,
  }));
  layer.renderOrder = 1;
  return layer;
}

const breathe = () => new Promise(resolve => setTimeout(resolve));

// The clouds cost a slow GPU a good part of a second. Painted a strip per task,
// they never hold up the page.
export async function paintSky(renderer, tier) {
  const rich = tier === 'high', width = Math.min(rich ? 4096 : 2560, renderer.capabilities.maxTextureSize), height = width / 4;
  const sheet = new T.WebGLRenderTarget(width, height * 2, { depthBuffer: false });
  sheet.scissorTest = true;
  const span = { value: new T.Vector2() }, plane = new T.PlaneGeometry(2, 2);
  const wash = new T.Mesh(plane, new T.ShaderMaterial({
    uniforms: { span }, vertexShader: washVertex, fragmentShader: washFragment, depthTest: false, depthWrite: false,
  }));
  const studio = new T.Scene(), eye = new T.Camera(), clouds = cloudLayer(span, 180 / width);
  studio.add(wash, clouds);
  for (const mesh of studio.children) mesh.frustumCulled = false;
  const strips = rich ? 8 : 4;
  for (let half = 0; half < 2; half++) {
    span.value.set(180 * half - 90, 90 / (1 - 2 * LAP));
    sheet.viewport.set(0, half * height, width, height);
    for (let i = 0; i < strips; i++) {
      sheet.scissor.set(i * width / strips, half * height, width / strips, height);
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(sheet);
      renderer.render(studio, eye);
      renderer.setRenderTarget(before);
      await breathe();
    }
  }
  clouds.material.uniforms.lobeMap.value.dispose();
  for (const mesh of studio.children) { mesh.geometry.dispose(); mesh.material.dispose(); }
  return sheet;
}

// A dome whose rows follow the texture layout, so plain interpolated texture
// coordinates are right everywhere.
function dome() {
  const rows = [-90, LOW], columns = 128, positions = [], uvs = [], index = [];
  for (let el = -1; el < HIGH; el += 3) rows.push(el);
  rows.push(HIGH, 48, 64, 78, 90);
  rows.forEach((el, j) => {
    const y = Math.sin(el * Math.PI / 180), r = Math.cos(el * Math.PI / 180);
    for (let i = 0; i <= columns; i++) {
      const a = (i / columns * 2 - 1) * Math.PI;
      positions.push(r * Math.cos(a) * 720, y * 720, r * Math.sin(a) * 720); uvs.push(i / columns, rowOf(el));
      if (j && i) { const n = j * (columns + 1) + i, m = n - columns - 1; index.push(n, m, n - 1, m, m - 1, n - 1); }
    }
  });
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return geometry;
}

// Haze where water meets sky, painted after the sea and behind every headland.
// It stands round the viewer at eye level, so the line is always straight, and
// just past the farthest land, where only the last thread of water lies in front.
const MIST = 300;
function seaMist() {
  const geometry = new T.CylinderGeometry(MIST, MIST, 18, 64, 1, true);
  geometry.translate(0, 6, 0);
  const mist = new T.Mesh(geometry, new T.ShaderMaterial({
    side: T.BackSide, transparent: true, depthWrite: false,
    vertexShader: `
      varying vec3 way;
      void main() { way=position/${MIST}.; gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); }`,
    fragmentShader: placeGLSL + `
      varying vec3 way;
      void main() {
        // The edge is lost in one place and found again in the next.
        float azimuth=atan(way.z,way.x);
        float thick=.62+.24*sin(azimuth*7.+1.3)+.14*sin(azimuth*17.+4.*sin(azimuth*3.));
        float below=-way.y/min(mix(.0008,.0040,thick*thick),.9*max(cameraPosition.y,.1)/${MIST}.);
        float bank=(1.-smoothstep(.006,.045,way.y))*(1.-smoothstep(0.,1.,below))*mix(.80,1.,thick);
        gl_FragColor=vec4(sRGBTransferEOTF(vec4(HORIZON,1.)).rgb,bank);
        #include <colorspace_fragment>
      }`,
  }));
  mist.renderOrder = 3; mist.frustumCulled = false;
  return mist;
}

export async function buildSky({ renderer, quality, uniforms }) {
  const sheet = await paintSky(renderer, quality.tier);
  const material = new T.ShaderMaterial({
    side: T.DoubleSide, depthWrite: false,
    uniforms: { sheet: { value: sheet.texture }, time: uniforms.time },
    vertexShader: `
      uniform float time; varying vec2 st;
      void main() {
        // The whole sky swings a few degrees and back over half an hour.
        st=uv+vec2(.011*sin(time*.0035),0.);
        gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
      }`,
    fragmentShader: `
      uniform sampler2D sheet; varying vec2 st;
      void main() {
        float turn=2.*fract(st.x), side=min(floor(turn),1.), margin=.5/float(textureSize(sheet,0).y)*2.;
        vec2 look=vec2(mix(${LAP},${1 - LAP},turn-side),.5*(side+clamp(st.y,margin,1.-margin)));
        // One level only: derivatives would jump where the halves meet.
        vec3 paint=textureLod(sheet,look,0.).rgb;
        // Half a level of ordered noise hides the steps of long gradients.
        paint+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;
        gl_FragColor=vec4(sRGBTransferEOTF(vec4(paint,1.)).rgb,1.);
        #include <colorspace_fragment>
      }`,
  });
  material.addEventListener('dispose', () => sheet.dispose());
  const sky = new T.Mesh(dome(), material);
  sky.name = 'sky'; sky.renderOrder = -10; sky.frustumCulled = false;
  sky.add(seaMist());
  return sky;
}
