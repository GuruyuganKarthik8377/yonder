// The galaxy seen from inside its disc: spiral arms, dust lanes and a warm core far behind the stars you can visit.
// A painted backdrop: the only stars here that exist on the chain are the ones Stage.showGalaxy adds in front of it.
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { NOISE } from "./planets.ts";

export const CORE = new THREE.Vector3(0, 900, -14); // the middle of the disc, as seen from the target star at the origin
const R = 1500, TWIST = 5.2;

const uvVert = /* glsl */ `varying vec2 vUv; varying vec3 vWorld; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`;
const paintFrag = /* glsl */ `
  varying vec2 vUv;
  ${NOISE}
  float fbm5(vec3 p){ return fbm(p, 5); }
  float crest(float a, float k){ return pow(max(0.5 + 0.5*cos(a), 0.0), k); } // max: pow of even a hair below zero is not a number
  void main(){
    vec2 p = vUv*2.0 - 1.0; p += 0.05*vec2(fbm5(vec3(p*3.0, 1.0)), fbm5(vec3(p*3.0, 7.0)));
    float r = length(p), turn = 2.0*atan(p.y, p.x) + ${TWIST.toFixed(1)}*2.0*log(r + 0.05);
    float arm = crest(turn, 2.2), spur = crest(turn*2.0 + 1.1, 3.0);
    float cloud = clamp(0.55 + 1.5*fbm5(vec3(p*9.0, 3.0)), 0.0, 1.6), fine = clamp(0.6 + 1.6*fbm5(vec3(p*34.0, 5.0)), 0.0, 1.7);
    float lane = crest(turn + 1.0, 5.0)*smoothstep(0.05, 0.16, r), soot = smoothstep(-0.12, 0.34, fbm5(vec3(p*16.0, 11.0)) + 0.5*fbm5(vec3(p*44.0, 2.0)));
    float disc = exp(-r*3.4)*smoothstep(1.0, 0.62, r);
    vec3 col = mix(vec3(0.46, 0.62, 1.0), vec3(1.0, 0.84, 0.66), exp(-r*4.6))*disc*(0.16 + (1.5*arm + 0.5*spur)*cloud*fine);
    col += vec3(1.0, 0.36, 0.46)*disc*arm*smoothstep(0.26, 0.5, fbm5(vec3(p*21.0, 19.0)))*1.5; // gas lit by young stars
    col *= 1.0 - 0.86*clamp(lane*0.8 + soot*0.6*(0.35 + arm), 0.0, 1.0);
    col += vec3(1.0, 0.76, 0.5)*(exp(-r*15.0)*1.1 + exp(-r*38.0)*2.0);
    gl_FragColor = vec4(col, 1.0);
  }`;
// close to the eye the paint would turn to fog between the real stars, so it thins out there
const discFrag = /* glsl */ `
  uniform sampler2D uMap; uniform float uWarp; varying vec2 vUv; varying vec3 vWorld;
  void main(){ gl_FragColor = vec4(texture2D(uMap, vUv).rgb*smoothstep(70.0, 520.0, distance(cameraPosition, vWorld))*(1.0 - uWarp)*0.8, 1.0); }`;
const coreFrag = /* glsl */ `
  uniform float uWarp; varying vec2 vUv;
  void main(){ float d = length((vUv - 0.5)*2.0); gl_FragColor = vec4(vec3(1.0, 0.74, 0.48)*(pow(max(1.0 - d, 0.0), 3.0)*0.55 + exp(-d*d*60.0)*0.9)*(1.0 - uWarp), 1.0); }`;

/** points: the stage's star material, which melts points away near the eye. */
export function farGalaxy(gl: THREE.WebGLRenderer, warp: { value: number }, points: THREE.Material) {
  const map = new THREE.WebGLRenderTarget(2048, 2048, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
  const sheet = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: paintFrag }));
  gl.setRenderTarget(map);
  sheet.render(gl);
  gl.setRenderTarget(null);
  sheet.material.dispose();

  const look = { vertexShader: uvVert, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const group = new THREE.Group();
  group.position.copy(CORE);
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), new THREE.ShaderMaterial({ ...look, fragmentShader: discFrag, side: THREE.DoubleSide, uniforms: { uMap: { value: map.texture }, uWarp: warp } }));
  const core = new THREE.Mesh(new THREE.PlaneGeometry(760, 420), new THREE.ShaderMaterial({ ...look, fragmentShader: coreFrag, uniforms: { uWarp: warp } }));
  core.onBeforeRender = (_r, _s, cam) => core.quaternion.copy(cam.quaternion);

  // grains of light along the arms, with some thickness, so the disc has depth as the camera moves
  const n = 26000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n).fill(9), c = new THREE.Color();
  const bell = () => Math.random() + Math.random() + Math.random() - 1.5;
  for (let i = 0; i < n; i++) {
    const r = Math.min(0.95, 0.03 - Math.log(1 - Math.random() * 0.97) * 0.26);
    const a = (i % 2) * Math.PI - TWIST * Math.log(r + 0.05) + bell() * (i % 3 ? 0.5 : 2.5);
    pos.set([Math.cos(a) * r * R, Math.sin(a) * r * R, bell() * (14 + 60 * Math.exp(-r * 12))], i * 3);
    c.set(r < 0.2 ? "#ffd7a8" : Math.random() < 0.6 ? "#b9ccff" : "#fff1dd").multiplyScalar(0.12 + 0.5 * Math.random() ** 3);
    col.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("size", new THREE.BufferAttribute(size, 1));
  group.add(disc, core, new THREE.Points(g, points));
  return group;
}
