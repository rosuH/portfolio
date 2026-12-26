import * as T from 'three';

// Work in pigment (display) colours. Only convert back to linear light when
// passing the painted result to Three's material output. Paints that never call
// washAt pass no pigment sheet.
export const washLibrary = `
  uniform sampler2D pigmentMap;
  vec3 washAt(vec2 p) { return texture2D(pigmentMap,p).rgb; }
  float deposit(float value,float level,float width) {
    float edge=(value-level)/width;
    return exp(-edge*edge);
  }
`;

export function washMaterial(fragment, pigment, coast = '', doubleSided = false) {
  const mat = new T.MeshLambertMaterial({vertexColors:true, side:doubleSided?T.DoubleSide:T.FrontSide});
  const varyings='varying vec3 paperPosition,brushLocal; varying vec2 brushUV;\n';
  mat.onBeforeCompile = shader => {
    if (pigment) shader.uniforms.pigmentMap = {value:pigment};
    shader.vertexShader = varyings+shader.vertexShader.replace(
      '#include <project_vertex>', `#include <project_vertex>
      vec4 placed=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        placed=instanceMatrix*placed;
      #endif
      paperPosition=(modelMatrix*placed).xyz;brushLocal=transformed;brushUV=uv;`);
    shader.fragmentShader = varyings+washLibrary+coast+shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
        float lightWash=reflectedLight.directDiffuse.g/max(.0001,diffuseColor.g);
        ${fragment}
        outgoingLight=sRGBTransferEOTF(vec4(clamp(painted,0.,1.),1.)).rgb;
        #include <opaque_fragment>
      `);
  };
  mat.customProgramCacheKey = () => fragment;
  return mat;
}

export async function loadPigment() {
  const pigment = await new T.TextureLoader().loadAsync('/coast/pigment.jpg');
  pigment.wrapS = pigment.wrapT = T.RepeatWrapping;
  return pigment;
}
