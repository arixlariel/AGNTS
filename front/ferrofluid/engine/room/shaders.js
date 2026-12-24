// The GLSL of the workshop. Nothing is traced: the light that bounced was measured in Blender and is read from
// pictures; only the sun, the reflections and what the liquid does to itself are worked out as the frame is drawn.

export const ENV_LODS = 7;

export const COMMON = /* glsl */`
precision highp float;
#define PI 3.14159265
uniform sampler2D envMap, shadowMap;
uniform mat4 sunMatrix;
uniform vec3 sunDir, sunColor, sh[9];
uniform vec4 roomBox;      // x0, x1, z0, z1
uniform vec4 winBox;       // y0, y1, z0, z1 of the window in the wall at x0
uniform float roomHeight, envTop;
uniform vec3 envAt;

float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }

// ---- the room as seen from the middle bench, for mirrors; blurrier for rougher things
vec3 envDir(vec3 d, float rough) {
  vec2 uv = vec2(atan(d.x, -d.z) / (2. * PI) + .5, asin(clamp(d.y, -1., 1.)) / PI + .5);
  return textureLod(envMap, uv, sqrt(clamp(rough, 0., 1.)) * float(${ENV_LODS - 1})).rgb;
}
// the picture was taken from one point: aim at what the ray really meets in the box of the room
vec3 envFrom(vec3 p, vec3 d, float rough) {
  vec3 lo = vec3(roomBox.x, 0., roomBox.z), hi = vec3(roomBox.y, roomHeight, roomBox.w);
  vec3 t = (mix(lo, hi, step(0., d)) - p) / (d + vec3(1e-5));
  float k = max(min(t.x, min(t.y, t.z)), 0.);
  return envDir(normalize(mix(p + d * k - envAt, d, rough * rough)), rough);
}
// ---- soft light from all around, to shade what has no baked light and to give a normal map its relief
vec3 irradiance(vec3 n) {
  return max(sh[0] * .282095 + .488603 * (sh[1] * n.y + sh[2] * n.z + sh[3] * n.x)
    + 1.092548 * (sh[4] * n.x * n.y + sh[5] * n.y * n.z + sh[7] * n.x * n.z)
    + sh[6] * .315392 * (3. * n.z * n.z - 1.) + sh[8] * .546274 * (n.x * n.x - n.y * n.y), vec3(1e-4));
}

// ---- the sun through the window: sharp near what casts the shadow, soft far from it
float sunShadow(vec3 p, vec3 n, vec2 frag) {
  if (p.x > roomBox.x && sunDir.x < 0.) {
    vec3 out_ = p + sunDir * ((roomBox.x - p.x) / sunDir.x);
    if (out_.y < winBox.x - .05 || out_.y > winBox.y + .05 || out_.z < winBox.z - .05 || out_.z > winBox.w + .05) return 0.;
  }
  vec4 q = sunMatrix * vec4(p + n * .006, 1.);
  vec3 s = q.xyz / q.w * .5 + .5;
  if (any(lessThan(s, vec3(0.))) || any(greaterThan(s, vec3(1.)))) return 1.;
  float turn = ign(frag) * 2. * PI, z = s.z - .0004;
  float blockers = 0., depth = 0.;
  for (int i = 0; i < 8; i++) {
    float r = sqrt((float(i) + .5) / 8.) * .004, a = float(i) * 2.39996 + turn;
    float d = texture(shadowMap, s.xy + vec2(cos(a), sin(a)) * r).r;
    if (d < z) { blockers += 1.; depth += d; }
  }
  if (blockers < .5) return 1.;
  float soft = clamp((z - depth / blockers) * .030, .0004, .006);
  // each tap weighs the four texels around it, so the edge of the shadow has no stairs
  vec2 size = vec2(textureSize(shadowMap, 0));
  float lit = 0.;
  for (int i = 0; i < 24; i++) {
    float r = sqrt((float(i) + .5) / 24.) * soft, a = float(i) * 2.39996 + turn * 1.7;
    vec2 at = (s.xy + vec2(cos(a), sin(a)) * r) * size - .5, f = fract(at);
    ivec2 t = ivec2(at - f), last = ivec2(size) - 1;
    float a0 = step(z, texelFetch(shadowMap, clamp(t, ivec2(0), last), 0).r), a1 = step(z, texelFetch(shadowMap, clamp(t + ivec2(1, 0), ivec2(0), last), 0).r);
    float a2 = step(z, texelFetch(shadowMap, clamp(t + ivec2(0, 1), ivec2(0), last), 0).r), a3 = step(z, texelFetch(shadowMap, clamp(t + ivec2(1, 1), ivec2(0), last), 0).r);
    lit += mix(mix(a0, a1, f.x), mix(a2, a3, f.x), f.y);
  }
  return lit / 24.;
}

float D_ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.) + 1.; return a2 / (PI * d * d); }
float V_smith(float nl, float nv, float a) { float a2 = a * a; return .5 / (nl * sqrt(nv * nv * (1. - a2) + a2) + nv * sqrt(nl * nl * (1. - a2) + a2) + 1e-5); }
vec3 schlick(vec3 f0, float c) { return f0 + (1. - f0) * pow(1. - c, 5.); }
vec2 envBRDF(float nv, float r) {
  vec4 q = r * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04);
  float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y;
  return vec2(-1.04, 1.04) * a + q.zw;
}
vec3 sunSpecular(vec3 N, vec3 V, vec3 f0, float rough) {
  float nl = max(dot(N, sunDir), 0.);
  if (nl <= 0.) return vec3(0.);
  vec3 H = normalize(V + sunDir);
  float a = max(rough * rough, .012), nv = max(dot(N, V), .02);
  return sunColor * min(D_ggx(max(dot(N, H), 0.), a) * V_smith(nl, nv, a), 60.) * schlick(f0, max(dot(V, H), 0.)) * nl;
}
`;

// ---- what stands still: walls, floor, benches and the things on them
export const SURFACE_VS = /* glsl */`
in vec4 vlight;
in vec2 lm;
out vec3 vP, vN, vL;
out vec2 vUv, vLm;
void main() {
  vP = position; vN = normal; vUv = uv; vLm = lm; vL = vlight.rgb;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
}`;

export const SURFACE_FS = (max) => /* glsl */`
${COMMON}
in vec3 vP, vN, vL;
in vec2 vUv, vLm;
uniform sampler2D map, nrMap, metalMap, lightMap, shadeMap, mirrorMap;
uniform vec3 tint;
uniform float roughness, metalness, lightTop, mirrored, shadeOn[6];
#ifdef EMIT
uniform vec3 glow;
#endif
#ifdef BENCH
uniform vec3 lampAt;          // the bulb of the desk lamp of this bench
#endif
uniform vec2 tableAt[6], resolution;
uniform vec4 trays[${max}];   // x, z, radius, 0
uniform vec4 balls[64];       // what floats: x, y, z, radius
uniform int trayCount, ballCount;

// four taps around: the light has few texels to the metre and must not show them
vec3 lightAt(vec2 at) {
  vec2 size = vec2(textureSize(lightMap, 0)), p = at * size - .5, f = fract(p);
  p -= f;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6., w3 = f3 / 6., w2 = 1. - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3, h0 = (w1 / g0 - .5 + p) / size, h1 = (w3 / g1 + 1.5 + p) / size;
  vec3 c = g0.y * (g0.x * texture(lightMap, h0).rgb + g1.x * texture(lightMap, vec2(h1.x, h0.y)).rgb)
         + g1.y * (g0.x * texture(lightMap, vec2(h0.x, h1.y)).rgb + g1.x * texture(lightMap, h1).rgb);
  return c * c * c * lightTop;
}

void main() {
#ifdef YARD
  if (vP.x < roomBox.x - 3.6) discard;   // beyond the terrace there is the garden
#endif
  vec3 V = normalize(cameraPosition - vP), G = normalize(vN);
  if (gl_FrontFacing == (mirrored > .5)) G = -G;
  vec3 N = G, albedo = tint;
  float rough = roughness;
#ifdef USE_TEX
  vec4 c = texture(map, vUv);
  #ifdef CUTOUT
  if (c.a < .45) discard;
  #endif
  albedo *= c.rgb;
#endif
#ifdef USE_NR
  vec3 nr = texture(nrMap, vUv).rgb;
  rough = nr.b;
  vec3 dp1 = dFdx(vP), dp2 = dFdy(vP);
  vec2 du1 = dFdx(vUv), du2 = dFdy(vUv);
  vec3 c2 = cross(dp2, G), c1 = cross(G, dp1);
  vec3 T = c2 * du1.x + c1 * du2.x, B = c2 * du1.y + c1 * du2.y;
  float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
  vec2 xy = nr.rg * 2. - 1.;
  N = normalize(T * k * xy.x + B * k * xy.y + G * sqrt(max(.04, 1. - dot(xy, xy))));
  // relief lost to distance turns into roughness
  vec3 dn = fwidth(N);
  rough = sqrt(sqrt(clamp(pow(rough, 4.) + min(dot(dn, dn) * .2, .1), 0., 1.)));
#endif
#ifdef LIGHTMAP
  vec3 E = lightAt(vLm);
#else
  vec3 E = vL;
#endif
  vec3 lumw = vec3(.2126, .7152, .0722);
  E *= clamp(dot(irradiance(N), lumw) / dot(irradiance(G), lumw), .5, 1.7);

  float ao = 1., sun = 1.;
#ifdef FLOOR
  for (int k = 0; k < 6; k++) {
    if (shadeOn[k] < .5) continue;
    vec2 q = vec2((vP.x - tableAt[k].x + 1.9) / 3.8, (tableAt[k].y + 1.2 - vP.z) / 2.4);
    if (any(lessThan(q, vec2(0.))) || any(greaterThan(q, vec2(1.)))) continue;
    float r = texture(shadeMap, vec2((float(k) + clamp(q.x, .004, .996)) / 6., q.y)).r;
    ao *= r;
  }
#endif
#ifdef BENCH
  // the dishes and what floats over them: contact shadow, and their shade from the sun
  if (G.y > .7) {
    for (int i = 0; i < trayCount; i++) {
      float d = length(vP.xz - trays[i].xy) / trays[i].z;
      if (d < 1.3) ao *= mix(.45, 1., smoothstep(.93, 1.3, d));
    }
    for (int i = 0; i < ballCount; i++) {
      vec3 to = balls[i].xyz - vP;
      float along = dot(to, sunDir), r = balls[i].w;
      sun *= smoothstep(r * .85, r * 1.25 + along * .012, length(to - sunDir * along));
      float d2 = dot(to, to);
      ao *= 1. - .55 * clamp(to.y / sqrt(d2), 0., 1.) * r * r / d2;
    }
  }
#endif

  float metal = metalness;
#ifdef USE_METAL
  metal *= texture(metalMap, vUv).b;
#endif
  vec3 f0 = mix(vec3(.04), albedo, metal), diffuse = albedo * (1. - metal);
  float nl = max(dot(N, sunDir), 0.);
  if (dot(G, sunDir) > 0.) sun *= sunShadow(vP, G, gl_FragCoord.xy);
  else sun = 0.;
#ifdef CUTOUT
  // a leaf lets some of the sun through
  sun = sunShadow(vP, sunDir, gl_FragCoord.xy);
  vec3 through = diffuse * sunColor * sun * max(-dot(G, sunDir), 0.) * .3 * vec3(.8, 1., .4);
#endif
  vec3 color = diffuse * (E * ao + sunColor * nl * sun / PI);
#ifdef CUTOUT
  color += through;
#endif
  color += sunSpecular(N, V, f0, rough) * sun;
#ifdef BENCH
  // the desk lamp is lit: a warm cone falling on the oak
  {
    vec3 to = lampAt - vP;
    float d2 = max(dot(to, to), .02);
    vec3 l = to / sqrt(d2);
    float cone = smoothstep(.45, .85, l.y);
    color += diffuse * vec3(1., .62, .32) * max(dot(N, l), 0.) * cone * .11 / d2 * ao;
  }
#endif
#ifdef EMIT
  color += glow;
#endif

  // the reflection of the room, dimmed where little light arrives
  vec3 R = reflect(-V, N);
  float nv = max(dot(N, V), .02);
  vec2 ab = envBRDF(nv, rough);
  float open = clamp(dot(E, lumw) / max(dot(irradiance(G), lumw), 1e-4), 0., 1.);
  float horizon = clamp(1. + dot(R, G), 0., 1.);
  vec3 seen = envFrom(vP, R, rough);
  float spec = mix(open, 1., .2) * horizon * horizon * ao;
#ifdef FLOOR
  // polished concrete mirrors what stands on it, more blurred the rougher that patch is
  vec2 at = gl_FragCoord.xy / resolution + (N.xz - G.xz) * vec2(.02, .012);
  float lod = 1.5 + rough * 9.;
  vec4 m = textureLod(mirrorMap, at, lod) * .4 + textureLod(mirrorMap, at + vec2(0., .012 * rough * 3.), lod + .5) * .3 + textureLod(mirrorMap, at - vec2(0., .012 * rough * 3.), lod + .5) * .3;
  seen = mix(seen, m.rgb, m.a * (1. - smoothstep(.25, .6, rough)));
  spec = horizon;
#endif
  color += seen * (f0 * ab.x + ab.y) * spec;
  gl_FragColor = vec4(color, 1.);
}`;

export const DEPTH_FS = /* glsl */`
precision highp float;
in vec2 vUv;
uniform sampler2D map;
void main() {
#ifdef CUTOUT
  if (texture(map, vUv).a < .45) discard;
#endif
  gl_FragColor = vec4(gl_FragCoord.z, 0., 0., 1.);
}`;
export const DEPTH_VS = /* glsl */`
out vec2 vUv;
void main() {
  vUv = uv;
  vec4 p = vec4(position, 1.);
#ifdef USE_INSTANCING
  p = instanceMatrix * p;
#endif
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;
}`;
