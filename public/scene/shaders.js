// GLSL of the three things drawn: water, sprites (islands, capsules, tethers, web) and motes.
const HEAD = '#version 300 es\nprecision highp float;\n';
const WORLD = 'uniform vec4 uView;\nvec4 project(vec2 w){ return vec4((w - uView.xy) * uView.zw, 0.0, 1.0); }\n';

export const WATER = [`${HEAD}in vec2 aPos; out vec2 vClip; void main(){ vClip = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }`, `${HEAD}
uniform sampler2D uAtlas; uniform vec4 uView, uRect; uniform vec2 uSize; uniform float uTime; in vec2 vClip; out vec4 color;
float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
void main(){
  vec2 w = vClip / uView.zw + uView.xy;
  vec2 uv = clamp(w / uSize, 0.0, 1.0);
  vec3 c = texture(uAtlas, uRect.xy + clamp(uv * uRect.zw, 0.5 / vec2(textureSize(uAtlas, 0)), uRect.zw - 0.5 / vec2(textureSize(uAtlas, 0)))).rgb;
  // past the concept's edges the water settles into a plain depth gradient, so there is no seam however far one goes
  float out_ = smoothstep(0.0, 260.0, length(max(max(-w, w - uSize), 0.0)));
  c = mix(c, mix(vec3(0.052, 0.145, 0.19), vec3(0.022, 0.066, 0.094), clamp(w.y / uSize.y, 0.0, 1.0)), out_);
  // shafts of light falling from above the middle of the scene
  vec2 d = w - vec2(uSize.x * 0.5, -220.0);
  float a = atan(d.x, d.y), far = smoothstep(820.0, 120.0, length(d));
  float rays = max(0.0, sin(a * 23.0 + uTime * 0.21) * sin(a * 41.0 - uTime * 0.13) + 0.15);
  c += vec3(0.05, 0.12, 0.14) * rays * far * far * smoothstep(0.75, 0.2, abs(a)) * (0.16 + 0.2 * step(0.001, uTime));
  c *= 1.0 - 0.22 * smoothstep(0.75, 1.35, length(vClip * vec2(0.85, 0.95)));
  color = vec4(c + (hash(gl_FragCoord.xy) - 0.5) * 0.012, 1.0);
}`];

export const SPRITE = [`${HEAD}${WORLD}
in vec2 aPos; uniform vec2 uCorner[4]; uniform vec4 uRect; out vec2 vUv, vLocal;
void main(){
  vec2 q = aPos * 0.5 + 0.5;
  vec2 w = mix(mix(uCorner[0], uCorner[1], q.x), mix(uCorner[2], uCorner[3], q.x), q.y);
  vUv = uRect.xy + q * uRect.zw; vLocal = q; gl_Position = project(w);
}`, `${HEAD}
uniform sampler2D uAtlas; uniform vec4 uRect, uAxis, uTint; uniform vec2 uBox;
uniform float uTime, uAnim, uSharp, uGlow, uAlpha, uPhase; uniform int uMode;
in vec2 vUv, vLocal; out vec4 color;
void main(){
  vec2 uv = vUv, texel = 1.0 / vec2(textureSize(uAtlas, 0));
  float inside = 0.0, along = 0.0;
  if (uMode == 1 || uMode == 2) {
    // position relative to the glass: along its axis and across it, in source pixels
    vec2 p = vLocal * uBox - uAxis.xy; vec2 dir = uAxis.zw; float len = length(dir); dir /= len;
    along = dot(p, dir) / len; float across = dot(p, vec2(-dir.y, dir.x)) / (len * 0.55);
    inside = smoothstep(1.0, 0.35, length(vec2(along * 0.75, across)));
    if (uMode == 1) {
      float beat = sin(uTime * 1.9 + uPhase);
      vec2 n = vec2(-dir.y, dir.x);
      vec2 off = n * sin(uTime * 2.3 + along * 6.0 + uPhase) * 1.7 * (0.4 + abs(along))
               + n * across * beat * 2.6 + dir * sin(uTime * 1.9 + uPhase + 1.4) * 1.5;
      uv += off / uBox * uRect.zw * inside * uAnim;
    }
  }
  if (uMode == 3) uv.x += sin(uv.y * 260.0 + uTime * 0.7) * 0.6 * texel.x * uAnim;
  vec4 c = texture(uAtlas, uv);
  if (uSharp > 0.0) {
    vec4 around = texture(uAtlas, uv + vec2(texel.x, 0)) + texture(uAtlas, uv - vec2(texel.x, 0)) + texture(uAtlas, uv + vec2(0, texel.y)) + texture(uAtlas, uv - vec2(0, texel.y));
    c.rgb = clamp(c.rgb + (c.rgb - around.rgb * 0.25) * uSharp, 0.0, c.a);
  }
  if (uTint.a > 0.0) {
    // only what is lit takes the new colour, so the water seen through the glass stays water
    float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    vec3 t = uTint.rgb, shifted = clamp(vec3(l) + (t - dot(t, vec3(0.299, 0.587, 0.114))) * (hi - lo) * 1.6, 0.0, 1.0);
    c.rgb = mix(c.rgb, shifted, uTint.a * smoothstep(0.16, 0.42, hi));
  }
  if (uMode == 1) c.rgb *= 1.0 + inside * sin(uTime * 1.9 + uPhase) * 0.22 * uAnim;
  if (uMode == 2) {
    float arc = sin(along * 31.0 + uTime * 17.0) * sin(along * 13.0 - uTime * 11.0);
    c.rgb *= 1.0 + inside * (arc * 0.35 + step(0.94, fract(sin(floor(uTime * 14.0)) * 91.7)) * 0.4) * uAnim;
  }
  c.rgb *= 1.0 + uGlow;
  color = c * uAlpha;
}`];

export const MOTE = [`${HEAD}${WORLD}
in vec2 aPos; in vec4 aColor; in float aSize; uniform float uScale; out vec4 vColor;
void main(){ vColor = aColor; gl_Position = project(aPos); gl_PointSize = max(1.5, aSize * uScale); }`,
`${HEAD}in vec4 vColor; out vec4 color;
void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); color = vec4(vColor.rgb * vColor.a * (a * a + smoothstep(0.35, 0.0, d)), 0.0); }`];
