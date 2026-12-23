// WebGL2 Raymarched SDF Engine — Iteration 5 (Final 1:1 Studio Calibration)
// Visible angled dual-chevron ceiling softboxes + studio floor shadow falloff + high-contrast concentric mercury
// + sculptural 37-spike black-chrome Rosensweig ferrofluid + dark smoked-obsidian lava chasm + vivid pearl prism orb.

export const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

export const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform float uFov;

uniform vec4 uPoolState[4];
uniform vec4 uDrops[5];
uniform vec2 uDropMeta[5];
uniform vec4 uParams;

const float PI  = 3.14159265359;
const float TAU = 6.28318530718;

const vec2 BASIN_POS[4] = vec2[4](
  vec2(-1.60,  0.00), // Pool 0: Left   (Idle Concentric Mercury)
  vec2( 0.00,  1.28), // Pool 1: Front  (Active Rosensweig Ferrofluid Spikes)
  vec2( 1.60,  0.00), // Pool 2: Right  (Fault Obsidian Crystal Shards)
  vec2( 0.00, -1.28)  // Pool 3: Back   (Calm Reflective Mercury)
);

const float BASIN_R = 0.88;

const float MAT_WALL_LIGHT   = 1.0;
const float MAT_WALL_DARK    = 2.0;
const float MAT_CEILING      = 3.0;
const float MAT_SOFTBOX_FRM  = 4.0;
const float MAT_SOFTBOX_LIT  = 5.0;
const float MAT_PLINTH       = 6.0;
const float MAT_TITANIUM     = 7.0;
const float MAT_MERCURY      = 8.0;
const float MAT_FERRO        = 9.0;
const float MAT_OBSIDIAN_BED = 10.0;
const float MAT_OBSIDIAN_SHD = 11.0;
const float MAT_LAVA         = 12.0;
const float MAT_DROP_CHROME  = 13.0;
const float MAT_DROP_PRISM   = 14.0;
const float MAT_DROP_LOCK    = 15.0;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float sdLiquidBridge(vec3 p, vec3 a, vec3 b, float rMid, float rEnd) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  float pinch = 4.0 * h * (1.0 - h);
  float r = mix(rEnd, rMid, pinch);
  return length(pa - ba * h) - r;
}

float sdObsidianBlade(vec3 p, vec3 origin, vec3 dir, float h, float rBase, float twist) {
  vec3 q0 = p - origin;
  vec3 up = normalize(dir);
  vec3 ref = abs(up.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 side = normalize(cross(ref, up));
  vec3 fwd = cross(up, side);
  vec3 q = vec3(dot(q0, side), dot(q0, up), dot(q0, fwd));
  q.xz = rot2(twist) * q.xz;
  float t = clamp(q.y / h, 0.0, 1.0);
  float taper = max(0.002, 1.0 - pow(t, 1.15));
  float dFacet = max(abs(q.x) * 0.92 + abs(q.z) * 1.28, abs(q.z) * 1.65) - rBase * taper;
  float dCap = max(-q.y, q.y - h);
  return max(dFacet * 0.62, dCap);
}

float spikeCone(vec2 dPos, float radius, float height) {
  float d = length(dPos);
  float u = clamp(1.0 - d / radius, 0.0, 1.0);
  return height * pow(u, 1.72);
}

float ferroSpikeHeight(vec2 lp, float r, float intensity, float t) {
  if (intensity < 0.015) return 0.0;
  float crownR = BASIN_R * 0.72;
  if (r > crownR + 0.14) return 0.0;

  float domeMask = smoothstep(crownR, 0.04, r);
  float baseDome = 0.072 * domeMask * domeMask * min(intensity, 1.35);
  float breathe = 1.0 + 0.05 * sin(t * 2.2 + r * 5.0);
  float a = atan(lp.y, lp.x);

  // Tightly packed sculptural 37-spike Rosensweig ferrofluid crown (1 + 6 + 12 + 18)
  float s0 = spikeCone(lp, 0.175, 0.39);

  float sec1 = TAU / 6.0;
  float a1 = mod(a + sec1 * 0.5 + 0.20, sec1) - sec1 * 0.5;
  vec2 p1 = vec2(cos(a1), sin(a1)) * r - vec2(0.195, 0.0);
  float s1 = spikeCone(p1, 0.165, 0.35 * (1.0 + 0.05 * sin(t * 2.6 + a * 3.0)));

  float sec2 = TAU / 12.0;
  float a2 = mod(a + sec2 * 0.5 + 0.46, sec2) - sec2 * 0.5;
  vec2 p2 = vec2(cos(a2), sin(a2)) * r - vec2(0.365, 0.0);
  float s2 = spikeCone(p2, 0.142, 0.275 * (1.0 + 0.06 * cos(t * 2.9 - a * 4.0)));

  float sec3 = TAU / 18.0;
  float a3 = mod(a + sec3 * 0.5 + 0.12, sec3) - sec3 * 0.5;
  vec2 p3 = vec2(cos(a3), sin(a3)) * r - vec2(0.525, 0.0);
  float s3 = spikeCone(p3, 0.115, 0.175);

  float m01 = max(s0, s1) + 0.020 * exp(-abs(s0 - s1) * 16.0);
  float m23 = max(s2, s3) + 0.018 * exp(-abs(s2 - s3) * 16.0);
  float crown = (max(m01, m23) + 0.016 * exp(-abs(m01 - m23) * 16.0)) * breathe * intensity;

  return baseDome + crown * smoothstep(crownR + 0.04, crownR - 0.12, r);
}

// Rich iridescent soap-bubble / oil-slick sheen (cyan crown, warm peach-gold cheek, soft violet rim)
vec3 prismIridescence(vec3 n, float NdotV, float disp) {
  float viewAngle = 1.0 - NdotV;
  float orient = dot(n, normalize(vec3(0.55, 0.48, 0.35))) * 0.5 + 0.5;
  float phase = viewAngle * 1.35 + orient * 0.85;

  vec3 cCyan  = vec3(0.45, 0.92, 1.08);
  vec3 cGold  = vec3(1.22, 0.92, 0.52);
  vec3 cRose  = vec3(1.08, 0.62, 0.92);
  vec3 cPearl = vec3(0.98, 0.99, 1.02);

  vec3 col = mix(cCyan, cGold, smoothstep(0.25, 0.68, orient));
  col = mix(col, cRose, smoothstep(0.55, 0.96, viewAngle));
  col = mix(cPearl, col, smoothstep(0.08, 0.65, viewAngle + 0.25));
  return mix(vec3(1.0), col, clamp(0.82 * disp, 0.0, 1.0));
}

// High-contrast studio HDRI environment (crisp dark/light separation for liquid chrome!)
vec3 evalStudioEnv(vec3 rd, vec3 p) {
  float split = smoothstep(-0.24, 0.24, rd.x);
  vec3 leftSide  = vec3(0.76, 0.78, 0.81) * mix(0.42, 1.10, smoothstep(-0.32, 0.72, rd.y));
  vec3 rightSide = vec3(0.052, 0.056, 0.066) * mix(0.45, 1.20, smoothstep(-0.32, 0.72, rd.y));
  vec3 col = mix(leftSide, rightSide, split);

  float floorMask = smoothstep(0.04, -0.25, rd.y);
  col = mix(col, vec3(0.075, 0.08, 0.092), floorMask * 0.82);

  // Subtle top studio ambient dome (kept low at 0.14 so ripples keep razor metallic contrast!)
  col += vec3(0.14, 0.15, 0.17) * smoothstep(0.15, 0.88, rd.y);

  // Crisp studio softbox reflections overhead
  if (rd.y > 0.02) {
    float tCeil = max(0.2, (2.78 - p.y) / rd.y);
    vec2 cp = p.xz + rd.xz * tCeil;
    vec2 sL = rot2(-0.42) * (cp - vec2(-1.68, -1.70));
    float bL = smoothstep(0.10, 0.0, max(abs(sL.x) - 1.38, abs(sL.y) - 0.38));
    vec2 sR = rot2( 0.42) * (cp - vec2( 1.68, -1.70));
    float bR = smoothstep(0.10, 0.0, max(abs(sR.x) - 1.38, abs(sR.y) - 0.38));
    vec2 sF = cp - vec2(-0.55, 1.05);
    float bF = smoothstep(0.42, 0.0, max(abs(sF.x) - 1.55, abs(sF.y) - 0.65));
    col += vec3(2.35, 2.40, 2.48) * (bL + bR * 0.94) + vec3(0.88, 0.92, 0.98) * bF;
  }

  return col;
}

vec2 opU(vec2 a, vec2 b) {
  return (a.x < b.x) ? a : b;
}

vec2 mapScene(vec3 p) {
  vec2 res = vec2(1e5, 0.0);

  // --- 1. STUDIO CORNER WALLS + CEILING + TILTED DUAL-CHEVRON GLOWING SOFTBOXES ---
  vec3 rp = p - vec3(0.0, 0.0, -4.15);
  float dLeftWall  = ( rp.x * 0.48 + rp.z * 0.877);
  float dRightWall = (-rp.x * 0.48 + rp.z * 0.877);
  res = opU(res, vec2(dLeftWall,  MAT_WALL_LIGHT));
  res = opU(res, vec2(dRightWall, MAT_WALL_DARK));

  // Studio ceiling at y = 2.90
  float dCeil = 2.90 - p.y;
  res = opU(res, vec2(dCeil, MAT_CEILING));

  // Left ceiling softbox — rot2(-0.32) tilts the luminous -Y diffuser panel TOWARD the camera (+Z)!
  vec3 sbLp = p - vec3(-1.66, 2.84, -1.72);
  sbLp.xz = rot2(-0.36) * sbLp.xz;
  sbLp.yz = rot2(-0.34) * sbLp.yz;
  float sbLFrame = sdBox(sbLp, vec3(1.38, 0.085, 0.44));
  float sbLLit   = sdBox(sbLp - vec3(0.0, -0.075, 0.02), vec3(1.30, 0.032, 0.38));
  res = opU(res, vec2(sbLFrame, MAT_SOFTBOX_FRM));
  res = opU(res, vec2(sbLLit,   MAT_SOFTBOX_LIT));

  // Right ceiling softbox — mirrored luminous white chevron with crisp center corner gap!
  vec3 sbRp = p - vec3(1.66, 2.84, -1.72);
  sbRp.xz = rot2( 0.36) * sbRp.xz;
  sbRp.yz = rot2(-0.34) * sbRp.yz;
  float sbRFrame = sdBox(sbRp, vec3(1.38, 0.085, 0.44));
  float sbRLit   = sdBox(sbRp - vec3(0.0, -0.075, 0.02), vec3(1.30, 0.032, 0.38));
  res = opU(res, vec2(sbRFrame, MAT_SOFTBOX_FRM));
  res = opU(res, vec2(sbRLit,   MAT_SOFTBOX_LIT));

  // --- 2. 45°-ROTATED DIAMOND MONOLITH SLATE PLINTH ---
  vec3 dp = p;
  dp.xz = rot2(PI * 0.25) * dp.xz;
  float plinth = sdBox(dp - vec3(0.0, -1.52, 0.0), vec3(2.28, 1.50, 2.28)) - 0.022;

  for (int i = 0; i < 4; i++) {
    vec2 lp = p.xz - BASIN_POS[i];
    float r = length(lp);
    float cyl = max(r - (BASIN_R - 0.015), -(p.y + 0.19));
    plinth = max(plinth, -cyl);
  }
  res = opU(res, vec2(plinth, MAT_PLINTH));

  // --- 3. 4 MACHINED TITANIUM BASINS & LIVE FLUID CONTENTS ---
  float shock = uParams.z;
  for (int i = 0; i < 4; i++) {
    vec2 lp = p.xz - BASIN_POS[i];
    float r = length(lp);

    if (r < BASIN_R + 0.22 && p.y < 1.15 && p.y > -0.35) {
      vec2 lipQ = vec2(abs(r - (BASIN_R + 0.026)) - 0.048, p.y - 0.010);
      float outerLip = length(max(lipQ, 0.0)) + min(max(lipQ.x, lipQ.y), 0.0) - 0.014;
      float innerWall = max(abs(r - (BASIN_R - 0.032)) - 0.025, max(p.y - 0.008, -(p.y + 0.14)));
      res = opU(res, vec2(min(outerLip, innerWall), MAT_TITANIUM));

      vec4 st = uPoolState[i];
      float spikeInt  = st.x;
      float faultInt  = st.y;
      float rippleAmp = st.z;

      float sw = 0.0;
      if (shock > 0.001 && shock < 2.6) {
        float waveR = shock * 1.9;
        sw = sin((r - waveR) * 20.0) * exp(-abs(r - waveR) * 4.5) * exp(-shock * 1.15) * 0.032;
      }

      // Bold, photographic concentric mercury capillary waves (Pool 0 & Pool 3)
      float ripFreq = (i == 0) ? 24.0 : 20.0;
      float ripFade = smoothstep(BASIN_R - 0.02, 0.07, r) * smoothstep(0.0, 0.06, r);
      float rip = sin(r * ripFreq - uTime * 2.0 + float(i) * 1.3) * 0.0145 * rippleAmp * ripFade;
      rip += sin(r * 11.0 - uTime * 1.3) * 0.0065 * rippleAmp * smoothstep(BASIN_R, 0.10, r);

      // Pool 1 (Active): 37-spike sculptural black-chrome ferrofluid crown + mirror ripple moat
      float fh = ferroSpikeHeight(lp, r, spikeInt, uTime);
      float outerWave = 0.0;
      if (spikeInt > 0.25) {
        float ang = atan(lp.y, lp.x);
        float moat = smoothstep(0.44, 0.72, r) * smoothstep(BASIN_R - 0.02, 0.68, r);
        outerWave = (sin(ang * 12.0 + r * 14.0 + uTime * 1.5) * 0.015 + sin(r * 26.0 - uTime * 1.9) * 0.010) * moat;
      }

      // Pool 2 (Fault): Jet-black fractured obsidian plates with razor-sharp molten volcanic X-fissure
      float crustBump = 0.0;
      float inLavaCrack = 0.0;
      if (faultInt > 0.15) {
        float jitterA = (vnoise(lp * 7.5) - 0.5) * 0.075;
        float jitterB = (vnoise(lp * 9.2 + 4.3) - 0.5) * 0.07;
        float crackA = abs(lp.x * 0.74 + lp.y * 0.67 + jitterA);
        float crackB = abs(lp.x * 0.42 - lp.y * 0.91 + jitterB);
        float fissure = min(crackA, crackB);
        inLavaCrack = smoothstep(0.054, 0.014, fissure) * smoothstep(0.54, 0.10, r) * faultInt;
        float roughPlate = (fbm(lp * 8.0) - 0.45) * 0.072 * smoothstep(0.75, 0.20, r);
        crustBump = roughPlate - inLavaCrack * 0.055;
      }

      float liqY = -0.075 + rip + sw + fh + outerWave + crustBump;
      float stepK = (spikeInt > 0.25 && r < 0.74) ? 0.34 : 0.60;
      float dLiq = max(p.y - liqY, r - (BASIN_R - 0.032)) * stepK;

      float liqMat = MAT_MERCURY;
      if (faultInt > 0.25 && r < 0.72) {
        liqMat = (inLavaCrack > 0.45) ? MAT_LAVA : MAT_OBSIDIAN_BED;
      } else if (spikeInt > 0.25 && r < 0.66 && fh > 0.028) {
        liqMat = MAT_FERRO;
      }
      res = opU(res, vec2(dLiq, liqMat));

      // Pool 2 (Fault): 9 jagged jet-black smoked-obsidian crystal blades
      if (faultInt > 0.08) {
        float fS = min(faultInt, 1.15);
        vec3 sp = vec3(lp.x, p.y + 0.085, lp.y);
        float b1 = sdObsidianBlade(sp, vec3(-0.36, 0.0,  0.04), vec3(-0.46, 1.0,  0.10), 0.54 * fS, 0.13,  0.4);
        float b2 = sdObsidianBlade(sp, vec3( 0.34, 0.0, -0.08), vec3( 0.48, 1.0, -0.16), 0.60 * fS, 0.14, -0.6);
        float b3 = sdObsidianBlade(sp, vec3( 0.24, 0.0,  0.24), vec3( 0.38, 1.0,  0.34), 0.44 * fS, 0.11,  1.1);
        float b4 = sdObsidianBlade(sp, vec3(-0.24, 0.0, -0.24), vec3(-0.34, 1.0, -0.36), 0.44 * fS, 0.11, -1.2);
        float b5 = sdObsidianBlade(sp, vec3( 0.48, 0.0,  0.08), vec3( 0.64, 1.0,  0.14), 0.36 * fS, 0.095, 0.8);
        float b6 = sdObsidianBlade(sp, vec3(-0.46, 0.0,  0.20), vec3(-0.58, 1.0,  0.26), 0.34 * fS, 0.095,-0.3);
        float b7 = sdObsidianBlade(sp, vec3(-0.08, 0.0,  0.34), vec3(-0.14, 1.0,  0.48), 0.32 * fS, 0.09,  0.2);
        float b8 = sdObsidianBlade(sp, vec3( 0.08, 0.0, -0.34), vec3( 0.12, 1.0, -0.46), 0.38 * fS, 0.10, -0.9);
        float b9 = sdObsidianBlade(sp, vec3(-0.14, 0.0,  0.14), vec3(-0.22, 1.0,  0.20), 0.26 * fS, 0.08,  0.5);
        float blades = min(min(min(b1, b2), min(b3, b4)), min(min(b5, b6), min(min(b7, b8), b9)));
        res = opU(res, vec2(blades, MAT_OBSIDIAN_SHD));
      }
    }
  }

  // --- 4. 5 LEVITATING MERCURY DROPLETS & RAZOR-SLENDER CAPILLARY BRIDGES ---
  if (p.y > 0.18 && length(p.xz) < 3.0) {
    float tens = uParams.x;
    float kSphere = 0.105 * tens;
    float dDrop = 1e5;
    float bestMat = MAT_DROP_CHROME;
    float bestSingle = 1e5;

    for (int i = 0; i < 5; i++) {
      float di = length(p - uDrops[i].xyz) - uDrops[i].w;
      if (di < bestSingle) {
        bestSingle = di;
        if (uDropMeta[i].x > 0.35) bestMat = MAT_DROP_PRISM;
        else if (uDropMeta[i].y > 0.35) bestMat = MAT_DROP_LOCK;
        else bestMat = MAT_DROP_CHROME;
      }
      dDrop = smin(dDrop, di, kSphere);
    }

    float rMid = 0.012 * tens;
    float rEnd = 0.022 * tens;
    float b01 = sdLiquidBridge(p, uDrops[0].xyz, uDrops[1].xyz, rMid, rEnd);
    float b12 = sdLiquidBridge(p, uDrops[1].xyz, uDrops[2].xyz, rMid, rEnd);
    float b23 = sdLiquidBridge(p, uDrops[2].xyz, uDrops[3].xyz, rMid, rEnd);
    float b14 = sdLiquidBridge(p, uDrops[1].xyz, uDrops[4].xyz, rMid * 1.15, rEnd * 1.15);
    float b43 = sdLiquidBridge(p, uDrops[4].xyz, uDrops[3].xyz, rMid * 1.15, rEnd * 1.15);
    float bridges = min(min(b01, b12), min(min(b23, b14), b43));

    dDrop = smin(dDrop, bridges, 0.11 * tens);
    res = opU(res, vec2(dDrop, bestMat));
  }

  return res;
}

vec3 calcNormal(vec3 p) {
  const vec2 e = vec2(0.0018, -0.0018);
  return normalize(
    e.xyy * mapScene(p + e.xyy).x +
    e.yyx * mapScene(p + e.yyx).x +
    e.yxy * mapScene(p + e.yxy).x +
    e.xxx * mapScene(p + e.xxx).x
  );
}

float calcAO(vec3 p, vec3 n) {
  float occ = 0.0;
  float sca = 1.0;
  for (int i = 0; i < 4; i++) {
    float h = 0.025 + 0.095 * float(i);
    float d = mapScene(p + h * n).x;
    occ += (h - d) * sca;
    sca *= 0.70;
  }
  return clamp(1.0 - 2.25 * occ, 0.0, 1.0);
}

float softShadow(vec3 ro, vec3 rd, float mint, float maxt) {
  float res = 1.0;
  float t = mint;
  for (int i = 0; i < 24; i++) {
    float h = mapScene(ro + rd * t).x;
    res = min(res, 8.0 * h / t);
    t += clamp(h, 0.025, 0.30);
    if (res < 0.02 || t > maxt) break;
  }
  return clamp(res, 0.0, 1.0);
}

vec3 shadeHit(vec3 p, vec3 n, vec3 rd, float mat, bool doReflect) {
  vec3 v = -rd;
  float NdotV = max(dot(n, v), 0.001);
  float fresnel = pow(1.0 - NdotV, 4.0);

  vec3 lLeft  = normalize(vec3(-0.48, 0.84, 0.25));
  vec3 lRight = normalize(vec3( 0.52, 0.80, -0.22));
  float diffL = max(dot(n, lLeft), 0.0);
  float diffR = max(dot(n, lRight), 0.0);

  if (mat == MAT_SOFTBOX_LIT) {
    return vec3(2.45, 2.50, 2.58);
  }
  if (mat == MAT_SOFTBOX_FRM) {
    return vec3(0.075, 0.08, 0.09) * (0.45 + 0.55 * diffL);
  }

  // Left matte alabaster wall — drops smoothly into studio shadow below plinth height!
  if (mat == MAT_WALL_LIGHT) {
    float tex = (fbm(p.xy * 1.4) - 0.5) * 0.04;
    float floorDrop = smoothstep(-1.15, 0.15, p.y);
    float grad = mix(0.62, 1.04, smoothstep(-0.2, 2.6, p.y));
    float cornerAO = smoothstep(0.0, 0.65, abs(p.x));
    float topGlow = exp(-abs(p.y - 2.55) * 1.0) * 0.18;
    vec3 lit = vec3(0.60, 0.615, 0.638) * (grad + topGlow + tex) * (0.80 + 0.20 * cornerAO);
    return mix(vec3(0.035, 0.038, 0.044), lit, floorDrop);
  }

  // Right matte deep charcoal wall
  if (mat == MAT_WALL_DARK) {
    float tex = (fbm(p.xy * 1.5) - 0.5) * 0.012;
    float grad = mix(0.55, 1.15, smoothstep(-0.6, 2.6, p.y));
    float topGlow = exp(-abs(p.y - 2.55) * 0.9) * 0.068;
    return vec3(0.034, 0.037, 0.044) * grad + vec3(topGlow) + tex;
  }

  if (mat == MAT_CEILING) {
    float split = smoothstep(-0.18, 0.18, p.x);
    return mix(vec3(0.28, 0.29, 0.31), vec3(0.05, 0.055, 0.062), split);
  }

  float ao = calcAO(p, n);
  float sh = doReflect ? softShadow(p + n * 0.015, lLeft, 0.04, 4.2) : 1.0;

  vec3 rDir = reflect(rd, n);
  vec3 envRefl = evalStudioEnv(rDir, p);

  if (doReflect && (mat >= MAT_TITANIUM)) {
    float rt = 0.028;
    for (int i = 0; i < 28; i++) {
      vec3 rp = p + n * 0.014 + rDir * rt;
      vec2 rh = mapScene(rp);
      if (rh.x < 0.004) {
        vec3 bCol = envRefl;
        if (rh.y == MAT_SOFTBOX_LIT)      bCol = vec3(2.5, 2.55, 2.65);
        else if (rh.y == MAT_WALL_LIGHT)  bCol = vec3(0.64, 0.66, 0.69) * mix(0.62, 1.05, smoothstep(-0.4, 2.5, rp.y));
        else if (rh.y == MAT_WALL_DARK)   bCol = vec3(0.055, 0.06, 0.072) * mix(0.55, 1.15, smoothstep(-0.4, 2.5, rp.y));
        else if (rh.y == MAT_PLINTH)      bCol = vec3(0.075, 0.08, 0.092);
        else if (rh.y == MAT_LAVA)        bCol = vec3(2.6, 0.34, 0.12);
        else if (rh.y == MAT_TITANIUM)    bCol = vec3(0.52, 0.55, 0.59);
        else if (rh.y == MAT_FERRO || rh.y == MAT_OBSIDIAN_BED || rh.y == MAT_OBSIDIAN_SHD) bCol = vec3(0.045, 0.05, 0.062);
        else {
          vec3 rn = calcNormal(rp);
          bCol = evalStudioEnv(reflect(rDir, rn), rp) * 0.88;
        }
        float blendW = (mat == MAT_MERCURY) ? 0.56 : 0.72;
        envRefl = mix(envRefl, bCol, blendW);
        break;
      }
      rt += rh.x;
      if (rt > 7.5) break;
    }
  }

  // Monolithic matte dark concrete-slate plinth
  if (mat == MAT_PLINTH) {
    float micro = (fbm(p.xz * 7.5) - 0.5) * 0.026;
    vec3 base = vec3(0.088, 0.092, 0.102) + micro;
    float sideShade = mix(0.36, 1.0, smoothstep(0.3, 0.85, n.y));
    float sideBounce = (1.0 - smoothstep(0.3, 0.85, n.y)) * smoothstep(0.2, -0.8, n.x) * 0.028;
    vec3 col = base * sideShade * (0.24 + 0.64 * diffL * sh + 0.32 * diffR) * ao + vec3(sideBounce);
    col += envRefl * (0.04 + 0.12 * fresnel) * ao;
    return col;
  }

  // Precision machined brushed-titanium basin bezel
  if (mat == MAT_TITANIUM) {
    vec3 base = vec3(0.52, 0.55, 0.59);
    float specL = pow(max(dot(reflect(-lLeft, n), v), 0.0), 48.0);
    float specR = pow(max(dot(reflect(-lRight, n), v), 0.0), 36.0);
    vec3 col = base * (0.18 + 0.42 * diffL * sh + 0.28 * diffR) * ao;
    col = mix(col, envRefl * vec3(0.84, 0.87, 0.91), 0.58 + 0.34 * fresnel);
    col += vec3(0.96, 0.98, 1.0) * (specL * 0.65 + specR * 0.40);
    return col;
  }

  // High-contrast photographic liquid silver mercury ripples
  if (mat == MAT_MERCURY) {
    vec3 col = envRefl * vec3(0.86, 0.89, 0.93);
    float specL = pow(max(dot(reflect(-lLeft, n), v), 0.0), 110.0);
    float specR = pow(max(dot(reflect(-lRight, n), v), 0.0), 85.0);
    col += vec3(1.15) * (specL * 0.58 + specR * 0.40);
    return col * (0.72 + 0.28 * ao);
  }

  // Gleaming black-chrome Rosensweig Ferrofluid spikes
  if (mat == MAT_FERRO) {
    vec3 darkCore = vec3(0.015, 0.017, 0.022);
    vec3 col = mix(darkCore, envRefl * vec3(0.96, 0.99, 1.03), 0.36 + 0.62 * fresnel);
    float specL = pow(max(dot(reflect(-lLeft, n), v), 0.0), 92.0);
    float specR = pow(max(dot(reflect(-lRight, n), v), 0.0), 72.0);
    col += vec3(1.60, 1.65, 1.72) * (specL * 1.18 + specR * 0.74);
    return col * (0.50 + 0.50 * ao);
  }

  // Pitch-black fractured volcanic obsidian crust floor inside Pool 03
  if (mat == MAT_OBSIDIAN_BED) {
    vec3 col = mix(vec3(0.010, 0.011, 0.014), envRefl * vec3(0.46, 0.48, 0.52), 0.28 + 0.50 * fresnel);
    vec2 lp = p.xz - BASIN_POS[2];
    float nearCrack = exp(-length(lp) * 4.5);
    col += vec3(0.65, 0.08, 0.04) * nearCrack * (0.20 + 0.80 * fresnel);
    float spec = pow(max(dot(reflect(-lLeft, n), v), 0.0), 95.0);
    col += vec3(0.95, 0.97, 1.0) * spec * 0.62;
    return col * (0.55 + 0.45 * ao);
  }

  // Jet-black mirrored volcanic obsidian shards with whisper-thin ruby base translucency
  if (mat == MAT_OBSIDIAN_SHD) {
    vec3 col = mix(vec3(0.010, 0.009, 0.012), envRefl * vec3(0.55, 0.53, 0.56), 0.24 + 0.58 * fresnel);
    float rubyEdge = smoothstep(0.28, -0.05, p.y) * pow(1.0 - NdotV, 2.0);
    col += vec3(1.50, 0.14, 0.09) * rubyEdge * 0.42;
    float spec = pow(max(dot(reflect(-lLeft, n), v), 0.0), 130.0);
    col += vec3(1.0, 0.94, 0.94) * spec * 0.95;
    return col * (0.58 + 0.42 * ao);
  }

  if (mat == MAT_LAVA) {
    float pulse = 0.86 + 0.14 * sin(uTime * 4.5 + length(p.xz) * 14.0);
    return vec3(2.9, 0.34, 0.10) * pulse;
  }

  // Levitating liquid mercury droplets & slender capillary bridges
  vec3 col = envRefl * vec3(0.92, 0.95, 0.99);
  if (mat == MAT_DROP_PRISM) {
    // Rich cyan/champagne-gold/rose iridescence over glossy liquid chrome (preserves bright & dark studio contrast!)
    float disp = uParams.y;
    vec3 irid = prismIridescence(n, NdotV, disp);
    vec3 liftedChrome = col * 1.14 + vec3(0.05, 0.06, 0.07) * (0.3 + 0.7 * diffL);
    col = mix(col, liftedChrome * irid + irid * 0.24 * fresnel, clamp(0.88 * disp, 0.0, 0.96));
  } else if (mat == MAT_DROP_LOCK) {
    float laserPulse = 0.72 + 0.28 * sin(uTime * 6.0);
    col += vec3(1.35, 0.14, 0.20) * pow(1.0 - NdotV, 3.0) * laserPulse * 0.58;
    col = mix(col, col * vec3(1.05, 0.91, 0.93), 0.16);
  }
  float specL = pow(max(dot(reflect(-lLeft, n), v), 0.0), 150.0);
  float specR = pow(max(dot(reflect(-lRight, n), v), 0.0), 110.0);
  col += vec3(1.35) * (specL * 0.95 + specR * 0.55);
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;

  vec3 fw = normalize(uCamTarget - uCamPos);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  vec3 rd = normalize(fw * uFov + rt * uv.x + up * uv.y);

  float t = 0.0;
  float hitMat = -1.0;
  for (int i = 0; i < 110; i++) {
    vec3 p = uCamPos + rd * t;
    vec2 h = mapScene(p);
    if (h.x < 0.0018) {
      hitMat = h.y;
      break;
    }
    t += h.x;
    if (t > 26.0) break;
  }

  vec3 col = evalStudioEnv(rd, uCamPos);
  if (hitMat > 0.0) {
    vec3 p = uCamPos + rd * t;
    vec3 n = calcNormal(p);
    col = shadeHit(p, n, rd, hitMat, true);
  }

  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));

  float vig = 1.0 - dot(uv * 0.36, uv * 0.36);
  col *= clamp(vig, 0.84, 1.0);

  fragColor = vec4(col, 1.0);
}
`;
