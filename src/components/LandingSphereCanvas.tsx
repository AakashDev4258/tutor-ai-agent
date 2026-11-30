import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { computeSphereMotionState } from '../utils/landingDashboard';

interface LandingSphereCanvasProps {
  sizePx?: number;
}

type SphereRenderState = 'animating' | 'paused' | 'reduced' | 'fallback';

function detectSoftwareWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function hasWebGlSupport(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function createSoftMoteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      1,
      size / 2,
      size / 2,
      size / 2
    );
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.25, 'rgba(196, 181, 253, 0.85)');
    grad.addColorStop(0.6, 'rgba(99, 102, 241, 0.25)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const FLUID_CORE_VERTEX = `
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vObjPos;

  void main() {
    vec3 pos = position;
    // Subtle organic liquid surface undulation
    float ripple = sin(pos.x * 3.4 + uTime * 0.9) * cos(pos.y * 3.1 - uTime * 0.75) * 0.018;
    pos += normal * ripple;

    vObjPos = normalize(position);
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FLUID_CORE_FRAGMENT = `
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vObjPos;

  // Compact 3D value noise for smooth domain-warped liquid currents
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);

    return mix(
      mix(
        mix(hash31(i + vec3(0.0, 0.0, 0.0)), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x),
        f.y
      ),
      mix(
        mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x),
        f.y
      ),
      f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.04 + vec3(1.7, 9.2, 4.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vViewDir);
    float fresnel = pow(1.0 - max(0.0, dot(n, v)), 2.35);

    // Domain-warped fluid ribbons inspired by liquid glass marbling
    vec3 p = vObjPos * 2.35;
    float t = uTime * 0.34;
    vec3 q = vec3(
      fbm(p + vec3(0.0, t, 0.0)),
      fbm(p + vec3(5.2, -t * 0.85, 1.3)),
      fbm(p + vec3(2.1, 3.4, t * 0.7))
    );
    float swirl = fbm(p + 2.8 * q + vec3(t * 0.4, -t * 0.3, t * 0.25));
    float ribbon = smoothstep(0.36, 0.72, swirl);
    float electric = smoothstep(0.58, 0.86, swirl + q.x * 0.25);
    float magentaVein = smoothstep(0.55, 0.82, q.y * 0.9 + swirl * 0.25);

    vec3 obsidianDeep = vec3(0.015, 0.007, 0.048);
    vec3 royalIndigo  = vec3(0.28, 0.12, 0.72);
    vec3 orchidViolet = vec3(0.84, 0.24, 0.95);
    vec3 electricBlue = vec3(0.14, 0.74, 1.0);
    vec3 softIce      = vec3(0.88, 0.95, 1.0);

    vec3 col = mix(obsidianDeep, royalIndigo, pow(ribbon, 1.25) * 0.88);
    col = mix(col, orchidViolet, pow(magentaVein, 1.35) * 0.78);
    col = mix(col, electricBlue, pow(electric, 1.15) * 0.95);
    col += softIce * pow(electric, 3.4) * 0.55;

    // Bright glass rim iridescence & dual studio specular highlights
    vec3 rimCol = mix(orchidViolet, electricBlue, 0.5 + 0.5 * sin(uTime * 0.7 + vObjPos.y * 3.0));
    col += rimCol * fresnel * 1.25;

    float glint1 = pow(max(0.0, dot(reflect(-v, n), normalize(vec3(-0.48, 0.72, 0.5)))), 36.0);
    float glint2 = pow(max(0.0, dot(reflect(-v, n), normalize(vec3(0.55, -0.4, 0.72)))), 28.0);
    col += vec3(0.98, 0.95, 1.0) * glint1 * 0.75;
    col += vec3(0.65, 0.88, 1.0) * glint2 * 0.32;

    gl_FragColor = vec4(col, 0.99);
  }
`;

const FLUID_VEIL_VERTEX = `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vObjPos;

  void main() {
    vObjPos = normalize(position);
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FLUID_VEIL_FRAGMENT = `
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vObjPos;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vViewDir);
    float ndv = max(0.0, dot(n, v));
    float fresnel = pow(1.0 - ndv, 2.35);

    float waveA = sin(vObjPos.x * 4.2 + vObjPos.y * 2.6 + uTime * 0.85);
    float waveB = cos(vObjPos.z * 3.7 - vObjPos.x * 2.1 - uTime * 0.68);
    float band = smoothstep(0.45, 0.94, 0.5 + 0.5 * sin((waveA + waveB) * 2.0));

    vec3 cyanArc = vec3(0.18, 0.78, 1.0);
    vec3 purpleArc = vec3(0.84, 0.28, 0.98);
    vec3 arcColor = mix(purpleArc, cyanArc, 0.5 + 0.5 * waveA);

    float alpha = (band * 0.34 + fresnel * 0.28) * smoothstep(0.04, 0.58, 1.0 - ndv * 0.5);
    gl_FragColor = vec4(arcColor, clamp(alpha, 0.0, 0.58));
  }
`;

const AURA_HALO_VERTEX = `
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const AURA_HALO_FRAGMENT = `
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 n = normalize(-vNormal);
    vec3 v = normalize(vViewDir);
    float rim = pow(max(0.0, dot(v, n)), 3.4);
    float pulse = 0.88 + 0.12 * sin(uTime * 1.4);
    vec3 violet = vec3(0.55, 0.25, 0.95);
    vec3 blue = vec3(0.24, 0.56, 1.0);
    vec3 glow = mix(violet, blue, 0.35 + 0.25 * sin(uTime * 0.8));
    gl_FragColor = vec4(glow, clamp(rim * 0.45 * pulse, 0.0, 0.5));
  }
`;

export const LandingSphereCanvas: React.FC<LandingSphereCanvasProps> = ({
  sizePx = 196,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isVisibleRef = useRef<boolean>(true);
  const [sphereState, setSphereState] = useState<SphereRenderState>(() => {
    if (typeof window === 'undefined') return 'fallback';
    if (!hasWebGlSupport()) return 'fallback';
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return 'reduced';
    }
    return 'animating';
  });

  useEffect(() => {
    if (sphereState === 'fallback') return;
    const container = containerRef.current;
    const mount = mountRef.current;
    if (!container || !mount) return;

    const prefersReduced = Boolean(
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    );

    let renderer: THREE.WebGLRenderer;
    let isSoftwareGl = false;

    try {
      isSoftwareGl = detectSoftwareWebGl();
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setSphereState('fallback');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.setSize(sizePx, sizePx);
    renderer.setClearColor(0x000000, 0);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    mount.innerHTML = '';
    mount.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setSphereState('fallback');
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 30);
    camera.position.set(0, 0, 3.85);

    // Studio environment reflection for liquid-glass specular sheen
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTexture = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    scene.environment = envTexture;
    pmremGenerator.dispose();

    // Warm/cool studio 3-point lighting rig
    const hemiLight = new THREE.HemisphereLight(0xc4b5fd, 0x13112b, 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5ec, 2.3);
    keyLight.position.set(-2.4, 3.1, 3.4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 2.2);
    rimLight.position.set(2.8, -1.6, -2.2);
    scene.add(rimLight);

    const magentaPoint = new THREE.PointLight(0xc026d3, 2.4, 9);
    magentaPoint.position.set(-1.6, -1.2, 1.8);
    scene.add(magentaPoint);

    const violetCoreLight = new THREE.PointLight(0x8b5cf6, 2.2, 8);
    violetCoreLight.position.set(1.2, 1.4, 1.5);
    scene.add(violetCoreLight);

    // Composite 3D Sphere Group (4 nested glass/fluid layers + orbital motes)
    const sphereGroup = new THREE.Group();
    scene.add(sphereGroup);

    // 1. Internal swirling obsidian-purple-electric-blue fluid core
    const coreGeo = new THREE.SphereGeometry(0.85, 56, 56);
    const coreMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: FLUID_CORE_VERTEX,
      fragmentShader: FLUID_CORE_FRAGMENT,
      transparent: true,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.renderOrder = 1;
    sphereGroup.add(coreMesh);

    // 2. Flowing translucent crescent energy veil (independent rotation)
    const veilGeo = new THREE.SphereGeometry(0.875, 48, 48);
    const veilMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: FLUID_VEIL_VERTEX,
      fragmentShader: FLUID_VEIL_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const veilMesh = new THREE.Mesh(veilGeo, veilMat);
    veilMesh.renderOrder = 2;
    sphereGroup.add(veilMesh);

    // 3. Outer optical glass dome with clearcoat & iridescence
    const glassGeo = new THREE.SphereGeometry(0.895, 48, 48);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e113a,
      roughness: 0.03,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      iridescence: 1.0,
      iridescenceIOR: 1.42,
      iridescenceThicknessMinimum: 160,
      iridescenceThicknessMaximum: 560,
      ior: 1.52,
      thickness: 1.25,
      transmission: isSoftwareGl ? 0 : 0.78,
      transparent: true,
      opacity: isSoftwareGl ? 0.14 : 0.88,
      depthWrite: false,
      envMapIntensity: 2.15,
    });
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.renderOrder = 3;
    sphereGroup.add(glassMesh);

    // 4. Soft volumetric edge aura
    const auraGeo = new THREE.SphereGeometry(1.03, 36, 36);
    const auraMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: AURA_HALO_VERTEX,
      fragmentShader: AURA_HALO_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
    });
    const auraMesh = new THREE.Mesh(auraGeo, auraMat);
    auraMesh.renderOrder = 4;
    sphereGroup.add(auraMesh);

    // 5. Subtle floating energy motes around sphere
    const moteCount = 36;
    const motePositions = new Float32Array(moteCount * 3);
    const moteAngles = new Float32Array(moteCount);
    const moteRadii = new Float32Array(moteCount);
    const motePhases = new Float32Array(moteCount);

    for (let i = 0; i < moteCount; i += 1) {
      const a = (i / moteCount) * Math.PI * 2 + (i % 5) * 0.25;
      const r = 1.04 + (i % 6) * 0.065;
      moteAngles[i] = a;
      moteRadii[i] = r;
      motePhases[i] = i * 0.73;
      motePositions[i * 3] = Math.cos(a) * r;
      motePositions[i * 3 + 1] = Math.sin(i * 0.8) * 0.45;
      motePositions[i * 3 + 2] = Math.sin(a) * r;
    }

    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    const moteTexture = createSoftMoteTexture();
    moteTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const moteMat = new THREE.PointsMaterial({
      color: 0xc4b5fd,
      map: moteTexture,
      size: 0.085,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    motes.frustumCulled = false;
    sphereGroup.add(motes);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let elapsed = 0;
    let lastNow = performance.now();
    let frameId = 0;
    let disposed = false;
    let smoothPtrX = 0;
    let smoothPtrY = 0;

    const scheduleNextFrame = () => {
      if (disposed) return;
      if (prefersReduced) return;
      if (document.hidden || !isVisibleRef.current) return;

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      if (!prefersReduced && (document.hidden || !isVisibleRef.current)) {
        return;
      }

      const now = performance.now();
      const dt = Math.min(0.06, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      if (!prefersReduced) {
        elapsed += dt;
      }

      smoothPtrX = THREE.MathUtils.damp(
        smoothPtrX,
        pointerRef.current.x,
        5,
        dt
      );
      smoothPtrY = THREE.MathUtils.damp(
        smoothPtrY,
        pointerRef.current.y,
        5,
        dt
      );

      const motion = computeSphereMotionState(
        elapsed,
        smoothPtrX,
        smoothPtrY,
        prefersReduced
      );

      coreMat.uniforms.uTime.value = elapsed;
      veilMat.uniforms.uTime.value = elapsed;
      auraMat.uniforms.uTime.value = elapsed;

      if (!prefersReduced) {
        coreMesh.rotation.y += dt * motion.rotYSpeed;
        coreMesh.rotation.x = motion.rotXOffset;
        veilMesh.rotation.y -= dt * 0.21;
        veilMesh.rotation.z += dt * 0.12;
        glassMesh.rotation.y += dt * 0.1;

        sphereGroup.position.y = motion.floatY;
        sphereGroup.scale.setScalar(motion.breathScale);
        sphereGroup.rotation.y = motion.rotYOffset;
        sphereGroup.rotation.x = motion.rotXOffset * 0.65;

        const posAttr = moteGeo.getAttribute('position') as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        for (let i = 0; i < moteCount; i += 1) {
          const a = moteAngles[i] + elapsed * 0.22 * (i % 2 === 0 ? 1 : -0.7);
          const r = moteRadii[i];
          arr[i * 3] = Math.cos(a) * r;
          arr[i * 3 + 1] = Math.sin(elapsed * 0.9 + motePhases[i]) * 0.45;
          arr[i * 3 + 2] = Math.sin(a) * r;
        }
        posAttr.needsUpdate = true;
      }

      renderer.render(scene, camera);
      scheduleNextFrame();
    }

    const pauseOrResume = () => {
      if (disposed || prefersReduced) return;
      if (document.hidden || !isVisibleRef.current) {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        setSphereState('paused');
      } else {
        lastNow = performance.now();
        setSphereState('animating');
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        scheduleNextFrame();
      }
    };

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              if (!entry) return;
              isVisibleRef.current = entry.isIntersecting;
              pauseOrResume();
            },
            { threshold: 0.05 }
          )
        : null;
    observer?.observe(container);
    document.addEventListener('visibilitychange', pauseOrResume);

    // Initial render
    renderer.render(scene, camera);
    if (prefersReduced) {
      setSphereState('reduced');
    } else {
      setSphereState('animating');
      scheduleNextFrame();
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', pauseOrResume);
      canvas.removeEventListener('webglcontextlost', onContextLost);

      coreGeo.dispose();
      coreMat.dispose();
      veilGeo.dispose();
      veilMat.dispose();
      glassGeo.dispose();
      glassMat.dispose();
      auraGeo.dispose();
      auraMat.dispose();
      moteGeo.dispose();
      moteTexture.dispose();
      moteMat.dispose();
      envTexture.dispose();
      renderer.dispose();
      mount.innerHTML = '';
    };
  }, [sizePx, sphereState === 'fallback']);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    pointerRef.current = { x: nx, y: ny };
  };

  const handlePointerLeave = () => {
    pointerRef.current = { x: 0, y: 0 };
  };

  if (sphereState === 'fallback') {
    return (
      <div
        data-testid="landing-sphere-canvas"
        data-sphere-state="fallback"
        style={{ width: sizePx, height: sizePx }}
        className="relative flex items-center justify-center rounded-full shrink-0 select-none"
        aria-hidden="true"
      >
        <div
          className="absolute inset-0 rounded-full blur-2xl opacity-65"
          style={{
            background:
              'radial-gradient(circle, rgba(139,92,246,0.5) 0%, rgba(56,189,248,0.22) 55%, transparent 78%)',
          }}
        />
        <div
          className="relative w-[78%] h-[78%] rounded-full border border-purple-300/35 shadow-[0_0_40px_rgba(126,59,242,0.55)] overflow-hidden"
          style={{
            background:
              'radial-gradient(circle at 32% 28%, rgba(255,255,255,0.45) 0%, rgba(168,85,247,0.35) 26%, rgba(59,130,246,0.35) 52%, rgba(17,12,38,0.96) 85%)',
          }}
        />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid="landing-sphere-canvas"
      data-sphere-state={sphereState}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{ width: sizePx, height: sizePx }}
      className="relative flex items-center justify-center shrink-0 select-none"
      aria-hidden="true"
    >
      {/* Subtle atmospheric purple-blue radial bloom behind the 3D glass sphere */}
      <div
        className="absolute inset-0 rounded-full pointer-events-none"
        style={{
          background:
            'radial-gradient(closest-side, rgba(139,92,246,0.28) 0%, rgba(79,70,229,0.12) 48%, transparent 94%)',
        }}
      />
      <div ref={mountRef} className="w-full h-full relative z-10" />
    </div>
  );
};
