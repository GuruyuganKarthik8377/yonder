// How planets are painted. The chain gives the facts (type, size, orbit, rings); the surface is decoration, modelled on
// real worlds and varied by the planet's own random numbers (traits in cosmos.ts).
import * as THREE from "three";
import { type System, traits } from "./cosmos.ts";

// Colours taken from how real bodies look: main, dark, light, accent. Each planet lands somewhere between two neighbours.
const PALETTES: Record<string, string[][]> = {
  Molten: [["#2e2420", "#15100e", "#5a4a3e", "#8a7440"], ["#3a3230", "#1a1615", "#6b5c50", "#7d4a30"], ["#26211f", "#100d0c", "#4a4440", "#96803a"]], // basalt, sulphur as on Io
  Barren: [["#8c857d", "#4f4943", "#b9b0a5", "#6f665d"], ["#9a9793", "#55534f", "#c9c6c0", "#7d7a75"], ["#7a6b5a", "#42382e", "#a99b88", "#5d5041"], ["#7d7f84", "#45474c", "#abaeb3", "#63656b"]], // Mercury, the Moon, Callisto
  Greenhouse: [["#d8c08c", "#b08c54", "#efe3c2", "#9c7844"], ["#c99c50", "#96692a", "#dfbb7c", "#7d5722"], ["#cfc39a", "#a4946a", "#ebe4cb", "#8b7a50"], ["#d3a878", "#a8764a", "#ecd0ac", "#8a5c38"]], // Venus, Titan
  Desert: [["#b06a40", "#5e3826", "#d39b6c", "#8a4a2c"], ["#c4a274", "#85694a", "#e2cda4", "#a37e52"], ["#94523a", "#4a2a22", "#bd8062", "#6f3826"], ["#b89a80", "#6e5a4c", "#d8c4ae", "#95755c"]], // Mars
  Terran: [["#4f6636", "#25391d", "#b69d6c", "#7a6c5a"], ["#6b7040", "#37441f", "#c2a878", "#857560"], ["#3f5f3c", "#1f3522", "#a08e64", "#6c655a"]], // Earth
  Ocean: [["#5a6a44", "#2d4028", "#a99a72", "#6f675c"], ["#6d6a50", "#3c4030", "#b8ab88", "#7d7466"]],
  Frozen: [["#cfc4b4", "#86583c", "#ece6dc", "#b59a7e"], ["#d7e0e6", "#7f9cb0", "#f2f6f8", "#b4c6d0"], ["#c3d3dc", "#8a6a58", "#eef3f6", "#93adbd"], ["#b9bcc0", "#5f6a74", "#e2e6ea", "#8b97a1"]], // Europa, Enceladus, Triton, Ganymede
  GasGiant: [["#d9c6a8", "#9a6a48", "#f0e6d4", "#b5603c"], ["#dcc493", "#b3925c", "#efe1bd", "#a37f4a"], ["#c2a88a", "#7a5844", "#e2d3bd", "#93694e"], ["#cfcabf", "#9a9284", "#ebe8e0", "#a88a6a"]], // Jupiter, Saturn
  IceGiant: [["#a6d3da", "#84bac6", "#cdeaec", "#93c4d4"], ["#3a78c4", "#265a9e", "#86b4e2", "#224f88"], ["#74b0c8", "#4e8cab", "#b0d6e2", "#4a82a6"]], // Uranus, Neptune
  Dwarf: [["#b99878", "#5c3626", "#ece0d0", "#8f6446"], ["#716d68", "#464340", "#a7a39d", "#59544f"], ["#c2b8ae", "#857a70", "#e4ded6", "#a2907f"]], // Pluto, Ceres, Eris
};
// its air: colour, already scaled by how much of it there is
const AIR: Record<string, [string, number]> = {
  Terran: ["#4f8fff", 1], Ocean: ["#5a9cff", 1], Greenhouse: ["#e8cf98", 0.6], Desert: ["#d8a27c", 0.22], GasGiant: ["#d8c4a4", 0.25], IceGiant: ["#8fc8e4", 0.4],
};
const TYPE_ID: Record<string, number> = { Molten: 0, Barren: 1, Greenhouse: 2, Desert: 3, Terran: 4, Ocean: 5, Frozen: 6, GasGiant: 7, IceGiant: 8, Dwarf: 9 };
const SEA = new THREE.Color("#2f74a8"), LAVA = new THREE.Color("#ff5a1c");

/** The colours and numbers planet i is drawn with, and one colour that stands for it on panels. */
export function paint(s: System, i: number) {
  const type = s.planets[i].type, t = traits(s.x, s.y, i), all = PALETTES[type] ?? PALETTES.Barren;
  const at = t[0] * all.length, a = all[Math.floor(at)], b = all[(Math.floor(at) + 1) % all.length];
  const pal = a.map((hex, k) => new THREE.Color(hex).lerp(new THREE.Color(b[k]), at % 1).offsetHSL((t[1] - 0.5) * 0.04, (t[2] - 0.5) * 0.12, 0).multiplyScalar(0.85 + t[3] * 0.3));
  const dot = pal[0].clone().lerp(pal[1], 0.2).lerp(pal[2], 0.25);
  if (type === "Terran") dot.lerp(SEA, 0.4 + t[9] * 0.4); // t[9] sets the sea level
  if (type === "Ocean") dot.lerp(SEA, 0.95);
  if (type === "Molten") dot.lerp(LAVA, 0.6);
  const [air, much] = AIR[type] ?? ["#000", 0];
  return { t, pal, air: new THREE.Color(air).multiplyScalar(much), dot: `#${dot.getHexString()}` };
}

export function planetMaterial(type: string, p: ReturnType<typeof paint>, vertexShader: string, time: { value: number }, light: THREE.Color) {
  const { t } = p, four = (k: number) => ({ value: new THREE.Vector4(...t.slice(k, k + 4)) });
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader: frag,
    uniforms: {
      uType: { value: TYPE_ID[type] ?? 1 }, uPal: { value: p.pal }, uAir: { value: p.air }, uTime: time, uStarColor: { value: light },
      uOff: { value: new THREE.Vector3(t[4], t[5], t[6]).multiplyScalar(17) }, uA: four(7), uB: four(11), uC: four(15),
    },
  });
}

export const NOISE = /* glsl */ `
  // gradient noise on whole-number arithmetic: quick, and exact, so every graphics card draws the same planet (sin() differs between them)
  vec3 hash3(vec3 p){
    uvec3 q = uvec3(ivec3(p))*uvec3(0x9E3779B1u,0x85EBCA6Bu,0xC2B2AE35u); uint h = q.x^q.y^q.z; h ^= h>>15u;
    q = h*uvec3(0x2C1B3C6Du,0x297A2D39u,0x1B56C4E9u); q ^= q>>16u; return vec3(q)*(2.0/4294967295.0) - 1.0; }
  float n3(vec3 p){ vec3 i=floor(p); vec3 f=p-i; vec3 u=f*f*f*(f*(f*6.0-15.0)+10.0);
    return mix(mix(mix(dot(hash3(i),f),dot(hash3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),
                   mix(dot(hash3(i+vec3(0,1,0)),f-vec3(0,1,0)),dot(hash3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
               mix(mix(dot(hash3(i+vec3(0,0,1)),f-vec3(0,0,1)),dot(hash3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),
                   mix(dot(hash3(i+vec3(0,1,1)),f-vec3(0,1,1)),dot(hash3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z); }
  const mat3 TURN = mat3(0.0,0.8,0.6, -0.8,0.36,-0.48, -0.6,-0.48,0.64); // each octave is turned, or the grid shows through
  float fbm(vec3 p, int n){ float s=0.0,a=0.5; for(int i=0;i<n;i++){ s+=a*n3(p); p=TURN*p*2.03; a*=0.5; } return s; }`;

// type ids: 0 Molten 1 Barren 2 Greenhouse 3 Desert 4 Terran 5 Ocean 6 Frozen 7 GasGiant 8 IceGiant 9 Dwarf
const frag = /* glsl */ `
  uniform int uType; uniform vec3 uPal[4]; uniform vec3 uAir; uniform vec3 uOff; uniform vec4 uA; uniform vec4 uB; uniform vec4 uC; uniform float uTime; uniform vec3 uStarColor;
  varying vec3 vN; varying vec3 vObjN; varying vec3 vWorld; varying vec3 vCenter;
  ${NOISE}
  float line(float v, float w){ return 1.0-smoothstep(0.0,w,abs(v)); }
  // round craters, one per cell at most: dark floor, bright rim
  float craters(vec3 q, float some){
    vec3 c = floor(q), f = q-c, near = sign(f-0.5); float r = 0.0; // a crater reaches only into the cells it is nearest to: 8 to look at, not 27
    for(int k=0;k<8;k++){
      vec3 g = near*vec3(k&1,(k>>1)&1,k>>2), o = hash3(c+g)*0.5+0.5;
      if(fract(o.y*9.7) > some) continue;
      float d = length(g + 0.2 + o*0.6 - f)/(0.12 + 0.38*fract(o.x*7.3)*fract(o.z*5.1));
      r += exp(-18.0*(d-1.0)*(d-1.0))*0.6 - smoothstep(1.05,0.35,d)*0.8;
    }
    return r;
  }
  void main(){
    vec3 O = normalize(vObjN), N = normalize(vN), V = normalize(cameraPosition - vWorld), L = normalize(-vWorld);
    float lat = abs(O.y), mu = clamp(dot(N,V),0.0,1.0), day = dot(N,L);
    vec3 p = O*mix(1.1,1.9,uA.x) + uOff;
    vec3 q = p + mix(0.15,0.8,uA.y)*vec3(n3(p+5.0), n3(p+11.0), n3(p+17.0)); // how twisted its features are
    vec3 col = uPal[0], lava = vec3(0.0); float h = 0.0, pit = 0.0, solid = 1.0, water = 0.0;
    bool giant = uType==7 || uType==8;
    if(giant){                           // belts and zones of uneven width, torn into streaks by the winds between them
      float ice = uType==8 ? 1.0 : 0.0, a = uTime*0.006*n3(vec3(uOff.x, O.y*5.0, 2.0)), ca = cos(a), sa = sin(a);
      vec3 D = vec3(O.x*ca-O.z*sa, O.y, O.x*sa+O.z*ca);
      vec3 C = vec3(0.0), s = vec3(9.0); // a great storm on some: its own eddies wind round its middle
      if(uC.x > mix(0.45,0.6,ice)){
        float sl = (uC.y-0.5)*0.9, sn = uC.z*6.28, sz = mix(0.09,0.26,uC.w*uC.w);
        C = vec3(cos(sn)*sqrt(1.0-sl*sl), sl, sin(sn)*sqrt(1.0-sl*sl));
        vec3 E = normalize(cross(vec3(0,1,0),C)), e = D - C;
        s = vec3(dot(e,E), dot(e,cross(C,E))*1.9, 0.0)/sz;
      }
      float r = length(s), eddy = fbm(D*vec3(2.2,9.0,2.2)+uOff, 4), curl = fbm(D*vec3(6.0,21.0,6.0)+uOff.zxy+eddy*2.0, 4);
      float y = O.y + eddy*mix(0.02,0.09,uA.w) + curl*0.02 + 0.03*exp(-r*r*0.5)*sign(s.y), k = mix(mix(3.0,7.5,uA.z), mix(1.2,2.6,uA.z), ice);
      float b = n3(vec3(uOff.y,y*k,1.3))*1.7 + n3(vec3(uOff.z,y*k*2.7,7.1)) + n3(vec3(uOff.x,y*k*7.0,3.7))*0.5;
      col = mix(mix(col, uPal[1], smoothstep(0.0,0.6,b)), uPal[2], smoothstep(0.0,0.55,-b));
      col = mix(col, uPal[3], smoothstep(0.2,0.7,n3(vec3(uOff.x,y*k*1.6,4.4))*1.6)*0.6*uB.y);
      col *= 1.0 + curl*mix(0.8,0.14,ice) + eddy*mix(0.35,0.05,ice);
      col = mix(vec3(dot(col,vec3(0.3,0.5,0.2))), col, 1.3); // the knee below pales bright cloud: give some colour back
      col = mix(uPal[0], col, mix(mix(0.6,1.0,uB.z), mix(0.12,0.5,uB.z), ice));
      col = mix(col, uPal[2], ice*uB.w*0.5*smoothstep(0.16,0.4,fbm(D*vec3(1.6,13.0,1.6)+uOff.yzx, 4))); // bright methane cloud
      col = mix(col, mix(uPal[1],uPal[0],0.4)*0.85, smoothstep(0.7,1.0,lat+eddy*0.1)*0.6);
      if(r < 1.6 && dot(D,C) > 0.0){
        float w = 4.5*exp(-r*r*1.4), cw = cos(w), sw = sin(w);
        float sp = fbm(vec3(s.x*cw-s.y*sw, s.x*sw+s.y*cw, uOff.x)*2.4, 4);
        col = mix(col, uPal[2], smoothstep(1.5,1.05,r)*0.5*(1.0-0.6*ice));
        col = mix(col, mix(mix(uPal[3],uPal[1]*0.6,ice), uPal[2], 0.3+sp*0.9), smoothstep(1.05,0.85,r+sp*0.15)*0.85);
      }
      solid = 0.0;
    } else if(uType==2){                 // an unbroken deck of haze, barely marked, as on Venus and Titan
      vec3 D = O*vec3(1.0,mix(1.8,3.2,uA.z),1.0)*1.2 + uOff + uTime*0.003; D.y += 0.5*length(O.xz)*n3(O*1.3+uOff);
      float c = fbm(D + 0.9*vec3(n3(D+3.0),0.0,n3(D+8.0)), 5), f = fbm(D*vec3(2.5,5.0,2.5)+c*2.5, 4), m = mix(0.35,0.9,uB.z);
      col = mix(mix(col, uPal[1], smoothstep(-0.02,0.4,c)*m), uPal[2], smoothstep(-0.02,0.35,-c)*m);
      col = mix(col*(1.0+f*0.22), uPal[2], smoothstep(0.75,1.0,lat+c*0.2)*0.4);
      solid = 0.0;
    } else if(uType==4 || uType==5){     // water, land by climate, ice where it is cold, weather on top
      h = fbm(q,6)*1.15 + 0.1*fbm(q*9.0,3);
      float sea = uType==4 ? mix(-0.14,0.12,uA.z) : mix(0.24,0.46,uA.z), e = h - sea, up = max(e,0.0);
      float ridge = 1.0-abs(n3(q*3.4+h))*1.7, m = ridge*ridge*smoothstep(0.03,0.2,up), patchy = n3(q*2.6+9.0);
      float warm = 1.0 - lat*1.12 - up*0.9 - m*0.22 + patchy*0.16 + mix(-0.22,0.16,uB.y);
      vec3 land = uPal[0];
      if(e > -0.002){ // under water none of this shows
      float wet = 0.5 + 1.3*fbm(q*1.6+21.0,4) + 0.3*cos(lat*9.0); // wet tropics, dry belts near 20-30 degrees, wet again beyond
      land = mix(uPal[2], uPal[0], smoothstep(0.2,0.62,wet));
      land = mix(land, uPal[1], smoothstep(0.55,0.95,wet)*smoothstep(0.25,0.5,warm));
      land = mix(land, uPal[3], max(smoothstep(0.36,0.18,warm)*0.7, smoothstep(0.35,0.75,m)*0.8));
      land = mix(land*(1.0+0.5*fbm(q*14.0,3)), vec3(0.78,0.82,0.86), smoothstep(0.17,0.07,warm));
      }
      vec3 deep = mix(vec3(0.006,0.022,0.065), vec3(0.008,0.045,0.07), uB.x), sh = mix(vec3(0.02,0.11,0.17), vec3(0.03,0.17,0.17), uB.x);
      water = 1.0-smoothstep(0.0,0.008,e);
      float pack = smoothstep(0.06,0.02,warm+0.1*patchy+0.2*fbm(q*7.0+33.0,4));
      vec3 wc = mix(mix(sh, deep, smoothstep(0.0,0.09,-e)), vec3(0.7,0.77,0.83), pack);
      col = mix(land, wc, water);
      vec3 c0 = O*vec3(1.9,2.6,1.9) + uOff.zxy + uTime*0.004;
      vec3 c1 = c0 + 0.9*vec3(fbm(c0+3.0,2), fbm(c0+13.0,2), fbm(c0+23.0,2))*2.0;
      float c = fbm(c1*1.7,6) + 0.1*cos(lat*12.0) + 0.16*fbm(c1*9.0+c0*6.0,4), cloud = smoothstep(mix(0.2,-0.03,uB.z), mix(0.5,0.3,uB.z), c + 0.07);
      if(cloud > 0.0) col = mix(col, vec3(0.86,0.88,0.91)*(0.72+0.28*smoothstep(0.0,0.5,c)+0.5*fbm(c1*6.0,3)), cloud*0.94);
      solid = (1.0-water)*(1.0-cloud); water *= (1.0-pack)*(1.0-cloud); pit = m*solid*2.0;
    } else if(uType==0){                 // cooling lava: dark basalt, glowing only where the crust has split
      h = fbm(q*1.5,6);
      float hot = smoothstep(-0.16,0.22, fbm(q*0.9+5.0,3) + mix(-0.14,0.2,uB.y)), w = mix(0.012,0.035,uA.z), j = 0.6*fbm(q*5.0+41.0,4);
      float g = max(line(n3(q*2.1)+j*0.35,w), max(line(n3(q*4.7+3.0)+j*0.5,w*1.5)*0.7, line(n3(q*11.0+7.0),w*2.0)*0.4))*hot;
      float lake = smoothstep(0.0,0.09,-h-mix(0.12,0.36,uB.z)+0.12*j);
      float seam = n3(q*8.0+uTime*0.01)+0.7*fbm(q*15.0,3), skin = 0.1 + max(0.8*line(seam,0.07), 0.45*line(seam,0.3)); // lakes crust over too: dark plates, hot seams
      float heat = max(g, lake*skin);
      col = mix(uPal[1], uPal[0], smoothstep(-0.3,0.3,h+0.3*fbm(q*7.0,3)));
      col = mix(col, uPal[3], smoothstep(0.12,0.4,fbm(q*2.3+15.0,4))*uB.w*0.5)*(1.0-lake*0.7);
      lava = vec3(1.0, 0.1+0.38*heat*heat, 0.015+0.16*pow(max(heat,0.0),6.0))*heat*heat*1.3 + vec3(0.22,0.025,0.003)*smoothstep(0.1,0.0,abs(n3(q*2.1)+j*0.35))*hot;
    } else if(uType==3){                 // rust and dust: dark basalt plains, pale lowlands, canyons, a few craters, small caps
      h = fbm(q*1.2,6);
      float dust = fbm(q*vec3(2.2,5.0,2.2)+h*2.0+7.0,4);
      col = mix(col, uPal[2], smoothstep(-0.12,0.3,h+dust*0.4));
      col = mix(col, uPal[1], smoothstep(0.0,0.24,fbm(q*1.5+13.0,5)+dust*0.3-mix(-0.04,0.16,uB.x))*0.85);
      col = mix(col, uPal[3], smoothstep(0.05,0.35,dust)*0.5);
      float rift = line(n3(q*1.2+31.0)+0.05*n3(q*8.0), 0.03)*smoothstep(0.0,0.25,n3(p*0.9+2.0))*uB.z;
      pit = craters(p*3.1, 0.06+0.28*uA.w)*0.7 + craters(p*8.0, 0.1+0.3*uA.w)*0.4 - rift*1.6;
      col *= (1.0+0.18*pit)*(1.0+0.35*fbm(q*11.0,3));
      col = mix(col, vec3(0.8,0.79,0.77), smoothstep(0.0,0.03,lat+0.14*fbm(q*3.0,4)-mix(0.84,1.04,uB.y)));
    } else if(uType==6){                 // old ice, crossed by long stained cracks, as on Europa
      h = fbm(q*1.3,6);
      col = mix(mix(uPal[0], uPal[2], smoothstep(-0.15,0.25,h)), uPal[3], smoothstep(0.02,0.3,fbm(q*1.7+9.0,5))*mix(0.2,0.8,uB.y));
      // each crack follows a circle drawn round the globe, wandering a little and fading out along its way
      float w = mix(0.005,0.015,uA.z), cr = 0.0; vec3 wob = vec3(n3(q*1.3+3.0), n3(q*3.1+14.0), n3(q*9.0+25.0));
      for(int i=0;i<16;i++){
        vec3 ax = hash3(vec3(float(i),floor(uOff.x*50.0),floor(uOff.y*50.0))), ph = hash3(ax*99.0);
        float big = 1.0 - float(i)/16.0, d = dot(O,normalize(ax)) - ph.x*0.75 + dot(wob,vec3(0.16,0.07,0.012)*(0.5+0.5*ph.yzx));
        float along = smoothstep(-0.12,0.15,n3(q*0.9+ax*30.0)+0.12*big);
        cr = max(cr, (max(line(d,w*(0.5+big)), 0.35*line(d,w*7.0)*big))*along*(0.45+0.55*big));
      }
      col = mix(col*(1.0+0.25*fbm(q*9.0,3)), uPal[1], cr*mix(0.6,0.95,uB.z));
      col *= 1.0 - 0.45*smoothstep(0.05,0.4,fbm(q*4.5+50.0,4)+0.15); // rough, darker ground between the plains
      pit = craters(p*3.5, 0.18*uA.w)*0.5 - cr*0.5;
    } else {                             // airless rock: dark lava plains, craters on craters
      h = fbm(q*1.5,6);
      float plain = smoothstep(-0.06,0.2, n3(q*1.1+6.0)+0.9*h-mix(-0.05,0.4,uB.x));
      if(uType==9) plain = max(plain, smoothstep(0.35,0.1,lat+0.5*h)*uB.w); // dwarfs often have a dark, reddened equator
      col = mix(mix(col, uPal[2], smoothstep(-0.05,0.35,h)), uPal[1], plain*0.8);
      float some = mix(0.35,0.95,uA.w)*(1.0-plain*0.7);
      pit = craters(p*mix(1.3,2.4,uA.z), some*0.8) + 0.65*craters(p*5.3+3.0, some) + 0.4*craters(p*13.0+9.0, some);
      col *= max(1.0+0.55*pit,0.25)*(1.0+0.35*fbm(q*12.0,3));
      col *= 1.0 + 0.5*smoothstep(0.1,0.45,n3(q*2.2+40.0))*(0.6+fbm(q*vec3(7.0,7.0,1.5),3)); // ground brightened by younger impacts
      if(uType==9) col = mix(col, uPal[2]*1.1, smoothstep(0.0,0.06,n3(p*0.9+16.0)+0.2*h-mix(0.15,0.6,uB.z))*0.9); // a plain of fresh ice, like Pluto's
    }
    // ground that keeps resolving as you come down to land: each finer layer fades in only once it is bigger than a pixel
    float fine = 0.0, bump = h*0.06 + pit*0.009, amp = 0.6, fr = 24.0, px = length(fwidth(O)), rough = solid > 0.0 ? 0.2+1.5*smoothstep(-0.12,0.3,fbm(q*2.3+60.0,3)) : 0.0;
    for(int i=0;i<5;i++){
      float w = 1.0 - smoothstep(0.15, 0.5, fr*px);
      if(w <= 0.0) break;
      float n = n3(O*fr + uOff);
      fine += amp*w*n; bump += 0.22*rough*w*(n-0.35*abs(n3(O*fr*0.6+uOff.zxy)))/fr; fr *= 3.7; amp *= 0.7;
    }
    col *= 1.0 + fine*mix(0.05, 0.7, solid);
    // tilt the surface by that relief (screen-space derivatives), so hills catch the light
    vec3 X = dFdx(vWorld), Y = dFdy(vWorld), r1 = cross(Y,N), r2 = cross(N,X);
    float det = dot(X,r1), H = bump*solid*distance(vWorld,vCenter);
    vec3 Nb = normalize(abs(det)*N - sign(det)*(dFdx(H)*r1 + dFdy(H)*r2) + N*1e-12);
    float air = max(uAir.r,max(uAir.g,uAir.b)), diff = max(dot(Nb,L),0.0)*smoothstep(-0.04,0.08,day);
    if(giant || uType==2) diff = pow(max(day+0.06,0.0)/1.06,0.9)*(0.45+0.55*sqrt(mu)); // light sinks into cloud: the edge of the disc is darker
    else if(air < 0.1) diff = 1.75*diff/(diff+mu+0.3)*smoothstep(0.0,0.18,diff);      // bare dust scatters light straight back: a full moon looks flat
    // air reddens the light where the sun is low, and glows with its own colour toward the edge
    vec3 sun = uStarColor*mix(vec3(1.0), mix(vec3(1.0,0.5,0.24),vec3(1.0),smoothstep(0.0,0.32,day)), min(air*1.3,1.0));
    float edge = pow(1.0-mu,3.0);
    vec3 lit = col*(0.012 + diff*sun*0.95)*(1.0-edge*0.6*air) + uAir*sun*(0.035+0.5*edge)*smoothstep(-0.12,0.35,day);
    float m = max(lit.r, max(lit.g, lit.b));
    if(m > 0.45) lit *= (0.45 + 0.33*(1.0 - exp((0.45 - m)/0.4)))/m; // ice and cloud tops level off under the bloom threshold here (0.8) and keep their detail
    float s = max(dot(reflect(-L,N),V),0.0); // the star glinting on water
    gl_FragColor = vec4(lit + sun*water*(pow(s,90.0)*0.5+pow(s,12.0)*0.05)*step(0.0,day) + lava, 1.0);
  }`;
