// All the GLSL: water, modelled rock, glass and what lives inside it, light strands, motes and the final glow.
const HEAD = '#version 300 es\nprecision highp float;\n';
// camera: x, y of the view centre in scene units, device pixels per unit, distance of the eye
const CAMERA = `uniform vec4 uCam; uniform vec2 uRes;
vec4 project(vec3 w){ float k = (uCam.w - w.z) / uCam.w; vec2 p = (w.xy - uCam.xy) * uCam.z * 2.0 / uRes; return vec4(p.x, -p.y, -w.z / 1400.0 * k, k); }\n`;
const NOISE = `float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }\n`;
const SEA = `vec3 sea(vec2 w){
  float y = clamp(w.y / 756.0, 0.0, 1.0);
  vec3 c = mix(mix(vec3(0.068, 0.178, 0.232), vec3(0.052, 0.140, 0.188), smoothstep(0.0, 0.45, y)), vec3(0.027, 0.072, 0.100), smoothstep(0.4, 1.0, y));
  vec2 glow = (w - vec2(690.0, -10.0)) / vec2(360.0, 250.0);
  c += vec3(0.035, 0.105, 0.128) * exp(-dot(glow, glow));
  return c * (1.0 - 0.34 * smoothstep(260.0, 820.0, abs(w.x - 672.0)));
}\n`;
const FULL = `${HEAD}out vec2 vUv; void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.999, 1.0); }`;

export const WATER = [FULL, `${HEAD}${NOISE}${SEA}
uniform vec4 uCam; uniform vec2 uRes; uniform float uTime; in vec2 vUv; out vec4 color;
float jelly(vec2 p, float s, float t){
  p /= s; float bell = length(vec2(p.x, p.y * 1.3)) - 1.0; float d = max(bell, p.y - 0.15);
  float a = smoothstep(0.25, -0.15, d) * (0.45 + 0.55 * smoothstep(-0.45, 0.0, bell));
  for (int i = 0; i < 4; i++) { float x = (float(i) - 1.5) * 0.4 + sin(p.y * 2.4 - t * 2.0 + float(i)) * 0.16; a += smoothstep(0.11, 0.0, abs(p.x - x)) * smoothstep(0.1, 0.4, p.y) * smoothstep(2.8, 0.5, p.y) * 0.5; }
  return a;
}
void main(){
  vec2 w = (vUv * 2.0 - 1.0) * vec2(1.0, -1.0) * uRes / (2.0 * uCam.z) + uCam.xy;
  vec3 c = sea(w);
  // shafts of light from the surface
  vec2 d = w - vec2(700.0, -260.0); float a = atan(d.x, d.y);
  float shaft = smoothstep(0.42, 0.95, noise(vec3(a * 26.0, uTime * 0.09, 3.0))) * 0.7 + smoothstep(0.5, 1.0, noise(vec3(a * 63.0, uTime * 0.14, 9.0))) * 0.5;
  c += vec3(0.07, 0.19, 0.22) * shaft * exp(-length(d) / 330.0) * smoothstep(0.85, 0.15, abs(a));
  // slow clouds of silt
  c *= 0.93 + 0.14 * noise(vec3(w * 0.006, uTime * 0.02));
  float t = uTime;
  c += vec3(0.09, 0.27, 0.30) * (jelly(w - vec2(283.0, 105.0) - vec2(sin(t * 0.2) * 9.0, sin(t * 0.3) * 6.0), 6.0, t) * 0.5
    + jelly(w - vec2(1075.0, 122.0) - vec2(sin(t * 0.17) * 9.0, 0.0), 6.5, t + 1.0) * 0.45 + jelly(w - vec2(1163.0, 160.0), 4.5, t + 2.0) * 0.4
    + jelly(w - vec2(1236.0, 200.0), 5.0, t + 3.0) * 0.4 + jelly(w - vec2(170.0, 634.0) - vec2(0.0, sin(t * 0.25) * 8.0), 8.0, t + 4.0) * 0.6);
  color = vec4(c, 1.0);
}`];

export const MODEL = [`${HEAD}${CAMERA}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNormal; layout(location = 2) in vec3 aColor; layout(location = 3) in vec2 aBake;
uniform vec3 uOrigin; uniform mat3 uRot; uniform float uScale;
out vec3 vWorld, vNormal, vColor, vLocal; out vec2 vBake;
void main(){
  vec3 p = uRot * aPos * uScale; vWorld = uOrigin + vec3(p.x, -p.y, p.z); vNormal = uRot * aNormal; vColor = aColor; vBake = aBake; vLocal = aPos;
  gl_Position = project(vWorld);
}`, `${HEAD}${NOISE}${SEA}
uniform float uHaze, uMetal, uGlow, uDetail; uniform vec4 uLampPos[4]; uniform vec3 uLampColor[4]; uniform mat3 uRot;
in vec3 vWorld, vNormal, vColor, vLocal; in vec2 vBake; out vec4 color;
float grain(vec3 p){ return noise(p * 0.22) * 0.6 + noise(p * 0.57) * 0.28 + noise(p * 1.4) * 0.12; }
void main(){
  vec3 n = normalize(vNormal), q = vLocal;
  float g = grain(q);
  // fine relief: tilt the normal by the slope of the grain
  vec3 slope = vec3(grain(q + vec3(0.9, 0, 0)) - g, grain(q + vec3(0, 0.9, 0)) - g, grain(q + vec3(0, 0, 0.9)) - g);
  n = normalize(n - uRot * slope * uDetail);
  float crack = smoothstep(0.045, 0.0, abs(noise(q * 0.075 + noise(q * 0.21)) - 0.5)) * smoothstep(0.4, 0.7, noise(q * 0.03 + 7.0));
  float speck = smoothstep(0.74, 0.86, noise(q * 0.42));
  vec3 base = pow(vColor, vec3(1.75)) * (0.74 + 0.52 * g);
  // silt settles on what faces up, weed stains on the flanks
  base = mix(base, base * vec3(1.18, 1.1, 0.9), smoothstep(0.5, 0.95, n.y) * noise(q * 0.06));
  base = mix(base, vec3(0.05, 0.1, 0.085), smoothstep(0.55, 0.8, noise(q * 0.045 + 3.0)) * 0.45);
  base *= (1.0 - crack * 0.55) * (1.0 - speck * 0.35);
  float ao = vBake.x, sun = vBake.y;
  vec3 L = normalize(vec3(-0.45, 0.72, 0.53)), V = vec3(0.0, 0.0, 1.0);
  vec3 lit = base * (vec3(1.42, 1.54, 1.6) * max(dot(n, L), 0.0) * sun
    + mix(vec3(0.015, 0.05, 0.07), vec3(0.3, 0.46, 0.52), n.y * 0.5 + 0.5) * ao * ao * 1.15
    + vec3(0.16, 0.13, 0.1) * max(dot(n, vec3(-0.2, -0.75, 0.6)), 0.0) * ao);
  // light bounced off the deep, so the hollows under each reef read
  lit += base * vec3(0.55, 0.68, 0.72) * max(dot(n, normalize(vec3(-0.5, -0.15, 0.85))), 0.0) * ao * ao * smoothstep(6.0, 34.0, -vLocal.y);
  lit += vec3(0.07, 0.26, 0.32) * pow(1.0 - clamp(abs(n.z), 0.0, 1.0), 2.5) * ao * 0.42;
  lit += vec3(0.5, 0.65, 0.7) * pow(max(dot(reflect(-L, n), V), 0.0), mix(18.0, 40.0, uMetal)) * sun * mix(0.07, 1.3, uMetal) * mix(vec3(1.0), base * 3.0, uMetal);
  // the capsules around a reef light its stone with their own colour
  for (int i = 0; i < 4; i++) {
    vec3 to = uLampPos[i].xyz - vWorld; float dist = length(to); to /= dist + 0.001;
    float fall = uLampPos[i].w / (1.0 + dist * dist * 0.0007) * smoothstep(230.0, 60.0, dist);
    lit += uLampColor[i] * fall * (max(dot(n, vec3(to.x, -to.y, to.z)), 0.0) + 0.12) * (base * 1.6 + 0.02) * (0.4 + 0.6 * ao);
  }
  lit *= 1.0 + uGlow;
  vec3 c = pow(lit / (lit * 0.24 + 0.86), vec3(1.0 / 2.0));
  float depth = smoothstep(-40.0, 190.0, -vLocal.y);
  c = mix(c, sea(vWorld.xy) * 1.05, clamp(uHaze + depth * 0.1, 0.0, 0.85));
  color = vec4(c, 1.0);
}`];

export const CAPSULE = [`${HEAD}${CAMERA}
uniform vec3 uCenter; uniform vec4 uAxis; out vec2 vP;
void main(){
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  float r = uAxis.w, halfLen = uAxis.z; vec2 dir = uAxis.xy;
  vP = q * vec2(halfLen + r * 2.3, r * 2.2);
  gl_Position = project(uCenter + vec3(dir * vP.x + vec2(-dir.y, dir.x) * vP.y, 0.0));
}`, `${HEAD}${NOISE}
uniform sampler2D uScene; uniform vec4 uAxis; uniform vec2 uRes; uniform vec3 uColor; uniform float uTime, uPhase, uGlow, uFlip; uniform int uKind;
in vec2 vP; out vec4 color;
void main(){
  float r = uAxis.w, L = uAxis.z; vec2 dir = uAxis.xy, nrm = vec2(-dir.y, dir.x);
  vec2 p = vP; float t = uTime + uPhase;
  vec2 rad = vec2(sign(p.x) * max(abs(p.x) - L, 0.0), p.y); float sd = length(rad) - r;
  // necks and ferrules at both ends
  float end = abs(p.x) - L - r; float neck = max(abs(p.y) - r * (0.15 + 0.07 * smoothstep(r * 0.12, 0.0, abs(end - r * 0.3))), max(end - r * 0.36, -end - r * 0.1));
  float inside = smoothstep(0.9, -0.9, sd), tube = smoothstep(0.8, -0.8, neck);
  vec3 halo = uColor * exp(-max(sd, 0.0) / (r * 0.42)) * (0.09 + uGlow) * (1.0 - inside) * smoothstep(r * 1.15, r * 0.2, sd);
  float h = sqrt(max(0.0, 1.0 - dot(rad, rad) / (r * r)));
  vec2 n2 = (dir * rad.x + nrm * rad.y) / r;
  vec2 uv = gl_FragCoord.xy / uRes;
  // the glass dims what is behind, so what glows inside stands out
  vec3 behind = texture(uScene, uv - vec2(n2.x, -n2.y) * pow(1.0 - h, 1.5) * 0.028).rgb * (0.92 - 0.42 * smoothstep(0.0, 0.7, h));
  vec3 glass = behind * mix(vec3(1.0), vec3(0.86, 0.95, 0.98) + uColor * 0.08, 0.7) + uColor * (0.015 + 0.035 * h);
  float x = p.x * uFlip, y = p.y;
  vec3 life = vec3(0.0); vec3 hot = mix(uColor, vec3(1.0), 0.55);
  float len = L + r;
  if (uKind == 0) {
    // a jellyfish: a clear pulsing dome with its canals and four-lobed heart, frilled arms and fine tentacles
    float beat = sin(t * 2.1); float bx = len * 0.26 + beat * r * 0.05;
    vec2 b = vec2((x - bx) / (r * (0.7 - beat * 0.05)), y / (r * (0.76 + beat * 0.08)));
    float e = length(b), lip = b.x - 0.1 + 0.52 * b.y * b.y - 0.04 * sin(b.y * 19.0), dome = smoothstep(1.03, 0.93, e) * smoothstep(-0.05, 0.07, lip);
    float meridian = b.y / sqrt(max(0.06, 1.0 - b.x * b.x));
    float canals = pow(abs(cos(meridian * 8.5)), 14.0) * smoothstep(-0.1, 0.5, b.x);
    // thin in the middle, bright where the wall is seen edge on
    life += uColor * dome * (0.1 + 0.4 * pow(e, 3.0)) + mix(uColor, hot, 0.5) * dome * canals * 0.4;
    life += hot * dome * smoothstep(0.82, 0.98, e) * 0.75;
    life += hot * exp(-abs(lip) * 18.0) * smoothstep(1.0, 0.8, abs(b.y)) * smoothstep(1.08, 0.9, e) * 0.85;
    for (int i = 0; i < 4; i++) {
      vec2 o = b - vec2(0.42 + 0.15 * cos(float(i) * 1.5708), 0.2 * sin(float(i) * 1.5708));
      life += hot * exp(-abs(length(o * vec2(1.4, 1.0)) - 0.11) * 26.0) * 0.34;
    }
    float back = bx + r * 0.04 - x, reach = len * 1.3;
    if (back > 0.0 && back < reach) {
      float k = back / reach;
      for (int i = 0; i < 15; i++) {
        float f = float(i), s = (f - 7.0) / 7.0;
        float wave = sin(back * (0.085 + 0.02 * hash(vec3(f))) - t * 2.3 + f * 2.3) * 0.2 + sin(back * 0.23 - t * 3.6 + f * 4.1) * 0.06;
        float yy = s * r * (0.64 - 0.42 * sin(k * 2.6)) + wave * r * smoothstep(0.02, 0.5, k);
        float end = 0.55 + 0.45 * hash(vec3(f, 2.0, 1.0));
        life += mix(hot, uColor, k) * exp(-abs(y - yy) / max(0.4, r * 0.011)) * smoothstep(end, end - 0.3, k) * (1.0 - 0.6 * k) * (i % 4 == 0 ? 0.7 : 0.34);
      }
      // two ruffled arms under the middle of the bell
      for (int i = 0; i < 2; i++) {
        float s = float(i) * 2.0 - 1.0;
        float arm = s * r * 0.11 * (1.0 - k) + sin(back * 0.14 - t * 1.9 + s) * r * 0.16 * smoothstep(0.0, 0.5, k);
        float frill = r * (0.07 + 0.045 * sin(back * 0.55 - t * 3.0 + s * 2.0)) * (1.0 - k * 1.5);
        life += hot * smoothstep(max(frill, 0.5), 0.0, abs(y - arm)) * smoothstep(0.62, 0.0, k) * (0.3 + 0.45 * noise(vec3(back * 0.3 - t, y * 0.35, s)));
      }
    }
    life += uColor * exp(-length(vec2((x - bx * 0.6) / len, y / r)) * 3.0) * 0.18;
  } else if (uKind == 1) {
    // a storm: branching discharges out of a white core
    vec2 q = vec2(x, y); float d = length(q / vec2(1.5, 1.0));
    float tick = floor(t * 9.0);
    for (int i = 0; i < 3; i++) {
      float s = 0.055 + float(i) * 0.045;
      float ridge = 1.0 - abs(noise(vec3(q * s + noise(vec3(q * s * 2.3, t)) * 1.6, tick * 0.13 + t * 0.6 + float(i) * 9.0)) * 2.0 - 1.0);
      life += mix(uColor, vec3(0.85, 0.75, 1.0), 0.45) * pow(ridge, 16.0 + float(i) * 6.0) * smoothstep(len * 0.95, 0.0, d * 1.15) * 1.25;
    }
    life += hot * exp(-d / (r * 0.18)) * 0.85 + uColor * exp(-d / (r * 0.75)) * 0.42;
    life += vec3(0.9, 0.85, 1.0) * step(0.965, noise(vec3(q * 0.33, t * 1.3))) * 0.5;
    life *= 0.72;
    glass = mix(glass, glass + uColor * 0.16, 0.8);
  } else {
    // the lantern's furnace: coils around a hot core
    float d = length(vec2(x / 1.3, y));
    float coil = pow(0.5 + 0.5 * sin(x * 0.55 - t * 3.0), 5.0) * smoothstep(r * 0.72, r * 0.5, abs(y));
    life += uColor * (exp(-d / (r * 0.62)) * 1.2 + coil * 0.32) + hot * exp(-d / (r * 0.2)) * (1.1 + 0.25 * sin(t * 3.2));
    life += hot * exp(-abs(y - sin(x * 0.19 + t * 2.0) * r * 0.1) / 1.2) * smoothstep(len, 0.0, abs(x)) * 0.5;
    life += uColor * smoothstep(1.4, 0.0, abs(abs(x) - len * 0.62)) * smoothstep(r * 0.75, r * 0.4, abs(y)) * 0.8;
    glass = glass * 0.8 + uColor * 0.2;
  }
  // pale colours would burn out: hold them back
  glass += life * smoothstep(0.0, 0.35, h) * min(1.15, 1.25 / (0.5 + dot(uColor, vec3(0.3, 0.55, 0.15))));
  // the glass itself: a bright edge, two window reflections and the glint of each cap
  float edge = pow(1.0 - h, 2.2);
  glass += mix(vec3(0.55, 0.85, 0.92), uColor, 0.3) * edge * 0.46;
  glass += vec3(0.85, 0.96, 1.0) * smoothstep(1.3, 0.0, -sd) * 0.3;
  float up = nrm.y > 0.0 ? -1.0 : 1.0, v = p.y * up / r;
  glass += vec3(0.92, 0.98, 1.0) * smoothstep(0.11, 0.02, abs(v - 0.62)) * smoothstep(L * 1.1, L * 0.55, abs(p.x + L * 0.12)) * 0.62;
  glass += vec3(0.6, 0.85, 0.92) * smoothstep(0.07, 0.01, abs(v + 0.74)) * smoothstep(L, L * 0.3, abs(p.x)) * 0.3;
  vec2 glint = vec2(abs(p.x) - L - r * 0.45, p.y * up - r * 0.45);
  glass += vec3(1.0) * exp(-dot(glint, glint) / (r * r * 0.012)) * 0.45;
  vec3 ferrule = texture(uScene, uv).rgb * 0.75 + vec3(0.28, 0.45, 0.5) * (0.3 + 0.7 * smoothstep(0.3, 1.0, abs(p.y) / (r * 0.18))) + uColor * 0.12;
  float a = max(inside, tube * 0.85);
  vec3 body = mix(ferrule, glass, inside);
  color = vec4(body * a + halo, a);
}`];

export const STRAND = [`${HEAD}${CAMERA}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec4 aColor; layout(location = 2) in vec2 aSway; uniform vec3 uShift; uniform float uTime; out vec4 vColor;
void main(){ vColor = aColor; float phase = aSway.y > 50.0 ? aSway.y - 100.0 : aSway.y;
  vec2 sway = vec2(sin(uTime * 0.7 + phase), cos(uTime * 0.9 + phase * 1.3)) * aSway.x;
  gl_Position = project(aPos + uShift + vec3(sway, 0.0)); }`,
`${HEAD}in vec4 vColor; out vec4 color; void main(){ color = vec4(vColor.rgb * vColor.a, 0.0); }`];

export const MOTE = [`${HEAD}${CAMERA}
layout(location = 0) in vec2 aPos; layout(location = 1) in vec4 aColor; layout(location = 2) in float aSize; out vec4 vColor;
void main(){ vColor = aColor; gl_Position = project(vec3(aPos, 90.0)); gl_PointSize = max(1.5, aSize * uCam.z); }`,
`${HEAD}in vec4 vColor; out vec4 color;
void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); color = vec4(vColor.rgb * vColor.a * (a * a + smoothstep(0.4, 0.0, d)), 0.0); }`];

// the reefs, painted once while the eye holds still, then floated as a whole
export const LAYER = [FULL, `${HEAD}uniform sampler2D uTex; uniform vec2 uStep; in vec2 vUv; out vec4 color; void main(){ color = texture(uTex, vUv + uStep); }`];
export const BRIGHT = [FULL, `${HEAD}uniform sampler2D uTex; uniform vec2 uStep; in vec2 vUv; out vec4 color;
void main(){ vec3 s = vec3(0.0); for (int i = 0; i < 4; i++) { vec3 c = texture(uTex, vUv + uStep * (vec2(i & 1, i >> 1) - 0.5)).rgb; s += c * smoothstep(0.55, 0.95, max(c.r, max(c.g, c.b))); } color = vec4(s * 0.25, 1.0); }`];
export const BLUR = [FULL, `${HEAD}uniform sampler2D uTex; uniform vec2 uStep; in vec2 vUv; out vec4 color;
void main(){ vec3 c = texture(uTex, vUv).rgb * 0.227; c += (texture(uTex, vUv + uStep * 1.385).rgb + texture(uTex, vUv - uStep * 1.385).rgb) * 0.316; c += (texture(uTex, vUv + uStep * 3.23).rgb + texture(uTex, vUv - uStep * 3.23).rgb) * 0.0702; color = vec4(c, 1.0); }`];
export const COMPOSE = [FULL, `${HEAD}uniform sampler2D uTex, uSmall, uWide; uniform float uTime; in vec2 vUv; out vec4 color;
void main(){
  vec3 c = texture(uTex, vUv).rgb + texture(uSmall, vUv).rgb * 0.42 + texture(uWide, vUv).rgb * 0.5;
  c *= 1.0 - 0.2 * smoothstep(0.55, 1.25, length((vUv - 0.5) * vec2(1.7, 1.75)));
  c += (fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.022;
  color = vec4(c, 1.0);
}`];
