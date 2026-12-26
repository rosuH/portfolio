import * as T from 'three';
import { HORIZON, SUN, coastGLSL, randomSource, waveGLSL } from './world.js';

export function buildSea({ renderer, quality, uniforms }) {
  const tile = washTile(renderer, quality.tier === 'low' ? 256 : 512);
  const sea = new T.Mesh(shoreGrid(quality.tier), paintedSea(tile, uniforms));
  sea.name = 'sea'; sea.renderOrder = 2; sea.frustumCulled = false;
  return { object: sea };
}

// The grid lives in shore coordinates: x is the bearing around the island, y
// counts waves out from the waterline. Rows therefore follow every curve of the
// beach, sit close together in the surf and stretch smoothly to the horizon.
function shoreGrid(tier) {
  const [columns, surf, open] = tier === 'low' ? [150, 76, 20] : [260, 124, 32];
  const vertices = [], index = [], bunch = 3.2, rows = surf + open;
  for (let j = 0; j <= rows; j++) {
    const waves = j <= surf ? -.71 + 5.4 * j / surf : 4.69 + 19.3 * (j - surf) / open;
    for (let i = 0; i <= columns; i++) {
      const v = 2 * i / columns - 1;
      vertices.push(.04 + Math.PI * Math.sinh(bunch * v) / Math.sinh(bunch), waves, 0);
    }
  }
  // Far rows first, so a crest near the viewer is painted over the water behind it.
  const row = columns + 1;
  for (let j = rows - 1; j >= 0; j--) for (let i = 0; i < columns; i++) {
    const a = j * row + i, b = a + row;
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(index);
  return geometry;
}

// Cell centres for the foam, thrown like darts that keep a changing distance:
// tight clusters of small holes run into wide open ones. The square wraps.
function foamSeeds() {
  const rand = randomSource(77), turn = Math.PI * 2, seeds = [];
  const wrap = d => d - Math.round(d);
  for (let tries = 0; tries < 3000 && seeds.length < 120; tries++) {
    const x = rand(), y = rand(), lull = .5 + .28 * Math.sin(turn * (x + .22 * Math.sin(turn * y))) + .22 * Math.cos(turn * (2 * y - x));
    const reach = .042 + .135 * lull * lull;
    if (seeds.every(s => Math.hypot(wrap(s.x - x), wrap(s.y - y)) > .5 * (reach + s.reach))) seeds.push({ x, y, reach });
  }
  return seeds.map(({ x, y, reach }) => new T.Vector3(x, y, 1 / (reach * reach)));
}

// One small repeating tile holds every pattern the water needs, painted once on
// the GPU. r: foam cells, 0 on the threads between them and 1 at the centre;
// g, b: soft noise; a: grain that frays edges. Mipmaps then fade the patterns
// with distance instead of letting them shimmer.
function washTile(renderer, size) {
  const seeds = foamSeeds();
  const tile = new T.WebGLRenderTarget(size, size, {
    depthBuffer: false, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping,
    generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter,
    anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy()),
  });
  const brush = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { seeds: { value: seeds } },
    vertexShader: 'varying vec2 st; void main() { st=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `
      varying vec2 st; uniform vec3 seeds[${seeds.length}];
      float hash(vec2 c,float count,float salt) {
        uvec3 q=uvec3(ivec3(mod(c,count),salt))*uvec3(1664525u,22695477u,214013u)+1013904223u;
        q.x+=q.y*q.z; q.y+=q.z*q.x; q.z+=q.x*q.y; q^=q>>16u;
        q.x+=q.y*q.z; q.y+=q.z*q.x;
        return float((q.x^q.y)>>8)/16777216.;
      }
      float soft(float count,float salt) {
        vec2 p=st*count, c=floor(p), f=p-c; f*=f*f*(f*(f*6.-15.)+10.);
        return mix(mix(hash(c,count,salt),hash(c+vec2(1,0),count,salt),f.x),mix(hash(c+vec2(0,1),count,salt),hash(c+1.,count,salt),f.x),f.y);
      }
      void main() {
        float m=.56*soft(5.,1.)+.29*soft(11.,2.)+.15*soft(23.,3.);
        float n=.56*soft(5.,4.)+.29*soft(11.,5.)+.15*soft(23.,6.);
        // Pull the threads out of true so they curl.
        vec2 at=st+.085*(vec2(m,n)-.5)+.022*(vec2(soft(29.,7.),soft(29.,8.))-.5);
        float near=1e4, next=1e4;
        for(int i=0;i<${seeds.length};i++) {
          vec2 d=at-seeds[i].xy; d-=floor(d+.5);
          float q=dot(d,d)*seeds[i].z;
          if(q<near) { next=near; near=q; } else next=min(next,q);
        }
        gl_FragColor=vec4(1.-sqrt(near/next),m,n,.5*soft(17.,9.)+.3*soft(37.,10.)+.2*soft(73.,11.));
      }`,
  }));
  brush.frustumCulled = false;
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(tile);
  renderer.render(brush, new T.Camera());
  renderer.setRenderTarget(before);
  brush.geometry.dispose(); brush.material.dispose();
  return tile;
}

// Rollers. A wave leaves the horizon every 4.35 s; each second one is large and
// reaches the waterline exactly when runup() sends its sheet up the sand.
const surfGLSL = `
  const float ISLAND=19.;
  float sq(float x) { return x*x; }
  // x: where this water meets the beach. y: metres offshore.
  vec2 shoreAt(vec2 p) { float u=-distToBeach(p); return vec2(p.x/(1.+u/ISLAND),u); }
  vec2 fromShore(float bearing,float u) {
    float rho=1.+u/ISLAND, x=55.*rho*sin(bearing);
    return vec2(x,20.-.20*x+1.65*sin(x*.096)+.60*sin(x*.251)-ISLAND*rho*cos(bearing));
  }
  // Waves slow down and crowd together as the water shoals.
  float wavesTo(float u) { return 3.33*log(1.+u/15.); }
  float metresTo(float waves) { return 15.*(exp(waves/3.33)-1.); }
  float beat(float x) { return time/8.7+x*.012+.05*sin(x*.7); }
  // Close in, crests take on the scallops of the swash; farther out they run smooth.
  float phaseAt(vec2 q) { return 2.*beat(q.x)-.10*sin(q.x*.7)*smoothstep(1.,9.,q.y)-.10+wavesTo(q.y); }
  float chance(float n) { return fract(sin(n*12.9898)*4375.85); }
  float isMajor(float n) { return 1.-mod(n,2.); }
  // Out at sea no two crests keep the same distance or run quite parallel. The
  // offset, in waves, is gone where a crest has to meet its own swash.
  float stagger(vec2 q,float n) {
    float k=6.2831853*chance(n+.11);
    return smoothstep(2.,12.,q.y)*(.12*sin(k)+.08*sin(q.x*.11+2.*k));
  }
  // Peaks wander along each crest, so it breaks in sections instead of as a bar.
  float section(float x,float n) {
    float k=40.*chance(n+.37);
    return .5+.31*sin(x*(.13+.08*chance(n+.71))+k)+.19*sin(x*.37-1.7*k);
  }
  // Between its peaks a crest sinks back into the sea.
  float stands(float x,float n) { return smoothstep(.26,.64,section(x,n)); }
  // The bay behind the page copy is the quiet side.
  float bustle(float x) { return smoothstep(-13.,1.,x); }
  float power(float n) { return mix(.24+.34*chance(n),.72+.48*chance(.5*n),isMajor(n)); }
  // Metres offshore where wave n breaks.
  float breakLine(float x,float n) {
    return mix(2.0,3.4,isMajor(n))+mix(2.2,4.8,isMajor(n))*power(n)*section(x,n)*mix(.35,1.,bustle(x));
  }
  float brokenBy(vec2 q,float n) {
    float line=breakLine(q.x,n);
    return 1.-smoothstep(line-2.4,line+.5,q.y);
  }
  // The lee of the island is sheltered.
  float exposure(vec2 p) {
    return 1.-.85*smoothstep(-10.,8.,p.y-20.+.20*p.x);
  }
  struct Roller { float n, s, size, rise, steep, broken, lip, live, line, reach; };
  Roller rollerAt(vec2 q,float open) {
    Roller r;
    float phase=phaseAt(q), u=q.y;
    r.n=floor(phase+.5);
    float w=phase-r.n, wavelength=(15.+u)/3.33;
    r.line=breakLine(q.x,r.n); r.live=stands(q.x,r.n)*open;
    r.s=(w-stagger(q,r.n))*wavelength;
    r.steep=1.-smoothstep(r.line,r.line+13.,u);
    r.broken=brokenBy(q,r.n);
    r.lip=(1.-smoothstep(r.line-.1,r.line+1.6,u))*smoothstep(r.line-2.4,r.line-.5,u);
    // Flat where the grid turns coarse, and so along the whole horizon.
    float tall=.60*power(r.n)*(.62+.60*section(q.x,r.n))*(1.-smoothstep(6.,46.,u));
    float shoal=.07+.082*max(u,0.);
    tall=tall*shoal/pow(pow(tall,4.)+pow(shoal,4.)+1e-9,.25);
    r.size=r.live*mix(mix(.12,.42,isMajor(r.n)),1.,bustle(q.x))*tall*smoothstep(-.1,mix(2.6,1.3,isMajor(r.n)),u);
    r.reach=r.s<0. ? mix(.21*wavelength,.44,r.steep) : mix(.21*wavelength,1.15,r.steep);
    float bell=1./cosh(clamp(r.s/r.reach,-6.,6.)), hush=1.-4.*w*w;
    r.rise=bell*bell*hush*hush;
    return r;
  }
`;

const seaVertex = waveGLSL + coastGLSL + surfGLSL + `
  varying vec3 world, facing; varying vec2 rest, inshore;
  vec3 surface(float bearing,float waves) {
    float u=metresTo(waves);
    vec2 p=fromShore(bearing,u), q=vec2(55.*sin(bearing),u);
    rest=p;
    Roller r=rollerAt(q,exposure(p));
    float calm=smoothstep(.5,8.,u)*(1.-smoothstep(30.,60.,u));
    float heaped=1.+r.broken*(.13*sin(1.3*q.x+5.*r.n)+.08*sin(3.1*q.x-3.*r.n));
    float y=r.size*r.rise*heaped+swells(p)*calm;
    // Water draws back in front of a steepening wave, and its lip leans over.
    y-=.16*r.size*r.steep*exp(-sq((r.s+1.15)/.62));
    float lean=r.size*r.rise*r.rise*(.30*r.steep+.75*r.lip);
    p=fromShore(bearing,u-lean);
    y+=runup(p);
    // Beyond the sheet the grid lies on the sand.
    y=max(y,-.145*(u-lean)+.012);
    return vec3(p.x,y,p.y);
  }
  void main() {
    float bearing=position.x, waves=position.y;
    // Rows gather under each crest and travel with it.
    float phase=phaseAt(vec2(55.*sin(bearing),metresTo(waves)));
    float gather=.78*smoothstep(-.71,-.1,waves)*(1.-smoothstep(3.4,4.6,waves));
    waves-=gather*sin(6.2831853*(phase+.025))/6.2831853;
    float along=.004, across=.006;
    vec3 a=surface(bearing+along,waves)-surface(bearing-along,waves);
    vec3 b=surface(bearing,waves+across)-surface(bearing,waves-across);
    world=surface(bearing,waves);
    inshore=normalize(fromShore(bearing,metresTo(waves))-fromShore(bearing,metresTo(waves)+1.));
    facing=normalize(cross(a,b));
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    // The last rows stand for the horizon and must survive the far plane.
    gl_Position.z=min(gl_Position.z,.99999*gl_Position.w);
  }
`;

const seaFragment = waveGLSL + coastGLSL + surfGLSL + `
  uniform sampler2D washes; uniform vec2 sunSide;
  varying vec3 world, facing; varying vec2 rest, inshore;
  // Gradients come from the still surface: moving or per-wave offsets then never
  // disturb the mip level, and lookups may sit inside branches.
  vec2 acrossP, downP, acrossQ, downQ;
  vec4 onSea(vec2 p,vec2 scale) { return textureGrad(washes,p*scale,acrossP*scale,downP*scale); }
  vec4 onShore(vec2 q,vec2 scale) { return textureGrad(washes,q*scale,acrossQ*scale,downQ*scale); }

  // Foam is cloth that tears as it stretches along the shore. cover: how much is
  // left. Threads run from heavy knots to nothing, so many cells stay open.
  // x: opacity, y: light, full on a knot and thin at the rim of a hole.
  vec2 lace(vec2 q,float cover,float blur) {
    q+=vec2(1.7,.60)*(onShore(q,vec2(.070,.130)).gb-.5);
    vec4 web=onShore(q,vec2(.080,.205));
    float knots=onShore(q+6.3,vec2(.150,.330)).g;
    float width=cover*(.12+1.75*smoothstep(.30,.68,knots));
    // Smaller cells perforate the torn edges of large ones.
    float cell=web.r+.30*(web.a-.5)+.55*(onShore(q+3.1,vec2(.230,.520)).r-.40)*smoothstep(1.5,.5,width);
    float wet=blur*(.6+2.*web.b);
    return vec2((1.-smoothstep(width-wet,width+wet,cell))*smoothstep(.04,.22,width),1.-smoothstep(.0,1.1,cell/max(width,.05)));
  }
  // Layers melt into each other instead of cutting one another out.
  void over(inout vec2 foam,vec2 layer) {
    foam=vec2(max(foam.x,layer.x),mix(foam.y,layer.y,smoothstep(-.35,.35,layer.x-foam.x)));
  }

  void main() {
    vec2 p=rest, q=shoreAt(p); float u=q.y;
    acrossP=dFdx(p); downP=dFdy(p); acrossQ=dFdx(q); downQ=dFdy(q);
    vec3 toEye=cameraPosition-world; float range=length(toEye); toEye/=range;
    float open=exposure(p), footprint=max(length(acrossP),length(downP));
    float sunward=dot(-normalize(toEye.xz),sunSide);
    vec3 normal=normalize(facing*vec2(1.8*(1.-smoothstep(30.,80.,range)),1.).xyx);
    if(!gl_FrontFacing) normal=-normal;

    // Colour by depth: warm film, pale aqua, turquoise, blue-teal.
    vec4 broad=onSea(p+vec2(.10,.06)*time,vec2(.0040,.0095));
    vec4 mid=onSea(p+vec2(-.07,.10)*time+31.,vec2(.013,.036));
    float bar=smoothstep(.40,.66,.6*broad.b+.4*mid.b)*exp(-sq((u-13.-9.*(broad.g-.5))/4.2));
    float depth=.145*u-1.05*bar;
    float shelf=u+22.*(broad.g-.5)+6.*(mid.g-.5);
    vec3 painted=mix(vec3(.720,.830,.745),vec3(.500,.755,.720),smoothstep(.10,1.15,depth));
    painted=mix(painted,vec3(.288,.632,.655),smoothstep(.7,2.3,depth));
    painted=mix(painted,vec3(.240,.533,.608),smoothstep(15.,110.,shelf));

    // Broad washes laid side by side. Pigment pools along part of their rims.
    // Far out only long wet bands are left; finer ones would comb the horizon.
    float distant=smoothstep(25.,95.,range);
    float load=mix(.5*broad.b+.5*mid.g,onSea(p+vec2(.10,.06)*time,vec2(.0012,.0030)).b,distant);
    float dry=(1.-distant)*smoothstep(.44,.60,mid.b+.4*(broad.g-.5)), into=load-.5;
    float wash=smoothstep(-mix(.09,.018,dry),mix(.09,.018,dry),into);
    painted+=vec3(.070,.056,.034)*(.5-wash)*smoothstep(1.,9.,u)*(1.-.45*distant);
    painted*=1.-vec3(.17,.10,.06)*dry*smoothstep(-.018,.006,into)*exp(-max(into,0.)/.030)*smoothstep(3.,12.,u);

    Roller r=rollerAt(q,open);
    float far=smoothstep(20.,150.,range);
    float glance=pow(1.-clamp(dot(normal,toEye),0.,1.),3.);
    vec3 skyTone=mix(vec3(.810,.855,.790),vec3(.565,.750,.780),smoothstep(.02,.60,reflect(-toEye,normal).y));
    painted=mix(painted,skyTone,(.03+.34*glance)*(1.-.80*far)*smoothstep(.1,1.5,depth+.3));

    // The face of a roller takes two heavier washes: one lost towards the foot, one
    // with a wandering dry edge higher up. Water drawn up the face streaks them.
    float front=(1.-smoothstep(-.12,.10,r.s/r.reach))*smoothstep(.05,.24,r.size);
    if(front>0.) {
      vec4 drawn=onShore(vec2(q.x+.5*r.s,.45*r.s+2.3*r.n),vec2(.120,.150));
      float climb=r.rise+.34*(drawn.g-.5)+.16*(drawn.a-.5);
      vec3 heavy=mix(vec3(.330,.625,.610),vec3(.170,.450,.520),smoothstep(.4,1.8,depth));
      float glaze=.62*smoothstep(.02,.66,climb)+.38*smoothstep(.56,.66,climb+.6*(drawn.b-.5));
      painted=mix(painted,heavy,(.80-.32*toEye.y)*front*glaze);
      // The thin top is paler, and lights up where the low sun stands behind it.
      float through=front*smoothstep(.70,.92,climb)*mix(.30,1.,smoothstep(-.15,.45,sunward)*smoothstep(.36,.52,drawn.b));
      painted=mix(painted,vec3(.660,.825,.690),.85*through*(1.-.7*toEye.y));
    }

    // A few long brush marks. Two layers pass through each other, so the marks
    // form and close where they are instead of sliding over the water.
    if(range<80.) {
      float marks=.5*onSea(p+vec2(.22,.30)*time,vec2(.040,.170)).g+.5*onSea(p+vec2(-.25,.14)*time+17.,vec2(.034,.150)).b;
      float quiet=(1.-.6*toEye.y)*smoothstep(5.,14.,u)*smoothstep(.40,.62,broad.g+.3*(mid.b-.5))*(1.-smoothstep(28.,80.,range));
      painted=mix(painted,vec3(.660,.800,.765),.34*quiet*smoothstep(.590,.640,marks));
      painted=mix(painted,painted*vec3(.80,.90,.93),.55*quiet*(1.-smoothstep(.370,.420,marks)));
    }

    // Gusts drag ruffled, darker patches downwind.
    vec2 downwind=vec2(.66,.75);
    if(windGust>.02) {
      vec2 g=p-downwind*time*2.2;
      float paw=smoothstep(.47,.62,onSea(g,vec2(.015,.026)).g+.12*(mid.b-.5))*windGust*smoothstep(8.,20.,u);
      float ruffle=smoothstep(.44,.60,onSea(g-downwind*time*.7,vec2(.11,.36)).b);
      painted=mix(painted,painted*vec3(.70,.85,.90),paw*(.45+.45*ruffle*(1.-.6*toEye.y)*(1.-smoothstep(20.,70.,range))));
    }

    // Towards the low sun the water carries a warm sheen, laid on as a broken wash.
    // Separate glints would blink and read as litter from above.
    float skim=smoothstep(.45,.98,sunward)*(1.-smoothstep(.04,.24,toEye.y))*smoothstep(1.,6.,u);
    painted=mix(painted,vec3(1.,.950,.820),.30*skim*(1.-front)*smoothstep(.36,.64,mid.a+.5*(broad.b-.5)));

    // Sun through the shallows gathers into slow wavering bands on the bed.
    float film=clamp(.16+1.-exp(-2.3*max(depth,0.))+.45*front*r.rise,0.,1.);
    if(u<13.) {
      float ripple=onShore(q+vec2(.16,.05)*time,vec2(.075,.150)).g+onShore(q+vec2(-.12,.09)*time+7.,vec2(.090,.190)).b-1.;
      float shallow=smoothstep(.0,.8,u)*(1.-smoothstep(5.,12.,u))*smoothstep(.42,.60,mid.b);
      float band=(1.-smoothstep(.0,.075,abs(ripple)))*shallow*(1.-.9*smoothstep(.05,.35,r.rise))*(1.-smoothstep(.05,.30,footprint));
      painted=mix(painted,vec3(.925,.960,.840),.32*band);
      film=mix(film,1.,.20*band);
    }

    // Whitewater rides on the wave. What it leaves stays put: nearly solid behind
    // the front, then torn into rafts, then a milky stain.
    float milk=0., blur=.045+1.1*footprint;
    vec2 foam=vec2(0.,1.);
    if(u<13.&&u>-1.) {
      float phase=phaseAt(q);
      for(int i=0;i<2;i++) {
        float n=r.n-float(i), age=max(phase-n-stagger(q,n),0.), fresh=exp(-2.6*age);
        float laid=brokenBy(q,n)*stands(q.x,n)*open*mix(.70,1.,isMajor(n))*smoothstep(.0,.06,age)*smoothstep(-.4,.6,u);
        if(laid<.01||age>1.28) continue;
        float raft=onShore(q+vec2(9.3,4.1)*n,vec2(.042,.110)).g;
        laid*=smoothstep(.62-.60*fresh,.80-.42*fresh,raft)*(1.-smoothstep(.70,1.28,age));
        if(laid<.01) continue;
        over(foam,lace(q+vec2(5.3,2.9)*n,laid*mix(.34,1.20,fresh),blur));
        milk=max(milk,laid*mix(.55,1.,fresh));
      }
      foam.y=.45+.55*foam.y;

      // Breaking starts as a thin broken line that runs along the crest ahead of
      // the fall. Water spills from that line in tongues of uneven length.
      float soon=r.live*(1.-smoothstep(r.line+.5,r.line+2.6,u))*smoothstep(-.2,.8,u);
      if(soon>0.&&r.s>-3.5&&r.s<1.2) {
        vec4 boil=onShore(vec2(q.x,.8*r.s+.26*time)+3.7*r.n,vec2(.090,.170));
        vec4 curd=onShore(vec2(q.x,.8*r.s+.20*time)+2.9*r.n,vec2(.210,.330));
        vec4 reel=onShore(vec2(q.x,.12*time+5.3*r.n),vec2(.050,.130));
        float pixel=length(vec2(acrossQ.y,downQ.y)), run=soon*smoothstep(.05,.18,r.size)*smoothstep(.62-.26*soon,.84-.26*soon,reel.a+.7*(reel.g-.5));
        float thick=max(.02+.15*run,1.2*pixel), thread=smoothstep(.0,.3,run)*(1.-smoothstep(.2*thick,thick,abs(r.s+.45*(curd.a-.5))));
        float fall=r.live*brokenBy(vec2(q.x,u-r.s),r.n)*smoothstep(-.2,.8,u);
        float toe=fall*(.20+1.5*r.size)*(.45+1.35*smoothstep(.25,.80,reel.g+.35*(reel.a-.5)));
        float crown=.05+.50*fall, frayed=fall*(.62*(curd.a-.5)+.30*(boil.g-.5));
        float ahead=r.s+toe+frayed, soft=max(.03+.12*boil.b*fall,.8*pixel);
        float white=smoothstep(-soft,soft,ahead)*(1.-smoothstep(crown-.30*fall,crown+.20,r.s+1.6*frayed))*smoothstep(.02,.20,fall+.22*(curd.a-.5));
        // One cool wash at the toe, warm paper above, a few dabs between.
        float up=ahead/(toe+crown);
        float lit=smoothstep(-.15,.80,up)+.55*(curd.a-.5)-.55*smoothstep(.48,.66,boil.g+.5*(curd.b-.5))*(1.-smoothstep(.5,1.1,up));
        over(foam,vec2(white,clamp(lit,0.,1.)));
        over(foam,vec2(thread,1.));
        painted*=1.-vec3(.22,.12,.09)*fall*exp(-sq(min(ahead,0.)/.35))*smoothstep(.1,.8,u);
      }
    }

    // Swash: a thin sheet with a soft white front. It drains and leaves rafts.
    float edge=20.;
    if(u<4.) {
      float land=-.145*u+.20*sin(p.x*.89+p.y*.53)*smoothstep(1.,8.,-u);
      float c=beat(p.x), s=fract(c), m=floor(c), sheet=runup(p);
      float lobes=1.-.34*onSea(vec2(p.x,3.1*m),vec2(.063)).g-.18*onSea(vec2(p.x,5.7*m),vec2(.17)).b;
      vec2 carried=vec2(q.x,u+.8*sheet/.145)+vec2(4.1,2.3)*m;
      vec4 froth=onShore(carried,vec2(.140,.300));
      edge=(sheet*lobes+r.size*r.rise-land)/.145-.16*froth.a*smoothstep(.0,.05,sheet);
      float rising=1.-smoothstep(.15,.36,s), spent=1.-smoothstep(.34,.80,s);
      float near=(1.-smoothstep(.6,3.,u))*smoothstep(.0,.04,s)*spent*smoothstep(-.02,.05,edge);
      float raft=smoothstep(.40-.35*rising,.66-.30*rising,froth.g);
      float cover=near*raft*mix(.42,1.30,rising)*exp(-max(edge,0.)/mix(1.5,.75,rising));
      if(cover>.02) {
        vec2 torn=lace(carried,cover,blur);
        over(foam,vec2(torn.x,.5+.5*torn.y));
      }
      milk=max(milk,.8*cover);
      // The lip itself: full while it climbs, a broken thread once it turns.
      float lip=mix(.10*smoothstep(.45,.62,froth.b),.20+.16*froth.g,rising);
      over(foam,vec2(near*(1.-smoothstep(.5*lip,lip+.01,edge)),1.));
    }
    painted=mix(painted,vec3(.930,.860,.735),.55*(1.-smoothstep(.0,.9,edge)));
    painted=mix(painted,vec3(.800,.880,.835),.55*milk);
    float alpha=mix(film,1.,.40*milk)*smoothstep(-.02,.05,edge);

    painted=mix(painted,mix(vec3(.752,.800,.826),vec3(.992,.972,.912),foam.y),foam.x);
    alpha=max(alpha,foam.x*.96);

    // Beyond the modelled sand the water has to be opaque.
    alpha=max(alpha,max(smoothstep(8.,13.,u),smoothstep(56.,64.,abs(p.x))*smoothstep(.5,2.,u)));
    if(alpha<.004) discard;

    // Air thins the far sea. The mist in sky-paint.js takes over at the horizon.
    painted=mix(painted,${HORIZON},.62*(1.-exp(-pow(range*.0042,1.6))));
    gl_FragColor=vec4(sRGBTransferEOTF(vec4(clamp(painted,0.,1.),1.)).rgb,alpha);
    #include <colorspace_fragment>
  }
`;

function paintedSea(tile, uniforms) {
  const material = new T.ShaderMaterial({
    uniforms: { time: uniforms.time, windGust: uniforms.windGust, washes: { value: tile.texture }, sunSide: { value: new T.Vector2(SUN.x, SUN.z).normalize() } },
    vertexShader: seaVertex, fragmentShader: seaFragment,
    transparent: true, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -8,
  });
  material.addEventListener('dispose', () => tile.dispose());
  return material;
}
