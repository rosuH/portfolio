// Shared facts about the place: the dune profile, the shoreline, the waves and
// the afternoon sun. Every builder reads these so the parts meet exactly.
import * as T from 'three';

export function randomSource(seed) {
  return () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
}

// Towards the sun. Light, shadows, painted sky and the sheen on the water all use this one.
export const SUN = new T.Vector3(21, 14, 2);
// Where a visit starts, in metres; `fov` is vertical, in degrees.
export const HOME = { position: [-5.98, 5.69, 17.0], target: [2.88, 2.62, 2.45], fov: 54 };
// The towel in jerry.js: centre, half-size and turn.
export const TOWEL = { x: 2.85, z: 5.75, halfX: 1.13, halfZ: 1.50, turn: -1.63 };
// GLSL. The far sea and the sky fade into the same colour, or a band shows.
export const HORIZON = 'vec3(.915,.886,.832)';

export const shift = x => -.20 * x + 1.65 * Math.sin(x * .096) + .60 * Math.sin(x * .251);
// Metres inland from the still waterline; negative out at sea.
export function coastDistance(x, z) {
  return 19 * (1 - Math.hypot(x / 55, (z - 20 - shift(x)) / 19));
}
export function shoreline(x) { return 20 + shift(x) - 19 * Math.sqrt(Math.max(0, 1 - (x / 55) ** 2)); }
// Feet of the two near palms, [x, z].
export const PALMS = [[4.5, shoreline(4.5) + 4.9], [10.2, shoreline(10.2) + 1.65]];
export function landY(x, z) {
  const d = coastDistance(x, z);
  return d * .145 + .20 * Math.sin(x * .89 + z * .53) * T.MathUtils.smoothstep(d, 1, 8)
    + .38 * Math.sin(x * .23 - z * .4) * T.MathUtils.smoothstep(d, 3, 12);
}
export const coastGLSL=`
  float distToBeach(vec2 p){
    float offset=-.20*p.x+1.65*sin(p.x*.096)+.60*sin(p.x*.251);
    return 19.*(1.-length(vec2(p.x/55.,(p.y-20.-offset)/19.)));
  }
`;
// Swells arrive in sets, gusts roughen the surface, and each set runs a thin
// sheet of water up the sand before draining back.
export const waveGLSL=`
  uniform float time, windGust;
  float swells(vec2 p) {
    float sets=1.+.35*sin(time*.21+p.x*.045+p.y*.06);
    float bend=.9*sin(p.x*.11+p.y*.05)+.5*sin(p.x*.23-p.y*.09);
    float chop=.4+1.9*windGust;
    return sets*(.045*sin(p.y*.62+p.x*.10-time*1.25+bend)
        +.024*sin(p.y*1.05-p.x*.34-time*1.65+1.3*bend))
      +chop*(.012*sin(p.x*1.1+p.y*2.1-time*2.6+bend)
        +.008*sin(p.x*2.2-p.y*2.4+time*3.1+1.7*bend));
  }
  // Every 8.7 s a thin sheet runs up the sand and drains. Phase drifts along
  // the beach and each sheet reaches its own height, in metres of rise.
  float swashReach(float n) { return .13+.12*fract(sin(n*12.9898)*4375.85); }
  float inlandFade(vec2 p) {
    float offset=-.20*p.x+1.65*sin(p.x*.096)+.60*sin(p.x*.251);
    return smoothstep(-9.,-1.,19.*(1.-length(vec2(p.x/55.,(p.y-20.-offset)/19.))));
  }
  float runup(vec2 p) {
    float c=time/8.7+p.x*.012+.05*sin(p.x*.7), s=fract(c);
    return inlandFade(p)*swashReach(floor(c))*smoothstep(0.,.22,s)*(1.-smoothstep(.22,1.,s));
  }
  // Highest recent water level: sand below this height is still dark and wet.
  float wetMark(vec2 p) {
    float c=time/8.7+p.x*.012+.05*sin(p.x*.7), s=fract(c), n=floor(c);
    float before=swashReach(n-1.)*(1.-.45*(s+.78));
    float now=s<.22 ? 0. : swashReach(n)*(1.-.45*(s-.22));
    return max(runup(p),max(before,now));
  }
`;
