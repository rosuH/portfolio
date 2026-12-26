// Shaders for the dune plants: where they stand, how they bend and how they
// are painted. Everything is placed on the GPU from `landY`, so a plant needs
// only a seat (x, z, scale, turn) and the turf can reuse one small patch.
import * as T from 'three';
import { washMaterial } from './pigment.js';
import { lens } from './wind.js';
import { SUN, TOWEL, coastDistance, coastGLSL } from './world.js';

// Ground covered by the thicket map that meadow.js paints: left, near, width, depth.
export const FIELD = [-52, -2, 104, 48];
// Metres inland of the grass line, before it is loosened. Same as `line` in sward below.
export const inland = (x, z) => coastDistance(x, z) - 6 - 1.1 * Math.sin(.59 * x) - 1.1 * Math.sin(.83 * z + .4 * x);

const vec = (list, type = 'vec') => `${type + (type === 'mat' ? 2 : list.length)}(${list.map(n => n.toFixed(5)).join()})`;
const turned = [Math.cos(TOWEL.turn), Math.sin(TOWEL.turn)];
const sunGLSL = `const vec3 SUNWARD=${vec(SUN.clone().normalize().toArray())};\n`;

// Where grass grows and which washes it is painted with. The ground and every
// blade read the same functions, so a blade always stands on its own colour.
const noiseGLSL = `
  float hash(vec2 p) {
    vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float bloom(vec2 p) {
    vec2 c=floor(p), f=p-c; f*=f*f*(f*(f*6.-15.)+10.);
    return mix(mix(hash(c),hash(c+vec2(1,0)),f.x),mix(hash(c+vec2(0,1)),hash(c+1.),f.x),f.y);
  }
`;
export const meadowGLSL = sunGLSL + noiseGLSL + `
  uniform sampler2D thicket; // r: shade under tall grass, g: how rank it grows
  vec2 thicketAt(vec2 p) { return texture2D(thicket,(p-${vec(FIELD.slice(0, 2))})/${vec(FIELD.slice(2))}).rg; }
  // Metres to the edge of the towel, negative on it.
  float cloth(vec2 p) {
    vec2 q=abs(${vec([turned[0], turned[1], -turned[1], turned[0]], 'mat')}*(p-${vec([TOWEL.x, TOWEL.z])}))-${vec([TOWEL.halfX, TOWEL.halfZ])};
    return max(q.x,q.y);
  }
  // How closely grass covers the sand: bare below 0, closed turf above 1.
  float sward(vec2 p,float rank) {
    float dune=distToBeach(p), line=dune-6.-1.1*sin(.59*p.x)-1.1*sin(.83*p.y+.4*p.x);
    vec2 q=vec2(p.x+.25*p.y,dune); // along the beach, up the dune
    // Some stretches end within a step, others peter out over several metres.
    float reach=mix(.8,4.2,smoothstep(.30,.68,bloom(vec2(q.x*.23+9.,dune*.07))));
    float cover=.50+(line+1.9*(bloom(q*vec2(.83,.31)+5.)-.5))/reach;
    // None on the towel and none where the waves run.
    cover=min(cover,1.35)-1.5*(1.-smoothstep(.2,1.3,cloth(p)))-1.5*(1.-smoothstep(1.2,2.8,dune));
    // Behind the lip the wind has worn a few thin places through the turf.
    const mat2 turn=mat2(.80,.60,-.60,.80);
    vec2 raked=mat2(.66,-.75,.75,.66)*p;
    cover-=smoothstep(.60,.82,.8*bloom(raked*vec2(.42,1.05)-23.)+.2*bloom(p*2.9))*(1.-smoothstep(2.5,8.,line));
    cover+=mix(1.05,.60,smoothstep(1.,1.35,cover))*(.62*bloom(q*vec2(2.3,1.25)+4.)+.38*bloom(turn*p*5.3)-.5);
    return cover+1.3*rank;
  }
  // Broad, middle and small blooms in the paper, shared by grass and sand.
  vec3 blooms(vec2 p) { float broad=bloom(p*.21+3.7); return vec3(broad,bloom(p*.47+broad*1.3),bloom(p*1.8-11.)); }
  // A wash starts at a wandering edge, crisp or bled, and thins out beyond it.
  float wash(float v,float bled) { return smoothstep(0.,mix(.10,.55,bled),v)*(1.-.28*smoothstep(.10,.90,v)); }
  // Three washes laid over a warm ground, the cool ones where the dune turns
  // away from the sun. Tall grass keeps its own shade beneath it.
  void meadowWash(vec2 p,vec3 up,vec2 grove,vec3 tone,out vec3 lit,out vec3 shade) {
    float broad=tone.x, pool=tone.y, fine=tone.z;
    vec2 combed=mat2(.87,-.50,.50,.87)*p*vec2(1.9,5.3); // edges break up along the brush
    float brush=.5*bloom(combed)+.5*bloom(combed*vec2(2.3,3.7)+3.);
    float bled=smoothstep(.34,.62,bloom(p*.31+41.)), form=dot(up,SUNWARD)/SUNWARD.y;
    float turned=.95*(1.04-form)+.95*(broad-.5)+.65*(pool-.5)+.22*(fine-.5)+.66*(brush-.5)+.40*grove.g;
    float second=wash(turned+.16,bled), third=wash(turned-.24,1.-.6*bled);
    lit=mix(vec3(.742,.745,.512),vec3(.812,.774,.552),smoothstep(.50,.78,bloom(p*.37+70.)+.16*(fine-.5)+.25*(form-1.)));
    lit=mix(lit,vec3(.626,.700,.443),second);
    lit=mix(lit,vec3(.490,.638,.445),third);
    shade=mix(vec3(.420,.535,.490),vec3(.360,.490,.462),second);
    lit=mix(lit,vec3(.375,.505,.430),.80*grove.r);
    shade=mix(shade,vec3(.275,.405,.410),.65*grove.r);
  }
`;

const placeGLSL = coastGLSL + `
  uniform float windTime, windGust, pixel;
  uniform vec3 windDir, eye;
  attribute vec4 seat;
  // Must stay equal to landY in world.js. Also gives the slope of the dune, so
  // plants are lit by the same light as the ground they stand on.
  float duneY(vec2 p,out vec2 slope) {
    float bow=1.65*sin(p.x*.096)+.60*sin(p.x*.251)-.20*p.x;
    vec2 q=vec2(p.x/55.,(p.y-20.-bow)/19.);
    float len=max(length(q),1e-3), d=19.*(1.-len);
    float a=p.x*.89+p.y*.53, b=p.x*.23-p.y*.4;
    float near=.20*smoothstep(1.,8.,d), high=.38*smoothstep(3.,12.,d);
    float lean=.1584*cos(p.x*.096)+.1506*cos(p.x*.251)-.20;
    slope=.145*vec2(q.y*lean-q.x*.3455,-q.y)/len
      +near*cos(a)*vec2(.89,.53)+high*cos(b)*vec2(.23,-.4);
    return d*.145+near*sin(a)+high*sin(b);
  }
  // A gust crosses the dune as a rolling band with a slightly bowed front.
  float gustBand(vec2 p) {
    float down=dot(p,windDir.xz), across=dot(p,vec2(-windDir.z,windDir.x));
    float s=.5+.5*sin(down*.52-windTime*2.3+.9*sin(across*.27+.4));
    return s*s;
  }
  // Bend an arm about its root. The angle grows along the blade, so roots stay
  // planted, the length is kept and tips stream downwind.
  vec3 sway(vec2 foot,vec3 arm,float u,float flex) {
    float idle=.5+.5*sin(windTime*1.25-foot.x*.9-foot.y*.6);
    #ifdef TURF
      float push=.07+.07*idle+windGust*(.16+.74*gustBand(foot));
    #else
      // Long blades swing far, so a gust may not throw them as hard as turf.
      float push=.07+.07*idle+windGust*(.20+.32*gustBand(foot));
    #endif
    float a=flex*u*push;
    vec2 side=vec2(-windDir.z,windDir.x);
    float shiver=windGust*.035*u*sin(windTime*5.3+foot.x*23.+foot.y*31.);
    arm.xz+=arm.y*(windDir.xz*sin(a)+side*shiver);
    arm.y*=cos(a);
    return arm;
  }
`;

// Each blade is a brush stroke: a tapering ribbon turned towards the viewer.
// It can never vanish edge-on and never gets thinner than about a pixel.
const strokeGLSL = placeGLSL + meadowGLSL + `
  attribute vec2 root;
  attribute vec3 flow;
  attribute vec4 trait; // u, signed half-width, rank, tint
  attribute float sprig; // one number for all blades of a sprig of turf
  varying vec3 washLit, washShade;
  varying vec4 stroke;  // u, across, tint, brightness from wind and patch
  varying vec3 bearing; // light through the blade, distance taking its contrast, crowding
  // How much of the turf stands at this range. Meadow picks patches to match.
  #ifdef TURF
  float turfKeep(float range) {
    return min(1.,pow(TURF_FULL/max(range,.1),TURF_FALL))*(1.-smoothstep(33.,42.,range));
  }
  #endif
  void place(out vec3 spot,out vec3 soft) {
    float c=cos(seat.w), s=sin(seat.w);
    mat2 turn=mat2(c,s,-s,c);
    vec2 foot=seat.xy+turn*root*seat.z;
    vec2 slope; vec3 base=vec3(foot.x,duneY(foot,slope)-.003,foot.y);
    float range=distance(eye,base), size=seat.z, wide=1., visible=1.;
    vec2 grove=thicketAt(foot);
    meadowWash(foot,normalize(vec3(-slope.x,1.,-slope.y)),grove,blooms(foot),washLit,washShade);
    // Grass grows in patches a stride or two across: some long, some grazed.
    float lush=smoothstep(.22,.74,bloom(foot*.55+17.)*.65+bloom(foot*1.6)*.35);
    #ifdef TURF
      // Ranked thinning: fewer, broader strokes with distance, never a pop. What
      // is left draws together into clusters with quiet ground between them.
      float keep=turfKeep(range), under=UNDER*(1.-smoothstep(1.2,2.1,range)), crowd=smoothstep(.34,.66,bloom(foot*.95+23.)*.7+bloom(foot*2.7)*.3);
      wide=min(3.2,pow(keep,-.50));
      keep*=mix(1.,mix(.20,CROWD,crowd),smoothstep(0.,.55,1.-keep));
      float grown=clamp((keep+under-trait.z)/.07,0.,1.);
      // Whole sprigs give out where the sand begins, a few straggle beyond.
      float cover=sward(foot,grove.g);
      grown*=smoothstep(0.,.16,cover+.09-1.02*sprig)*mix(.66,1.,smoothstep(.2,.9,cover));
      vec3 bare=vec3(.840,.800,.620);
      washLit=mix(bare,washLit,smoothstep(.10,.70,cover)); washShade=mix(vec3(.560,.585,.590),washShade,smoothstep(.10,.70,cover));
      size*=mix(.80,1.45,lush)*(1.+1.5*grove.g)*mix(1.,1.25,smoothstep(6.,16.,range));
      float hem=cloth(foot);
      size*=grown*mix(.6,1.,smoothstep(.4,2.,hem))*smoothstep(.10,.42,hem);
      // A half-grown sprig must not linger as a one-pixel speck.
      visible=smoothstep(.25,.75,grown);
    #elif !defined(CASTS)
      // The same for tussocks: a leading share of the blades, drawn broader.
      float keep=mix(mix(1.,MID_KEEP,smoothstep(.55*NEAR,NEAR,range)),FAR_KEEP,smoothstep(.65*FAR,FAR,range));
      float grown=clamp((keep-trait.z)/.08+.02,0.,1.);
      wide=trait.w>1.5 ? 1. : min(3.,pow(keep,-.62));
      size*=mix(.55,1.,grown); wide*=grown;
      visible=smoothstep(.0,.6,grown);
    #endif
    vec3 arm=position*size, along=flow;
    arm.xz=turn*arm.xz; along.xz=turn*along.xz;
    arm=sway(foot,arm,trait.x,STIFF);
    along=normalize(along+windDir*along.y*trait.x*.35*windGust);
    spot=base+arm;
    #ifdef CASTS
      vec3 toEye=SUNWARD; float least=.011;
    #else
      vec3 toEye=eye-spot; float least=LEAST*pixel*length(toEye);
    #endif
    vec3 edge=cross(along,toEye);
    edge/=max(length(edge),1e-4);
    float half_=abs(trait.y)*size*wide;
    if(half_>0.) spot+=edge*sign(trait.y)*max(half_,least*visible*min(1.,wide));
    soft=normal; soft.xz=turn*soft.xz-slope;
    stroke=vec4(trait.x,sign(trait.y),trait.w,windGust*gustBand(foot)*trait.x+.30*(lush-.5)+.36*(sprig-.5));
    vec3 ray=normalize(spot-eye);
    bearing=vec3(pow(max(0.,dot(ray,SUNWARD)),2.)*trait.x,smoothstep(3.,13.,range),smoothstep(.15,.60,grove.r));
  }
`;

// Split the sun into what the shadow map says and what the shape says, as the
// ground does, then let one soft step decide between light and shade.
const sunlight = `
  float towards=dot(normal,directionalLights[0].direction);
  float open=smoothstep(.22,.78,lightWash*PI/(directionalLights[0].color.g*max(.05,towards)));
`;

const strokePaint = sunlight + `
  float u=stroke.x, deep=mix(.91,1.,bearing.y), straw=clamp(stroke.z,0.,1.), seed=clamp(stroke.z-1.,0.,1.), vine=clamp(stroke.z-2.,0.,1.);
  #ifdef TURF
    // Turf only varies the wash it grows from. Its tips catch a little light.
    float light=open;
    vec3 wash=mix(washShade,washLit,light);
    vec3 body=wash*mix(vec3(.93,.95,.97),vec3(.955,.965,.92),light);
    vec3 tipped=wash+mix(vec3(.045,.050,.030),vec3(.085,.075,.030),light);
    body=mix(body,mix(vec3(.560,.545,.470),vec3(.820,.750,.520),light),straw*.8);
    tipped=mix(tipped,mix(vec3(.660,.620,.530),vec3(.900,.825,.600),light),straw*.8);
    vec3 painted=mix(wash*deep,body,smoothstep(.0,.45,u));
    painted=mix(painted,tipped,smoothstep(.40,1.,u)*(1.-.45*bearing.y));
  #else
    // Thin tips let some sun through even inside another tussock's shadow.
    float light=max(open,.40*u)*smoothstep(.04,.86,towards), merge=bearing.y;
    vec3 wash=mix(washShade,washLit,light);
    // Light does not reach the heart of a clump. With distance the blades run
    // together into one wash, so heart and tips draw closer.
    vec3 root=mix(wash*deep,vec3(.325,.455,.405),(.60-.26*merge)*mix(.45,1.,bearing.z)*(1.-straw));
    vec3 body=mix(mix(vec3(.430,.565,.470),vec3(.375,.522,.455),bearing.z),mix(vec3(.620,.690,.450),vec3(.560,.645,.425),bearing.z),light);
    vec3 tipped=mix(vec3(.500,.610,.505),vec3(.775,.775,.530),light);
    body=mix(body,mix(vec3(.560,.545,.470),vec3(.815,.745,.510),light),straw);
    tipped=mix(tipped,mix(vec3(.670,.630,.545),vec3(.915,.840,.620),light),straw);
    vec3 painted=mix(root,body,smoothstep(.0,.42,u));
    painted=mix(painted,tipped,smoothstep(.38,1.,u)*(1.-.55*merge));
    painted=mix(painted,mix(vec3(.665,.610,.545),vec3(.865,.795,.600),light)+vec3(.04,.03,.02)*stroke.y,seed);
    painted=mix(painted,mix(vec3(.470,.400,.400),vec3(.620,.480,.370),light),vine);
  #endif
  // The fold: one face of the blade turns a little away from the light.
  painted+=vec3(.026,.026,.019)*stroke.y*(1.-.7*seed)*(1.-.8*bearing.y);
  painted+=vec3(.080,.075,.050)*stroke.w*(1.-.6*seed);
  painted+=vec3(.130,.115,.025)*bearing.x*(.25+.75*light);
`;

// Broad leaves and flowers: real little surfaces, coloured per vertex.
// `poise` holds lift above the sand, the tilt of the leaf and its own tone.
const leafGLSL = sunGLSL + placeGLSL + `
  attribute vec4 poise;
  attribute vec3 tone;
  attribute vec4 trait; // along, across, openness to the sky, petal
  varying vec3 leafTone;
  varying vec4 leaf;
  varying float transmit;
  void place(out vec3 spot,out vec3 soft) {
    vec3 up=normalize(vec3(poise.y,1.,poise.z));
    vec3 ahead=vec3(sin(seat.w),0.,cos(seat.w));
    ahead=normalize(ahead-up*dot(ahead,up));
    mat3 frame=mat3(cross(up,ahead),up,ahead);
    vec2 slope; float ground=duneY(seat.xy,slope);
    vec3 arm=frame*position*seat.z;
    arm.y+=poise.x;
    // Woody shrubs only nod; leaves and flowers on thin stalks go with the wind.
    float u=min(1.,arm.y*(seat.z>.5 ? .3 : 1.6));
    arm=sway(seat.xy,arm,u,1.);
    arm.y+=.05*windGust*seat.z*sin(windTime*6.1+seat.x*11.+position.x*4.)*u;
    spot=vec3(seat.x,ground,seat.y)+arm;
    soft=normalize(frame*normal);
    #ifdef LAID
      // Slide the leaf down the sun ray until it lies on the dune.
      float drop=(spot.y-duneY(spot.xz,slope))/(SUNWARD.y-dot(slope,SUNWARD.xz));
      spot.xz-=SUNWARD.xz*drop;
      spot.y=duneY(spot.xz,slope)+.008;
      soft=normalize(vec3(-slope.x,1.,-slope.y));
    #endif
    leafTone=tone*(1.+poise.w);
    #ifdef LAID
      // Lavender on sand, green once the runner is among the grass.
      leafTone=mix(vec3(.530,.490,.680),vec3(.390,.520,.420),smoothstep(5.4,6.6,distToBeach(seat.xy)-1.1*sin(.59*seat.x)-1.1*sin(.83*seat.y+.4*seat.x)));
    #endif
    leaf=trait;
    transmit=pow(max(0.,dot(normalize(spot-eye),SUNWARD)),2.);
  }
`;

const leafPaint = sunlight + `
  float light=open*smoothstep(.0,.72,towards);
  float sky=leaf.z, petal=max(0.,leaf.w), body=step(leaf.w,-.5);
  vec3 cool=mix(leafTone*vec3(.60,.72,.80),leafTone*vec3(.88,.85,.98),petal);
  vec3 warm=leafTone*1.04+vec3(.090,.070,.015)*(1.-petal);
  vec3 painted=mix(cool,warm,light);
  painted=mix(painted,vec3(.270,.400,.395),(1.-sky)*.70*(1.-petal));
  // Inside a shrub: one dark wash with leaves dabbed on it, more on the sunny side.
  if(body>.5) {
    vec2 q=leaf.xy*1.7, cell=floor(q); float a=6.28*hash(cell+3.);
    q=mat2(cos(a),sin(a),-sin(a),cos(a))*(q-cell-.5-.2*(vec2(hash(cell),hash(cell+9.))-.5));
    float dab=1.-smoothstep(.0,.5*fwidth(leaf.x)+.05,abs(q.x)-.24*(1.-4.6*q.y*q.y));
    painted=mix(mix(vec3(.310,.440,.420),vec3(.400,.510,.410),light),painted,dab*(.45+.4*light)*step(.25,hash(cell+5.)));
  }
  // One pale midrib and a thin light rim, drawn once and drawn cleanly.
  float line=max(fwidth(leaf.y),.012);
  float rib=1.-smoothstep(.035,.035+line,abs(leaf.y));
  painted+=vec3(.085,.080,.045)*rib*(1.-smoothstep(.05,.22,line))*(1.-petal)*(1.-body)*sky;
  painted+=vec3(.032,.032,.016)*sign(leaf.y)*(1.-petal)*(1.-body);
  painted+=vec3(.115,.105,.015)*transmit*sky*(1.-petal)*(1.-body);
`;

function plantMaterial(fragment, place, uniforms, defines) {
  const material = washMaterial(fragment, null, sunGLSL + noiseGLSL, true);
  material.vertexColors = false;
  material.defines = { ...material.defines, ...defines };
  stand(material, place, uniforms);
  // Clumps are lit as one soft mass, so neither face of a blade flips its normal.
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    previous(shader);
    const varyings = place.match(/^\s*varying .*$/gm).join('\n');
    shader.fragmentShader = varyings + '\n' + shader.fragmentShader.replace('#include <normal_fragment_begin>',
      'vec3 normal=normalize(vNormal), nonPerturbedNormal=normal; float faceDirection=1.;');
  };
  material.customProgramCacheKey = () => fragment + place + JSON.stringify(defines);
  return material;
}

function stand(material, place, uniforms) {
  const { windTime, windGust, windDir, thicket } = uniforms, previous = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    previous?.call(material, shader);
    Object.assign(shader.uniforms, { windTime, windGust, windDir, thicket, ...lens });
    const lit = shader.vertexShader.includes('#include <normal_vertex>');
    const call = 'vec3 spot, soft; place(spot,soft);\n';
    shader.vertexShader = place + shader.vertexShader
      .replace('#include <beginnormal_vertex>', lit ? call + 'vec3 objectNormal=soft;' : '#include <beginnormal_vertex>')
      .replace('#include <begin_vertex>', (lit ? '' : call) + 'vec3 transformed=spot;');
  };
}

export const strokes = (uniforms, defines) =>
  plantMaterial(strokePaint, strokeGLSL, uniforms, { STIFF: '1.', LEAST: '.80', ...defines });

export const leaves = uniforms => plantMaterial(leafPaint, leafGLSL, uniforms, {});

// Creepers lie too close to the sand for the shadow map. Paint their shadow as
// a lavender glaze that disappears where the sand is already in shade.
export function glaze(uniforms) {
  const material = plantMaterial(sunlight + `
    vec3 painted=leafTone;
    diffuseColor.a=.40*open;
  `, leafGLSL, uniforms, { LAID: '' });
  Object.assign(material, { transparent: true, depthWrite: false, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return material;
}

// Shadows use the same placement and wind as the plants that cast them.
export function castBy(kind, uniforms) {
  const material = new T.MeshDepthMaterial();
  material.defines = { CASTS: '', STIFF: '1.' };
  stand(material, kind === 'leaves' ? leafGLSL : strokeGLSL, uniforms);
  material.customProgramCacheKey = () => 'meadow-cast-' + kind;
  return material;
}
