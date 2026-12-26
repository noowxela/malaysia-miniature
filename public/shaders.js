// GLSL for the miniatures. All positions are metres; x east, y north, z up; the origin is the middle of the plate.
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D; precision highp sampler2DShadow;
uniform float uR, uStep, uTop;   // radius of the plate, stored steps per metre, top of the sky volume
#define R0 uR
const float PI = 3.14159265;
`;

// Light shared by everything that is drawn: one sun with a shadow map, a sky whose reach was measured offline, a little bounce.
const LIGHT = `
uniform vec3 uEye, uFwd, uSun, uSunC, uSkyUp, uSkySide, uBounce;
uniform mat4 uSM; uniform float uTexel;
uniform sampler2DShadow uShadow; uniform sampler3D uSky; uniform sampler2D uSkyG, uSkyR;
uniform vec4 uWave;              // centre x, y, radius of the colour that spreads, 1 = spreading white
float toLin1(float c){ return c <= .04045 ? c / 12.92 : pow((c + .055) / 1.055, 2.4); }
vec3 toLin(vec3 c){ return vec3(toLin1(c.r), toLin1(c.g), toLin1(c.b)); }
float hash(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(vec3(i, 1.)), hash(vec3(i + vec2(1, 0), 1.)), f.x), mix(hash(vec3(i + vec2(0, 1), 1.)), hash(vec3(i + 1., 1.)), f.x), f.y); }
float coloured(vec2 p){ float t = smoothstep(-70., 70., uWave.z - length(p - uWave.xy) + 50. * (noise(p * .02) - .5)); return mix(t, 1. - t, uWave.w); }
float sunlit(vec3 p, vec3 n){
  vec3 q = (uSM * vec4(p + n * .8 + uSun * .5, 1.)).xyz * .5 + .5;
  q.z = min(q.z - .00025, .9999);        // depth may be stored as float, which is not clamped
  float s = 0.;
  for (int i = 0; i < 4; i++) { vec2 o = vec2(float(i & 1) - .5, float(i >> 1) - .5); s += texture(uShadow, vec3(q.xy + o * uTexel * 1.3, q.z)); }
  return s * .25;
}
vec4 skyAt(vec3 p){ float k = pow(clamp(p.z / uTop, 0., 1.), 1. / 2.2); return texture(uSky, vec3((p.xy + R0) / (2. * R0), (k * 7. + .5) / 8.)) * 1.02; }
float skyWall(vec3 p, vec3 n){ vec4 s = skyAt(p + n * 5.); vec4 w = vec4(max(n.x, 0.), max(n.y, 0.), max(-n.x, 0.), max(-n.y, 0.)); w *= w; return dot(w, s) / max(dot(w, vec4(1)), 1e-3); }
float skyTop(vec3 p){ vec2 q = (p.xy + R0) / (2. * R0); return p.z < 1.6 ? texture(uSkyG, q).r : texture(uSkyR, q).r; }
vec3 ambient(vec3 p, vec3 n){
  float up = clamp(n.z, 0., 1.); vec3 c = vec3(0);
  if (up < .98) { float w = skyWall(p, normalize(vec3(n.xy, 0.) + 1e-5)); c += (1. - up) * (.5 * uSkySide * w + uBounce * (.35 + .65 * w)); }
  if (up > .02) c += up * uSkyUp * skyTop(p);
  return n.z < -.5 ? uBounce * .8 : c;
}
vec3 env(vec3 r, float open){
  vec3 sky = r.z < .24 ? mix(uSkySide * 1.28, uSkySide, max(r.z, 0.) / .24) : mix(uSkySide, uSkyUp * .72, (r.z - .24) / .76);
  return mix(vec3(.23, .22, .205), mix(vec3(.27), sky, open), smoothstep(-.10, .10, r.z));
}
vec3 faceOf(vec3 p, vec3 V){ vec3 n = cross(dFdx(p), dFdy(p)); float l = dot(n, n); if (!(l > 0.)) return V; n /= sqrt(l); return dot(n, V) < 0. ? -n : n; }  // normal of the face; V where a sliver has none
float ggx(float nh, float a){ float a2 = a * a, d = nh * nh * (a2 - 1.) + 1.; return a2 / (PI * d * d); }
`;

export const CITY_V = HEAD + `
layout(location=0) in vec2 aXY; layout(location=1) in vec3 aZUV; layout(location=2) in vec4 aA; layout(location=3) in vec4 aB; layout(location=4) in vec4 aC; layout(location=5) in float aM;
uniform mat4 uVP;
out vec3 vP; out vec2 vUV; flat out vec4 vA, vB, vC; flat out int vM;
void main(){ vP = vec3(aXY / uStep, aZUV.x / 120. - 60.); vUV = aZUV.yz / 256.; vA = aA; vB = aB; vC = aC; vM = int(aM + .5); gl_Position = uVP * vec4(vP, 1.); }`;

export const CITY_F = HEAD + LIGHT + `
in vec3 vP; in vec2 vUV; flat in vec4 vA, vB, vC; flat in int vM;
uniform sampler2D uGround;
out vec4 o;
// share of the pixel covered by windows of width w in a row of unit bays: stays calm at any distance
float bays(float x, float w, float c, float f){ f = max(f, 1e-4); x += .5 - c; float a = x - f * .5, b = x + f * .5, l = .5 - w * .5;
  float A = floor(a) * w + clamp(fract(a) - l, 0., w), B = floor(b) * w + clamp(fract(b) - l, 0., w); return clamp((B - A) / f, 0., 1.); }
void main(){
  vec3 V = normalize(uEye - vP), n = faceOf(vP, V);
  vec2 fw = fwidth(vUV);
  float t = coloured(vP.xy), w = 0., F0 = .03, rough = .7;
  vec3 alb = toLin(vA.rgb), white = vec3(.50, .50, .505);
  vec4 gt = texture(uGround, vec2((vP.x + R0) / (2. * R0), .5 - vP.y / (2. * R0)));
  if (vM == 3) { alb = gt.rgb; white = vec3(.445, .45, .46); }
  else if (vM == 2) { white = vec3(.20, .37, .50); F0 = .035; rough = .1; n = normalize(n + .035 * vec3(noise(vP.xy * .35) - .5, noise(vP.yx * .33 + 9.) - .5, 0.)); }
  else if (vM == 4) { white = alb; if (abs(n.z) < .5) n = vec3(normalize(vP.xy), 0.); }
  else if (vM == 1) { F0 = .13; rough = .36; }
  else if (vA.a > .01) {
    float nf = floor(vC.x * 255. + .5), bl = floor(vC.y * 255. + .5), glo_ = vC.z, sd = vC.w, far = smoothstep(.25, .8, max(fw.x, fw.y));
    vec2 id = floor(vUV);
    w = bays(vUV.x, vA.a, .5, fw.x) * bays(vUV.y, vB.a, .53, fw.y) * clamp((nf - vUV.y) / max(fw.y, 1e-3) + .5, 0., 1.);
    if (bl > .5) w *= mix(step(.5, mod(id.x, bl)), 1. - 1. / bl, far);
    float r1 = hash(vec3(id, sd * 97.)), r2 = hash(vec3(id.yx, sd * 53. + 7.)), am = (.52 - .34 * glo_) * (1. - far);
    float patchy = max(.35, 1. + glo_ * 1.3 * (noise(vec2(vUV.x * .10 + sd * 40., vUV.y * .055)) - .5));
    vec3 pane = toLin(vB.rgb) * (1. + am * (r1 - .5)) * patchy;
    if (glo_ < .55 && r2 < .13) pane = mix(pane, vec3(.55, .53, .47), .55 * (1. - far));
    alb *= .94 + .10 * noise(vP.xy * .07 + vP.z * .05);
    w *= t; alb = mix(alb, pane, w);
    float ior = 1.42 + w * (.12 + .62 * glo_); F0 = pow((ior - 1.) / (ior + 1.), 2.); rough = mix(.7, .2, w);
    n = normalize(n + w * (1. - far) * .03 * (vec3(r1, r2, fract(r1 * 7.3)) - .5));
  } else alb *= .95 + .09 * noise(vP.xy * .07 + 3.);
  if (vM != 4) { alb = mix(white, alb, t); if (vM != 2) F0 = mix(.03, F0, t); }
  float ndl = max(dot(n, uSun), 0.), sh = ndl > 0. ? sunlit(vP, n) : 0.;
  vec3 c = alb * (uSunC * ndl * sh + ambient(vP, n));
  vec3 H = normalize(V + uSun), rf = reflect(-V, n);
  float fr = F0 + (1. - F0) * pow(1. - max(dot(n, V), 0.), 5.) * (rough < .5 ? 1. : .15);
  if (rough < .5) { c = c * (1. - fr) + env(rf, vM == 2 ? skyTop(vP) : skyWall(vP, n)) * fr; }
  c += uSunC * PI * sh * ndl * min(ggx(max(dot(n, H), 0.), rough * rough + .02) * (F0 + (1. - F0) * pow(1. - max(dot(V, H), 0.), 5.)) * .25, 3.);
  o = vec4(c.r >= 0. ? min(c, 60.) : vec3(.2), dot(vP - uEye, uFwd));
}`;

export const TREE_V = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec4 aN;            // unit crown, normal, shade
layout(location=2) in vec2 iXY; layout(location=3) in vec4 iS; layout(location=4) in vec2 iC;  // height, radius, r, g | b, turn
uniform mat4 uVP;
out vec3 vP, vN, vC; out float vO;
void main(){ float h = iS.x * 255. / 8., r = iS.y * 255. / 32., a = iC.y * 6.2832; mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
  vP = vec3(m * aP.xy * r + iXY / uStep, aP.z * h); vN = vec3(m * aN.xy / r, aN.z / h); vC = vec3(iS.zw, iC.x); vO = aN.w; gl_Position = uVP * vec4(vP, 1.); }`;

export const TREE_F = HEAD + LIGHT + `
in vec3 vP, vN, vC; in float vO; out vec4 o;
void main(){ vec3 n = normalize(vN); float t = coloured(vP.xy);
  vec3 alb = mix(vec3(.47, .48, .48), toLin(vC) * 1.08, t) * vO;
  float d = dot(n, uSun), sh = sunlit(vP + n * .6, n); vec4 s = skyAt(vP + vec3(0, 0, 3.)); float open = dot(s, vec4(.25));
  vec3 c = alb * (uSunC * max((d + .22) / 1.22, 0.) * sh + uSkyUp * open * (.42 + .58 * max(n.z, 0.)) + uBounce * .5);
  o = vec4(c, dot(vP - uEye, uFwd)); }`;

export const CAR_V = HEAD + `
layout(location=0) in vec4 aP;                                           // unit box, w = 0 body 1 cabin
layout(location=2) in vec2 iXY; layout(location=3) in float iA; layout(location=4) in vec2 iK; layout(location=5) in vec3 iC;  // z, kind | colour
uniform mat4 uVP;
out vec3 vP, vC; flat out float vG;
const vec4 BODY[6] = vec4[6](vec4(4.3, 1.76, .25, .80), vec4(4.5, 1.84, .3, .98), vec4(4.8, 1.86, .3, 1.15), vec4(11.6, 2.5, .35, 1.5), vec4(8.2, 2.4, .5, 3.1), vec4(19.2, 2.75, .5, 2.));
const vec4 CAB[6] = vec4[6](vec4(-1.6, .8, 1.5, 1.42), vec4(-2.05, .95, 1.62, 1.74), vec4(-2.3, 1.5, 1.74, 2.), vec4(-5.7, 5.7, 2.46, 3.1), vec4(2., 4., 2.2, 2.4), vec4(-9.6, 9.6, 2.74, 3.7));
void main(){ int k = int(iK.y + .5); vec4 b = BODY[k], c = CAB[k]; vec3 p;
  if (aP.w < .5) p = vec3(aP.x * b.x * .5, aP.y * b.y * .5, mix(b.z, b.w, aP.z)); else p = vec3(mix(c.x, c.y, aP.x * .5 + .5) * (1. - (k == 5 ? 0. : .10) * aP.z), aP.y * c.z * .5, mix(b.w - .02, c.w, aP.z));
  float a = iA / 65535. * 6.2831853; vP = vec3(mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xy + iXY / uStep, p.z + iK.x / 8. + .03);
  vC = iC; vG = (aP.w > .5 && k != 4) ? 1. : 0.; gl_Position = uVP * vec4(vP, 1.); }`;

export const CAR_F = HEAD + LIGHT + `
in vec3 vP, vC; flat in float vG; out vec4 o;
void main(){ vec3 V = normalize(uEye - vP), n = faceOf(vP, V); float t = coloured(vP.xy);
  bool glass = vG > .5 && n.z < .8; vec3 alb = mix(vec3(.5), glass ? vec3(.02, .024, .03) : toLin(vC), t);
  float d = max(dot(n, uSun), 0.), sh = sunlit(vP, n), fr = (.04 + .96 * pow(1. - max(dot(n, V), 0.), 5.)) * t;
  vec3 c = alb * (uSunC * d * sh + uSkyUp * .62 * max(n.z, 0.) + (1. - max(n.z, 0.)) * (uSkySide * .3 + uBounce)) * (1. - fr) + env(reflect(-V, n), .7) * fr;
  o = vec4(c, dot(vP - uEye, uFwd)); }`;

// The table under the plate
export const TABLE_V = HEAD + `
layout(location=0) in vec2 aP; uniform mat4 uVP; out vec3 vP;
void main(){ vP = vec3(aP * 9000., -52.); gl_Position = uVP * vec4(vP, 1.); }`;
export const TABLE_F = HEAD + LIGHT + `
in vec3 vP; uniform vec3 uTable, uBack; out vec4 o;
void main(){ float r = length(vP.xy), sh = sunlit(vP, vec3(0, 0, 1));
  float near = 1. - .55 * exp(-max(r - R0 - 26., 0.) / 70.) - .12 * exp(-max(r - R0 - 26., 0.) / 420.);
  vec3 c = uTable * mix(.60, 1., sh) * near;
  float z = dot(vP - uEye, uFwd); c = mix(c, uBack, smoothstep(R0 * 1.52, R0 * 6.08, r));
  o = vec4(c, z); }`;

export const DEPTH_F = HEAD + `void main(){}`;

export const QUAD_V = HEAD + `out vec2 q; void main(){ q = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(q * 2. - 1., 0., 1.); }`;
export const COPY_F = HEAD + `in vec2 q; uniform sampler2D uA; out vec4 o; void main(){ o = texture(uA, q); }`;

// Final picture: blur by distance from the plane of focus, mixed with the refined still frame, then the tone curve of the Blender picture
export const SHOW_F = HEAD + `
in vec2 q; out vec4 o;
uniform sampler2D uA, uB; uniform vec2 uPx; uniform float uMix, uK, uZf, uMax, uGrain; uniform vec3 uTone;
float coc(float z){ return min(uK * abs(1. / z - 1. / uZf), uMax); }
vec3 blur(){
  vec4 c = texture(uA, q); float cs = coc(c.a), tot = 1., rad = .9; vec3 sum = c.rgb;
  if (uK <= 0.) return c.rgb;
  float a = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  for (int i = 0; i < 64; i++) {
    if (rad > uMax) break;
    vec4 s = texture(uA, q + vec2(cos(a), sin(a)) * uPx * rad); float sz = coc(s.a);
    if (s.a > c.a) sz = clamp(sz, 0., cs * 2.);
    float m = smoothstep(rad - .7, rad + .7, sz); sum += mix(sum / tot, s.rgb, m); tot += 1.; a += 2.39996323; rad += uGrain / rad;
  }
  return sum / tot;
}
void main(){
  vec3 c = uMix < 1. ? blur() : vec3(0); if (uMix > 0.) c = mix(c, texture(uB, q).rgb, uMix);
  c = max(c * uTone.x, 0.); float L = dot(c, vec3(.2126, .7152, .0722)); c = max(L + (c - L) * uTone.y, 0.);
  c = mix(c, .62 + .38 * (1. - exp(-(c - .62) / .38)), step(.62, c));
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1. / 2.4)) - .055, step(.0031308, c));
  c = .5 + (c - .5) * uTone.z + (uTone.z - 1.) * .05;
  o = vec4(clamp(c, 0., 1.) + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255., 1.);
}`;
