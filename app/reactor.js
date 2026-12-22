// 6-state translucent 3D liquid-glass reactor (WebGL GLSL + Canvas 2D fallback).
const STATES = {
  idle: { hi: [0.486, 0.647, 0.733], deep: [0.086, 0.204, 0.278], speed: 0.45, glow: 0.38 },
  listening: { hi: [0.0, 0.898, 1.0], deep: [0.0, 0.353, 0.573], speed: 0.95, glow: 0.88 },
  thinking: { hi: [0.729, 0.514, 1.0], deep: [0.208, 0.129, 0.494], speed: 1.45, glow: 0.82 },
  speaking: { hi: [0.224, 0.749, 1.0], deep: [0.0, 0.345, 0.722], speed: 1.15, glow: 0.9 },
  executing: { hi: [0.325, 1.0, 0.718], deep: [0.0, 0.416, 0.325], speed: 1.35, glow: 0.86 },
  error: { hi: [1.0, 0.392, 0.486], deep: [0.427, 0.082, 0.176], speed: 0.65, glow: 0.72 },
};

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
varying vec2 v_uv;
uniform float u_time;
uniform float u_audio;
uniform float u_glow;
uniform vec3 u_hi;
uniform vec3 u_deep;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  vec2 p = v_uv / 0.86;
  float r2 = dot(p, p);
  float r = sqrt(r2);

  // Outer soft halo
  float halo = exp(-max(0.0, r - 0.96) * 6.5) * 0.42 * u_glow;
  if (r > 1.0) {
    float edgeFade = smoothstep(1.16, 0.98, r);
    gl_FragColor = vec4(u_hi * halo * edgeFade, halo * edgeFade);
    return;
  }

  float nz = sqrt(max(0.0, 1.0 - r2));
  vec3 N = normalize(vec3(p, nz));

  // Glass shell base & internal scattering
  float fresnel = pow(1.0 - N.z, 2.7);
  float breathe = 1.0 + 0.04 * sin(u_time * 1.8) + u_audio * 0.16;

  // Two flowing internal liquid ribbons clipped to the sphere
  vec2 q = p * (1.0 - 0.08 * N.z);
  float n1 = noise(q * 2.2 + vec2(u_time * 0.45, -u_time * 0.3));
  float n2 = noise(q * 2.8 - vec2(u_time * 0.35, u_time * 0.4));

  float wave1 = sin(q.x * 2.6 + q.y * 1.4 + u_time * 1.1 + n1 * (2.2 + u_audio * 2.8));
  float wave2 = cos(q.x * 1.8 - q.y * 2.5 - u_time * 0.9 + n2 * (2.0 + u_audio * 2.4));

  float ribbon1 = smoothstep(0.52, 0.01, abs(q.y + 0.26 * wave1));
  float ribbon2 = smoothstep(0.48, 0.01, abs(q.y - 0.22 * wave2));
  float ribbons = clamp(ribbon1 * 0.85 + ribbon2 * 0.78, 0.0, 1.0) * (0.65 + 0.35 * N.z);

  vec3 interior = mix(u_deep * 0.42, u_deep * 1.15, 0.5 + 0.5 * n1);
  vec3 ribbonCol = mix(u_deep * 1.1, u_hi * 1.25, 0.65 + 0.35 * wave1 * 0.5);
  vec3 col = mix(interior, ribbonCol * breathe, ribbons * 0.9);

  // Subtle internal core glow
  float core = exp(-r2 * 2.2) * (0.28 + u_audio * 0.35);
  col += u_hi * core;

  // Fresnel cyan/state rim
  col += u_hi * fresnel * (0.95 + u_glow * 0.45 + u_audio * 0.35);

  // Crisp top-left curved glass highlight
  vec2 hp = p - vec2(-0.32, 0.42);
  float angle = 0.65;
  vec2 hr = vec2(hp.x * cos(angle) - hp.y * sin(angle), hp.x * sin(angle) + hp.y * cos(angle));
  float spec1 = smoothstep(0.24, 0.04, length(hr * vec2(0.85, 2.2)));
  float spec2 = smoothstep(0.14, 0.02, length(p - vec2(-0.46, 0.16)));
  float bounce = smoothstep(0.35, 0.05, length(p - vec2(0.3, -0.45))) * 0.22;
  col += vec3(0.95, 0.99, 1.0) * (spec1 * 0.78 + spec2 * 0.45) + u_hi * bounce;

  // Anti-aliased sphere edge
  float alpha = smoothstep(1.0, 0.975, r);
  float shellAlpha = clamp(0.76 + fresnel * 0.24 + ribbons * 0.18, 0.0, 1.0) * alpha;
  gl_FragColor = vec4(col * alpha, shellAlpha);
}`;

class Reactor {
  constructor(canvas) {
    this.canvas = canvas;
    this.stateName = "idle";
    this.audioTarget = 0;
    this.audio = 0;
    this.active = false;
    this.frame = null;
    this.lastTime = 0;
    this.phase = 0;
    this.fpsFrames = 0;
    this.fpsWindowStart = performance.now();
    this.fps = 0;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");

    const init = STATES.idle;
    this.cur = {
      hi: [...init.hi],
      deep: [...init.deep],
      speed: init.speed,
      glow: init.glow,
    };

    this.initWebGL();
    this.onVis = () => this.active && this.run();
    document.addEventListener("visibilitychange", this.onVis);
  }

  initWebGL() {
    const gl = this.canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      powerPreference: "high-performance",
    });
    if (!gl) {
      this.ctx2d = this.canvas.getContext("2d");
      return;
    }
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) {
      this.ctx2d = this.canvas.getContext("2d");
      return;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      this.ctx2d = this.canvas.getContext("2d");
      return;
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const loc = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.useProgram(prog);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.gl = gl;
    this.prog = prog;
    this.buf = buf;
    this.u = {
      time: gl.getUniformLocation(prog, "u_time"),
      audio: gl.getUniformLocation(prog, "u_audio"),
      glow: gl.getUniformLocation(prog, "u_glow"),
      hi: gl.getUniformLocation(prog, "u_hi"),
      deep: gl.getUniformLocation(prog, "u_deep"),
    };
  }

  setState(name) {
    if (Object.hasOwn(STATES, name)) this.stateName = name;
  }

  setAudio(level) {
    this.audioTarget = Math.max(0, Math.min(1, Number(level) || 0));
  }

  start() {
    this.active = true;
    this.lastTime = performance.now();
    this.run();
  }

  stop() {
    this.active = false;
    cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  destroy() {
    this.stop();
    document.removeEventListener("visibilitychange", this.onVis);
    if (this.gl) {
      this.gl.deleteBuffer(this.buf);
      this.gl.deleteProgram(this.prog);
      this.gl = null;
    }
  }

  run() {
    if (!this.active || this.frame || document.hidden) return;
    const step = (now) => {
      this.frame = null;
      if (!this.active || document.hidden) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;

      this.fpsFrames++;
      if (now - this.fpsWindowStart >= 1000) {
        this.fps = Math.round(
          (this.fpsFrames * 1000) / (now - this.fpsWindowStart),
        );
        this.fpsFrames = 0;
        this.fpsWindowStart = now;
      }

      const target = STATES[this.stateName] || STATES.idle;
      const k = 1 - Math.exp(-dt * 6);
      for (let i = 0; i < 3; i++) {
        this.cur.hi[i] += (target.hi[i] - this.cur.hi[i]) * k;
        this.cur.deep[i] += (target.deep[i] - this.cur.deep[i]) * k;
      }
      this.cur.speed += (target.speed - this.cur.speed) * k;
      this.cur.glow += (target.glow - this.cur.glow) * k;
      this.audio += (this.audioTarget - this.audio) * (1 - Math.exp(-dt * 14));
      this.audioTarget *= Math.exp(-dt * 4);
      if (!this.still.matches) this.phase += dt * this.cur.speed;

      this.draw();
      if (!this.still.matches) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  draw() {
    const { canvas } = this;
    const w = canvas.clientWidth || 156;
    const h = canvas.clientHeight || 156;
    const ratio = Math.min(2, devicePixelRatio || 1);
    const tw = Math.round(w * ratio);
    const th = Math.round(h * ratio);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    if (this.gl) {
      const gl = this.gl;
      gl.viewport(0, 0, tw, th);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(this.u.time, this.phase);
      gl.uniform1f(this.u.audio, this.audio);
      gl.uniform1f(this.u.glow, this.cur.glow);
      gl.uniform3fv(this.u.hi, this.cur.hi);
      gl.uniform3fv(this.u.deep, this.cur.deep);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return;
    }

    if (this.ctx2d) {
      const c = this.ctx2d;
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, w, h);
      const cx = w / 2,
        cy = h / 2,
        r = Math.min(cx, cy) * 0.86;
      const rgb = (a, alpha = 1) =>
        `rgba(${a.map((v) => Math.round(v * 255)).join(",")},${alpha})`;
      const g = c.createRadialGradient(
        cx - r * 0.25,
        cy - r * 0.25,
        r * 0.1,
        cx,
        cy,
        r,
      );
      g.addColorStop(0, rgb(this.cur.hi, 0.72));
      g.addColorStop(0.55, rgb(this.cur.deep, 0.85));
      g.addColorStop(1, rgb(this.cur.hi, 0.95));
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.fillStyle = g;
      c.fill();
    }
  }
}
