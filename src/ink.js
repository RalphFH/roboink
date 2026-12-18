// Two colour attachments. RGB for the flat artwork, a separate lossless
// 16-bit region number (RG) for silhouettes, B for the stroke intensity.
// Region IDs deliberately ignore tessellation, lighting and texture edges.
import * as T from 'three'

const vertexShader = `
  out vec3 N;
  out vec3 P;
  out vec3 local;
  void main() {
    local = position;
    N = normalMatrix * normal;
    P = (modelMatrix * vec4(position, 1.)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.);
  }`

const fragmentShader = `
  in vec3 N;
  in vec3 P;
  in vec3 local;
  uniform bool football;
  uniform vec3 pigment;
  uniform vec3 code;
  uniform bool solid;
  uniform bool machined;
  uniform bool mat;
  uniform bool activeGoal;
  uniform vec2 goal;
  uniform float radius;
  layout(location=0) out vec4 paint;
  layout(location=1) out vec4 tag;

  void main() {
    vec3 n = normalize(N);
    float diffuse = max(0., dot(n, normalize(vec3(-.5,.8,.65))));
    vec3 c = pigment;
    if (solid) c = pigment * (.55 + .58 * diffuse) + .035;
    if (solid && machined) {
      float rim = pow(1. - clamp(abs(n.z),0.,1.), 3.);
      float edge = smoothstep(.25,.95,length(fwidth(n)));
      float glint = pow(max(0.,dot(n,normalize(vec3(-.4,.75,.62)))),15.);
      c = c * (.6 + .6 * diffuse) + vec3(.79,.87,1.) *
          (.17 * rim + .11 * edge + .13 * glint + .035);
    }
    if (football) {
      // Twelve dark panels move with the ball, including its physical spin.
      vec3 a=abs(normalize(local));
      vec3 d=a*.525731 + a.yzx*.850651;
      float edge=max(max(d.x,d.y),d.z);
      c=mix(c,vec3(.11,.095,.06),smoothstep(.945,.958,edge));
    }
    if (mat && P.z >= -.0001) {
      vec2 cell = fract(P.xy / .04 + .5) - .5;
      float gx = clamp(length(fwidth(P.xy)), .0001, .004);
      float d = length(cell) * .04;
      c += .16 * (1. - smoothstep(.0006,.0009+gx,d));
      if (activeGoal) {
        vec2 delta = P.xy - goal;
        float r = length(delta);
        float halo = 1. - smoothstep(radius-gx, radius+gx, r);
        float ring = 1. - smoothstep(.001, .001+gx, abs(r-radius));
        float crosshair = (1. - smoothstep(.001,.001+gx,min(abs(delta.x),abs(delta.y))))
                        * (1. - smoothstep(.014,.014+gx,r));
        c = mix(c, vec3(.37,.94,.75), .12 * halo + .86 * max(ring,crosshair));
      }
    }
    paint = vec4(c,1.);
    tag = vec4(code,1.);
  }`

function rgb(color) {
  return Array.isArray(color) ? new T.Vector3(...color)
    : new T.Vector3().fromArray(new T.Color(color).convertLinearToSRGB().toArray())
}

export function inkMaterial(style, key, shared) {
  if (key > 65535) throw new RangeError('Too many outline regions')
  const ink = rgb(style.ink), solid = rgb(style.solid ?? style.ink)
  const material = new T.ShaderMaterial({
    glslVersion: T.GLSL3, vertexShader, fragmentShader,
    uniforms: {
      ...shared, radius: {value:style.goalRadius ?? .078}, pigment: { value: ink.clone() },
      code: { value: new T.Vector3(key % 256 / 255, Math.floor(key / 256) / 255, style.stroke ?? 1) },
      football: {value:!!style.football}, mat: { value: !!style.mat }, machined: { value: !!style.machined },
    },
    side: T.DoubleSide,
  })
  material.userData.update = enabled => material.uniforms.pigment.value.copy(enabled ? solid : ink)
  return material
}

// The full-screen pass samples IDs in display pixels, so thickness is independent
// of camera zoom. Filtering the resulting strokes separately keeps IDs discrete.
const outline = `
  in vec2 uvScreen;
  uniform sampler2D colors;
  uniform sampler2D ids;
  uniform vec2 widthUV;
  uniform bool regions;
  uniform bool solid;
  out vec4 pixel;
  const vec2 taps[8] = vec2[8](
    vec2(1,0), vec2(0,1), vec2(-1,0), vec2(0,-1),
    vec2(.707,.707), vec2(.707,-.707), vec2(-.707,.707), vec2(-.707,-.707)
  );
  void main() {
    vec3 color = texture(colors, uvScreen).rgb;
    vec3 here = texture(ids, uvScreen).rgb;
    if (regions) {
      float id = dot(round(here.xy * 255.), vec2(1,256));
      vec3 hue = .58 + .35*cos(6.283185*(id*.618 + vec3(.0,.33,.66)));
      pixel = vec4(id > 0. ? hue : color, 1.);
      return;
    }
    if (!solid) {
      float weight = 0.;
      float brightness = 0.;
      for (int k = 0; k < 8; k++) {
        vec3 nearTag = texture(ids, uvScreen + widthUV * taps[k]).rgb;
        if (any(notEqual(here.xy, nearTag.xy))) {
          weight += 1.;
          brightness = max(brightness, max(here.z, nearTag.z));
        }
      }
      float stroke = smoothstep(.15,3.4,weight);
      color = mix(color, brightness * vec3(.97,.985,1.), stroke);
    }
    pixel = vec4(color,1.);
  }`

const filter = `
  in vec2 uvScreen;
  uniform sampler2D image;
  uniform vec2 offsetUV;
  out vec4 pixel;
  void main() {
    vec2 p = offsetUV, q = vec2(p.x,-p.y);
    pixel = (texture(image,uvScreen+p) + texture(image,uvScreen-p)
           + texture(image,uvScreen+q) + texture(image,uvScreen-q)) * .25;
  }`

function fullscreen(fragmentShader, uniforms) {
  return new T.Mesh(new T.PlaneGeometry(2,2), new T.ShaderMaterial({
    glslVersion: T.GLSL3, depthTest: false, depthWrite: false, uniforms, fragmentShader,
    vertexShader: `out vec2 uvScreen;
      void main(){uvScreen = uv; gl_Position = vec4(position.xy,0.,1.);}`,
  }))
}

export function createInkRenderer(canvas, lineWidth = 1.9) {
  const gl = new T.WebGLRenderer({ canvas, alpha: false, antialias: false })
  const source = new T.WebGLRenderTarget(1,1,{
    count: 2, minFilter: T.NearestFilter, magFilter: T.NearestFilter,
  })
  const drawing = new T.WebGLRenderTarget(1,1,{ depthBuffer: false })
  const solid = { value: false }, regions = { value: false }
  const shared = {
    solid, goal: {value: new T.Vector2()}, radius: {value: .078}, activeGoal: {value:false},
  }
  const widthUV = {value: new T.Vector2()}, offsetUV = {value: new T.Vector2()}
  const pass = fullscreen(outline, {
    colors: {value:source.textures[0]}, ids: {value:source.textures[1]},
    widthUV, regions, solid,
  })
  const final = fullscreen(filter, { image: {value:drawing.texture}, offsetUV })
  const screen = new T.OrthographicCamera(-1,1,1,-1,0,2)
  gl.setClearColor(0, 0)

  function resize(w,h) {
    // Bound framebuffer cost on retina monitors.
    const scale = Math.min(2.5, Math.sqrt(4e6 / (w*h)), 4096 / Math.max(w,h))
    const ratio = Math.min(scale, window.devicePixelRatio || 1)
    gl.setSize(Math.round(w*ratio), Math.round(h*ratio), false)
    source.setSize(Math.round(w*scale), Math.round(h*scale))
    drawing.setSize(source.width,source.height)
    widthUV.value.set(.5*lineWidth/w,.5*lineWidth/h)
    offsetUV.value.set(.31/w,.31/h)
  }
  function draw(scene, camera, goal) {
    shared.activeGoal.value = !!goal
    if (goal) shared.goal.value.fromArray(goal)
    gl.setRenderTarget(source)
    gl.render(scene, camera)
    gl.setRenderTarget(drawing)
    gl.render(pass,screen)
    gl.setRenderTarget(null)
    gl.render(final,screen)
  }
  function style(name, meshes) {
    regions.value = name === 'regions'
    solid.value = name === 'solid'
    for (const mesh of meshes) mesh.material.userData.update(solid.value)
  }
  function dispose() {
    source.dispose()
    drawing.dispose()
    for (const quad of [pass,final]) { quad.geometry.dispose(); quad.material.dispose() }
    gl.dispose()
  }
  return { resize, draw, style, shared, dispose }
}
