import * as T from 'three';
import { meadowGLSL } from './meadow-paint.js';
import { lens } from './wind.js';
import { planting } from './meadow.js';
import { washMaterial } from './pigment.js';
import { buildStrand } from './strand.js';
import { coastDistance, coastGLSL, landY, waveGLSL } from './world.js';

// Short arcs where the last two sheets of water turned back, with long gaps in
// between. They widen to at least a pixel and dissolve before the next arrive.
const residue = `
  float residue(vec2 p,float height,float pixel) {
    float c=time/8.7+p.x*.012+.05*sin(p.x*.7), s=fract(c), n=floor(c), sum=0.;
    for(int k=0;k<2;k++) {
      float age=s-.22+float(k), width=max(.0036,pixel);
      if(age<0.) continue;
      // Each sheet ends in its own scallops, so no two lines run side by side.
      float scallop=.050*(bloom(vec2(p.x*.85+31.*float(k)+n-float(k),.5))-.5);
      float off=(height-swashReach(n-float(k))-.006-scallop)/width;
      sum+=exp(-off*off)*(1.-smoothstep(.35,1.55,age))*.0036/width*smoothstep(.52,.70,bloom(p*vec2(1.1,1.7)+7.*float(k)));
    }
    return sum;
  }
`;

// Short brush marks combed along the crests, in loose clusters. The result is
// negative for a dark mark and positive for a light one. `size` is the length
// of a mark in metres; two sizes blend, so marks keep their size on the page.
const brushwork = `
  float marks(vec2 p,float size,float metre) {
    vec2 q=mat2(.87,-.50,.50,.87)*p/size;
    q.y+=1.1*bloom(q*vec2(.45,.6)); q.y*=7.;
    float row=floor(q.y); q.x+=17.*hash(vec2(row,3.7));
    vec2 cell=vec2(floor(q.x),row); vec3 odds=vec3(hash(cell),hash(cell+41.),hash(cell+83.));
    float u=(q.x-cell.x-.2*odds.y)/(.45+.35*odds.z), v=fract(q.y)-.5-.24*(odds.y-.5)-.35*(odds.x-.3)*(u-.5);
    if(u<=0.||u>=1.) return 0.;
    // Loaded at one end, dragged thin at the other.
    float body=.42*pow(u,.4)*pow(1.-u,.8)*1.7, soft=max(.10,7.*metre/size);
    float crowd=smoothstep(.44,.70,bloom(p/size*vec2(.17,.23)+size*13.));
    return smoothstep(soft,-soft,abs(v)-body)*step(odds.x,.62*crowd)*(odds.z<.6 ? -1. : 1.);
  }
  float brushed(vec2 p,float metre) {
    float octave=log2(max(metre*46.,.06)/.06), k=floor(octave), blend=octave-k, size=.06*exp2(k);
    float large=smoothstep(.2,.8,blend);
    return (large<1. ? (1.-large)*marks(p,size,metre) : 0.)+(large>0. ? large*marks(p+9.,size*2.,metre) : 0.);
  }
`;

const sandPaint = `
  vec2 p=paperPosition.xz;
  float height=paperPosition.y, inland=distToBeach(p);
  vec3 up=normalize((vec4(normal,0.)*viewMatrix).xyz);
  vec3 toSun=normalize((vec4(directionalLights[0].direction,0.)*viewMatrix).xyz);
  vec3 toEye=normalize(cameraPosition-paperPosition);
  // Recover the cast shadow on its own; the paint does its own form shading.
  float open=lightWash*PI/(directionalLights[0].color.g*max(.05,dot(up,toSun)));
  vec3 tone=blooms(p); float broad=tone.x, pool=tone.y, fine=tone.z;

  // The meadow frays into the sand: a thin sage stain first, then broken patches
  // dragged on with a dry brush, then closed turf.
  vec2 grove=thicketAt(p);
  float cover=inland>1.2 ? sward(p,grove.g) : -1., grass=0., stain=0., pooled=0.;
  float metre=metrePixel*distance(cameraPosition,paperPosition), blur=length(fwidth(p));
  if(cover>-.3) {
    vec2 drag=mat2(.66,-.75,.75,.66)*p*vec2(3.1,11.);
    float near=1.-smoothstep(.0025,.008,metre), skip=.56*bloom(drag)+.44*bloom(drag*vec2(2.9,2.1)+5.);
    // Seen from close by, the bristles themselves leave their marks.
    if(near>0.) skip+=near*(.34*bloom(drag*vec2(4.7,6.3))+.16*bloom(p*61.)-.25);
    float brushy=cover+.85*(1.-smoothstep(.35,1.3,11.*blur))*(skip-.5);
    grass=smoothstep(.42,mix(.60,.52,near),brushy);
    pooled=grass*(1.-smoothstep(.56,.90,brushy));
    stain=.75*smoothstep(-.16,.40,mix(cover,brushy,.5));
  }

  // Highest tide of the day, the last few waves, and the sheet of water itself.
  float level=height+.022*(fine-.5)+.030*(pool-.5);
  float pixel=fwidth(height), wet=0., bubbles=0.;
  if(height<.6) {
    float mark=wetMark(p), froth=bloom(p*31.);
    wet=1.-smoothstep(mark-.030,mark+.014,level);
    // Each sheet leaves its last bubbles along the line it reached.
    bubbles=residue(p,level+.014*(bloom(p*4.3)-.5)+.007*(froth-.5),.8*pixel)*smoothstep(.25,.60,froth);
  }
  float damp=1.-smoothstep(.245,.40,level+.05*(broad-.5));
  float drowned=1.-smoothstep(-.30,.0,height);

  // Small relief lives in the shading normal: wind ripples across the dry sand
  // and a few shallow hollows. Both fade before they get finer than a pixel.
  // Closed turf covers all of it.
  vec2 relief=vec2(0.);
  float dry=smoothstep(.28,.40,level)*(1.-stain)*(1.-grass);
  const vec2 along=vec2(.66,.75);
  vec2 lie=vec2(dot(p,along),dot(p,vec2(-.75,.66)));
  float crest=lie.x*62., legible=1.-smoothstep(.5,1.7,fwidth(crest));
  if(legible*dry>.01) {
    crest+=9.*bloom(lie*vec2(.7,.8))+2.6*bloom(lie*vec2(2.,2.4)+9.);
    float rippled=smoothstep(.42,.72,bloom(p*.43+21.))*(.12+.88*smoothstep(.30,.66,bloom(lie*vec2(2.6,1.2)-5.)));
    relief+=along*.078*rippled*dry*legible*cos(crest+.8*sin(crest));
  }
  if(dry>.01) {
    vec2 cell=floor(p/2.9), seat=(cell+.5+.30*(vec2(hash(cell),hash(cell+7.))-.5))*2.9;
    vec2 from=(p-seat)*vec2(1.,1.35)+.34*(vec2(fine,pool)-.5);
    float bowl=max(0.,1.-dot(from,from)/(.55+.55*hash(cell+3.)));
    relief-=from*.46*bowl*step(.38,hash(cell+5.))*dry;
  }
  vec3 facing=normalize(up-vec3(relief.x,0.,relief.y));
  float form=dot(facing,toSun)/toSun.y;

  // Cream paper with a peach wash let into it while wet: it spreads in soft
  // lobes and leaves a faint tide line where it stopped.
  float seep=pool+.30*(fine-.5)+.12*(broad-.5), peach=smoothstep(.42,.78,seep);
  float tide=smoothstep(.0,.030,seep-.50)*(1.-smoothstep(.03,.17,seep-.50));
  vec3 sunlit=mix(vec3(.984,.928,.812),vec3(.970,.864,.738),peach)-vec3(.012,.026,.034)*tide;
  sunlit=mix(sunlit,vec3(.868,.752,.700),.85*smoothstep(.98,.42,form));
  sunlit=mix(sunlit,vec3(1.,.962,.855),.75*smoothstep(1.02,1.42,form));
  vec3 shade=mix(vec3(.645,.628,.722),vec3(.748,.694,.712),smoothstep(.28,.72,broad+.3*(pool-.5)));
  shade+=.10*dot(facing-vec3(0.,1.,0.),vec3(.62,.0,-.55));

  sunlit=mix(sunlit,vec3(.898,.782,.655),damp);
  shade=mix(shade,vec3(.590,.560,.690),damp*.8);
  sunlit=mix(sunlit,vec3(.705,.590,.515),wet);
  shade=mix(shade,vec3(.452,.462,.590),wet);
  sunlit=mix(sunlit,vec3(.850,.800,.680),drowned);
  shade=mix(shade,vec3(.560,.620,.690),drowned);

  // A pinch of shell grit, only where it is large enough to see.
  vec2 grit=p*13., speck=floor(grit); float odds=hash(speck+31.);
  vec2 off=grit-speck-.3-.4*vec2(hash(speck+3.),hash(speck+17.));
  float fleck=step(.90,odds)*(1.-smoothstep(.05,.11,length(off)))*(1.-smoothstep(.03,.12,blur*13.))*(1.-drowned);
  sunlit+=fleck*mix(vec3(-.13,-.13,-.09),vec3(.02,.06,.13),step(.96,odds));
  shade+=fleck*mix(vec3(-.09,-.09,-.08),vec3(.09,.09,.08),step(.96,odds));

  if(cover>-.3) {
    vec3 greenLit,greenShade; meadowWash(p,up,grove,tone,greenLit,greenShade);
    // Close by, the soil shows darker between the blades. Blades start as dark.
    float range=metre/metrePixel, deep=mix(.91,1.,smoothstep(3.,13.,range));
    greenLit*=deep; greenShade*=deep;
    // Brush marks stand in for the blades: a few between them close by, more
    // where the turf has thinned out.
    float stroke=grass>0. ? brushed(p,metre)*mix(.40,1.,smoothstep(6.,17.,range))*grass : 0.;
    greenLit+=stroke*(stroke<0. ? vec3(.070,.052,.030) : vec3(.060,.045,.025));
    greenShade+=stroke*vec3(.045,.045,.035);
    // Thin where the brush ran dry, darker where the wash pooled at its edge.
    greenLit=mix(greenLit,mix(vec3(.800,.775,.545),greenLit,.45),pooled)-vec3(.035,.022,.018)*pooled;
    sunlit=mix(mix(sunlit,vec3(.868,.832,.655),stain),greenLit,grass);
    shade=mix(mix(shade,vec3(.590,.605,.625),stain),greenShade,grass);
  }

  // Tighten the shadow edge, then let warm sand glow through it like a wash
  // that dried from the outside in.
  float light=smoothstep(.22,.78,open);
  vec3 painted=mix(shade,sunlit,light);
  painted+=vec3(.085,.022,-.030)*4.*light*(1.-light)*(1.-.7*grass);
  // Bubbles catch the light last, over sand and shadow alike.
  painted=mix(painted,mix(vec3(.790,.780,.860),vec3(1.,.985,.930),light),mix(.22,.38,light)*bubbles*(1.-drowned));

  // Wet sand mirrors the low sky, most of all towards the horizon.
  float glance=pow(1.-clamp(dot(toEye,up),0.,1.),3.);
  vec3 bounce=reflect(-toEye,up);
  vec3 sky=mix(vec3(.840,.850,.845),vec3(.610,.755,.835),smoothstep(.05,.62,bounce.y));
  float film=wet*(1.-drowned);
  painted=mix(painted,sky,film*(.08+.86*glance));
  painted+=vec3(.30,.23,.13)*film*light*pow(max(0.,dot(bounce,toSun)),18.);
`;

// Rows and columns crowd around the towel and the near shore, then open out.
function beachGeometry(columns, rows) {
  const bend = (n, near, far) => near * n + (far - near) * n * n * n;
  const place = [], up = [], index = [], e = .02;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
    const u = 2 * i / columns - 1, v = 2 * j / rows - 1;
    const x = 1.5 + bend(u, 15, u < 0 ? 68.5 : 65.5), z = 4 + bend(v, 13, v < 0 ? 23.5 : 51.5);
    place.push(x, landY(x, z), z);
    // Take normals from the dune itself, so coarse cells still shade smoothly.
    const nx = landY(x - e, z) - landY(x + e, z), nz = landY(x, z - e) - landY(x, z + e);
    const l = Math.hypot(nx, 2 * e, nz);
    up.push(nx / l, 2 * e / l, nz / l);
  }
  const w = columns + 1, sunk = k => coastDistance(place[3 * k], place[3 * k + 2]) < -21;
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
    if (sunk(a) && sunk(b) && sunk(c) && sunk(d)) continue;
    index.push(a, c, b, b, c, d);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(place, 3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute(up, 3));
  geometry.setIndex(index);
  return geometry;
}

function sandMaterial(uniforms, thicket) {
  const material = washMaterial(sandPaint, null, 'uniform float metrePixel;' + coastGLSL + waveGLSL + meadowGLSL + brushwork + residue);
  material.vertexColors = false;
  const paint = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    paint.call(material, shader, renderer);
    const { time, windGust } = uniforms;
    Object.assign(shader.uniforms, { time, windGust, thicket, metrePixel: lens.pixel });
  };
  return material;
}

export function buildGround(context) {
  const { pigment, quality, uniforms } = context;
  const low = quality.tier === 'low';
  const beach = new T.Mesh(beachGeometry(low ? 144 : 216, low ? 108 : 168), sandMaterial(uniforms, planting(context).thicket));
  beach.name = 'ground'; beach.receiveShadow = true;
  beach.add(buildStrand({ pigment, quality }));
  return { object: beach };
}
