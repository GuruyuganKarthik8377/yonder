// The title's planet: sunrise seen from orbit. An invented, Earth-like world (not a real map) on its night side, with
// city lights, storms, and a thin shell of air that carries the sunlight round the edge.
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { NOISE } from "./planets.ts";

const vert = /* glsl */ `
  varying vec3 vObjN; varying vec3 vWorld; varying vec3 vCenter;
  void main(){ vObjN = normal; vCenter = modelMatrix[3].xyz; vec4 w = modelMatrix*vec4(position,1.0); vWorld = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`;

// Sunlight scattered by the air along one line of sight. Lengths are in planet radii; the air is drawn thicker than real air, or
// it would be a hair's breadth on screen. How much air a sunbeam crossed comes from Schüler's approximation of the Chapman function.
const AIR = /* glsl */ `
  uniform vec3 uSun; uniform float uRadius;
  const float TOP = 1.05, HR = 0.0068, HM = 0.0026;
  const vec3 TAU = vec3(0.042, 0.105, 0.255); // blue scatters most
  float through(float h, float c, float H){
    float X = 1.0/H, x = h/H, s = sqrt(X + x);
    if(c >= 0.0) return s/(s*c + 1.0)*exp(-x);
    float x0 = sqrt(max(1.0 - c*c, 0.0))*(X + x);
    return 2.0*sqrt(x0)*exp(min(X - x0, 40.0)) - s/(1.0 - s*c)*exp(-x);
  }
  vec3 sunAt(vec3 p, vec3 L){ float r = length(p), c = dot(p, L)/r, h = max(r - 1.0, 0.0); return exp(-TAU*through(h, c, HR) - 0.05*through(h, c, HM)); }
  vec3 air(vec3 ro, vec3 rd, float a, float b, vec3 L, float jit, out vec3 left){
    int n = b - a > 0.16 ? 18 : 8; // looking straight down there is little air to cross
    float mu = dot(rd, L), dt = (b - a)/float(n), g = 0.82; vec2 od = vec2(0.0); vec3 R = vec3(0.0), M = vec3(0.0);
    for(int i = 0; i < n; i++){
      vec3 p = ro + rd*(a + (float(i) + jit)*dt); float h = max(length(p) - 1.0, 0.0);
      vec2 d = exp(-h/vec2(HR, HM))*dt/vec2(HR, HM); od += d*0.5;
      vec3 t = sunAt(p, L)*exp(-TAU*od.x - 0.05*od.y); od += d*0.5;
      R += t*d.x; M += t*d.y;
    }
    left = exp(-TAU*od.x - 0.05*od.y);
    return R*TAU*0.06*(1.0 + mu*mu)*22.0 + M*0.05*0.08*(1.0 - g*g)/pow(1.0 + g*g - 2.0*g*mu, 1.5)*14.0;
  }
  vec2 ball(vec3 ro, vec3 rd, float r){ float b = dot(ro, rd), d = b*b - dot(ro, ro) + r*r; return d < 0.0 ? vec2(1e9, -1e9) : vec2(-b - sqrt(d), -b + sqrt(d)); }
  float dither(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  vec3 film(vec3 c){ return 1.0 - exp(-c); }`;

// The slow part, painted once into a map of the whole globe: height, where people live, cloud, and the relief of the cloud tops.
const paintFrag = /* glsl */ `
  varying vec2 vUv;
  ${NOISE}
  float weather(vec3 q, int n){ vec3 w = q*vec3(1.7, 2.6, 1.7) + 4.0; w += 1.6*vec3(fbm(w + 3.0, 4), fbm(w + 13.0, 4), fbm(w + 23.0, 4)); return fbm(w*1.8, n) + 0.16*fbm(w*8.0, 5); }
  void main(){
    float lon = (vUv.x - 0.5)*6.2831853, la = (vUv.y - 0.5)*3.1415927; vec3 P = vec3(cos(la)*cos(lon), sin(la), cos(la)*sin(lon));
    vec3 q = P*1.9 + 2.7; q += 0.45*vec3(n3(q + 5.0), n3(q + 11.0), n3(q + 17.0));
    float e = fbm(q, 9)*1.15 + 0.07*fbm(q*9.0, 4) + 0.05, w = weather(P, 7);
    float pop = smoothstep(0.0, 0.42, fbm(P*4.6 + 9.0, 5) + 0.32*exp(-e*e*700.0) + 0.1*fbm(q*1.6 + 21.0, 4))*smoothstep(0.93, 0.7, abs(P.y));
    gl_FragColor = vec4(e, pop, w, clamp((w - weather(normalize(P + 0.012*P.yzx), 6))*4.0, -0.5, 0.5));
  }`;

const ground = /* glsl */ `
  uniform float uTime; uniform sampler2D uMap; varying vec3 vObjN; varying vec3 vWorld; varying vec3 vCenter;
  ${NOISE}
  ${AIR}
  vec3 turn(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x*c - p.z*s, p.y, p.x*s + p.z*c); }
  vec4 map(vec3 p){
    vec2 uv = vec2(atan(p.z, p.x)/6.2831853 + 0.5, asin(clamp(p.y, -1.0, 1.0))/3.1415927 + 0.5), o = vec2(fract(uv.x + 0.5), uv.y);
    bool seam = fwidth(uv.x) > fwidth(o.x); // the map's two ends meet here: take the slopes from a copy that has no jump
    return textureGrad(uMap, uv, seam ? dFdx(o) : dFdx(uv), seam ? dFdy(o) : dFdy(uv));
  }
  // points of light, at most one per cell, most of them faint
  float towns(vec3 q, float tight){
    vec3 c = floor(q), f = q - c, n = sign(f - 0.5); float s = 0.0;
    for(int k = 0; k < 8; k++){
      vec3 g = n*vec3(k&1, (k>>1)&1, k>>2), o = hash3(c + g)*0.5 + 0.5; float d = length(g + 0.25 + o*0.5 - f);
      s += pow(fract(o.x*37.3 + o.y*11.7), 5.0)*exp(-d*d*tight);
    }
    return s;
  }
  void main(){
    vec3 ro = (cameraPosition - vCenter)/uRadius, rd = normalize(vWorld - cameraPosition), L = normalize(uSun);
    vec2 hit = ball(ro, rd, 1.0), top = ball(ro, rd, TOP);
    vec3 N = normalize(ro + rd*hit.x), O = normalize(vObjN), P = turn(O, uTime*0.006);
    float px = length(fwidth(O)), c = dot(N, L);
    vec4 m = map(P), sky = map(turn(O, uTime*0.0078 + 2.0)); // the weather outruns the ground
    float e = m.r + 0.012*n3(P*70.0), land = smoothstep(0.0, 0.005, e), cloud = smoothstep(0.02, 0.4, sky.b), lean = sky.a;
    vec3 soil = mix(vec3(0.24, 0.19, 0.13), vec3(0.10, 0.12, 0.08), m.g)*(1.0 + 0.8*m.r);
    vec3 sea = mix(vec3(0.02, 0.09, 0.15), vec3(0.006, 0.025, 0.07), smoothstep(0.0, 0.1, -e));
    vec3 col = mix(sea, soil, land);
    vec3 beam = sunAt(N*1.0004, L)*max(c, 0.0), high = sunAt(N*1.004, L)*max(c + 0.05, 0.0);
    vec3 lit = mix(col*beam, vec3(0.85)*high*(1.0 + lean), cloud*0.92)*3.2;
    // moonlight, so the dark side still has seas, land and cloud
    vec3 moon = mix(mix(vec3(0.0035, 0.010, 0.026), vec3(0.011, 0.017, 0.030), land)*(1.0 + 1.5*smoothstep(0.05, 0.0, abs(e))), vec3(0.042, 0.058, 0.092)*(1.0 + lean*1.7), cloud*0.85);
    lit += moon;
    // cities: thick along the coasts, strung together by roads
    float g = m.g*land*smoothstep(0.1, -0.06, c)*(1.0 - 0.85*cloud);
    if(g > 0.01){
      float s = (towns(P*34.0, 120.0)*2.0 + towns(P*34.0, 14.0)*0.22)*(0.75 + n3(P*160.0)), f1 = 1.0 - smoothstep(0.35, 0.9, 88.0*px), f2 = 1.0 - smoothstep(0.35, 0.9, 230.0*px);
      if(f1 > 0.0) s += towns(P*88.0, 26.0)*1.1*f1;
      if(f2 > 0.0) s += towns(P*230.0, 14.0)*0.9*f2;
      s += (1.0 - smoothstep(0.0, 0.02 + 20.0*px, abs(n3(P*15.0 + 0.5*n3(P*40.0)))))*0.22*smoothstep(-0.2, 0.5, n3(P*120.0));
      s *= g;
      lit += mix(vec3(1.0, 0.46, 0.13), vec3(1.0, 0.80, 0.52), clamp(s*0.8, 0.0, 1.0))*s*2.4;
    }
    // now and then a storm lights its own cloud from inside
    for(int i = 0; i < 3; i++){
      float s = uTime*0.23 + float(i)*0.37, n = floor(s), f = fract(s)*9.0; vec3 o = hash3(vec3(n, float(i)*7.0, 3.0));
      float d = length(N - normalize(normalize(ro) + o*vec3(0.75, 0.3, 0.5))); if(d > 0.2) continue;
      float beat = exp(-f*3.0) + 0.7*exp(-abs(f - 0.8)*8.0) + 0.5*exp(-abs(f - 1.5)*9.0);
      lit += vec3(0.5, 0.62, 1.0)*exp(-d*d*900.0)*cloud*cloud*beat*0.5*step(c, 0.0);
    }
    vec3 left, glow = air(ro, rd, max(top.x, 0.0), hit.x, L, dither(gl_FragCoord.xy), left);
    gl_FragColor = vec4(film(lit*left + glow), 1.0);
  }`;

// the air beyond the planet's edge: it glows, and dims and reddens what is behind it (its alpha is how much light gets past)
const shell = /* glsl */ `
  varying vec3 vObjN; varying vec3 vWorld; varying vec3 vCenter;
  ${AIR}
  void main(){
    vec3 ro = (cameraPosition - vCenter)/uRadius, rd = normalize(vWorld - cameraPosition), L = normalize(uSun), left;
    vec2 top = ball(ro, rd, TOP); if(top.y < top.x) discard;
    vec3 glow = air(ro, rd, max(top.x, 0.0), top.y, L, dither(gl_FragCoord.xy), left);
    float low = length(ro - rd*dot(ro, rd)) - 1.0, line = (low - 0.026)/0.0035; // airglow: a faint green thread high over the night side
    glow += vec3(0.16, 0.42, 0.24)*0.07*(exp(-line*line) + 0.35*smoothstep(0.026, 0.0, low));
    float edge = smoothstep(TOP - 1.0, TOP - 1.012, low);
    gl_FragColor = vec4(film(glow)*edge, mix(1.0, dot(left, vec3(0.333)), edge));
  }`;

export function homePlanet(gl: THREE.WebGLRenderer, radius: number, time: { value: number }, sun: { value: THREE.Vector3 }) {
  const map = new THREE.WebGLRenderTarget(4096, 2048, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
  map.texture.wrapS = THREE.RepeatWrapping;
  const sheet = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: paintFrag }));
  gl.setRenderTarget(map);
  sheet.render(gl);
  gl.setRenderTarget(null);
  sheet.material.dispose();
  const uniforms = { uTime: time, uSun: sun, uRadius: { value: radius }, uMap: { value: map.texture } };
  const planet = new THREE.Mesh(new THREE.SphereGeometry(radius, 320, 160), new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: ground, uniforms }));
  planet.add(new THREE.Mesh(new THREE.SphereGeometry(radius * 1.052, 320, 160), new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: shell, uniforms, side: THREE.BackSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
  })));
  return planet;
}

/** What the lens makes of the sun: a soft bloom, fine rays and one long streak. Drawn over everything, as glare is. */
export const glareFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uA; varying vec2 vUv;
  void main(){
    vec2 p = (vUv - 0.5)*2.0; float r = length(p), a = atan(p.y, p.x);
    float rays = pow(abs(cos(a*4.5 + 0.3)), 52.0)*0.55 + pow(abs(cos(a*7.0 - 0.55)), 80.0)*0.35; // abs: pow of even a hair below zero is not a number
    float s = exp(-r*r*900.0)*1.2 + exp(-r*16.0)*0.4 + rays*exp(-r*8.5)*0.42 + exp(-abs(p.y)*190.0)*exp(-abs(p.x)*3.2)*0.45;
    gl_FragColor = vec4(uColor*s*smoothstep(1.0, 0.75, r)*uA, 1.0);
  }`;
