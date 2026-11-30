import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AudioMetrics,
  INITIAL_ORB_KINEMATICS,
  OrbKinematics,
  stepOrbKinematics,
  VoiceUiState,
} from '../utils/voiceStateMachine';

interface VoiceOrbCanvasProps {
  voiceState: VoiceUiState;
  audioMetricsRef: React.MutableRefObject<AudioMetrics>;
  sizePx?: number;
}

const _tmpColorA = new THREE.Color(0x6d28d9);
const _tmpColorB = new THREE.Color(0xa855f7);
const _tmpColorC = new THREE.Color(0xe9d5ff);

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

function createParticleGlowTexture(): THREE.CanvasTexture {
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
    grad.addColorStop(0.28, 'rgba(216, 180, 254, 0.85)');
    grad.addColorStop(0.65, 'rgba(139, 92, 246, 0.28)');
    grad.addColorStop(1, 'rgba(109, 40, 217, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const CORE_VERTEX_SHADER = `
  uniform float uTime;
  uniform float uVolume;
  uniform float uWaveIntensity;
  uniform float uProcessing;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying float vWave;

  void main() {
    float speed = mix(1.6, 3.8, uProcessing);
    float freq = mix(3.4, 5.2, uProcessing);
    float w1 = sin(position.x * freq + uTime * speed) * cos(position.y * freq - uTime * (speed * 0.8));
    float w2 = sin(position.z * (freq * 1.35) + uTime * (speed * 1.15)) * cos(position.x * 2.5 + uTime);
    float displacement = (w1 * 0.55 + w2 * 0.45) * (0.045 + uWaveIntensity * 0.085);

    vec3 displaced = position + normal * displacement;
    vWave = displacement;
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CORE_FRAGMENT_SHADER = `
  uniform vec3 uDeepColor;
  uniform vec3 uMidColor;
  uniform vec3 uHighlightColor;
  uniform float uGlow;
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying float vWave;

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 viewDir = normalize(vViewPos);
    float fresnel = pow(1.0 - max(0.0, dot(viewDir, normal)), 2.2);
    float swirl = 0.5 + 0.5 * sin(vWave * 28.0 + uTime * 1.8);

    vec3 base = mix(uDeepColor, uMidColor, swirl * 0.85);
    vec3 finalColor = mix(base, uHighlightColor, clamp(fresnel * (0.7 + uGlow * 0.55), 0.0, 1.0));
    float alpha = clamp(0.78 + fresnel * 0.22, 0.0, 1.0);
    gl_FragColor = vec4(finalColor * (0.9 + uGlow * 0.45), alpha);
  }
`;

const AURA_VERTEX_SHADER = `
  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const AURA_FRAGMENT_SHADER = `
  uniform vec3 uGlowColor;
  uniform float uGlow;
  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    vec3 normal = normalize(-vNormal);
    vec3 viewDir = normalize(vViewPos);
    float rim = pow(max(0.0, dot(viewDir, normal)), 2.6);
    float alpha = rim * (0.28 + uGlow * 0.42);
    gl_FragColor = vec4(uGlowColor, clamp(alpha, 0.0, 0.72));
  }
`;

export const VoiceOrbCanvas: React.FC<VoiceOrbCanvasProps> = ({
  voiceState,
  audioMetricsRef,
  sizePx = 92,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const voiceStateRef = useRef<VoiceUiState>(voiceState);
  voiceStateRef.current = voiceState;

  const [useFallback, setUseFallback] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return Boolean(reduced);
  });

  useEffect(() => {
    if (useFallback) return;
    const container = mountRef.current;
    if (!container) return;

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
      setUseFallback(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(sizePx, sizePx);
    renderer.setClearColor(0x000000, 0);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setUseFallback(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 30);
    camera.position.set(0, 0, 4.1);

    // Studio environment reflection for translucent glass shell
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTexture = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    scene.environment = envTexture;
    pmremGenerator.dispose();

    // Three-point + internal core lighting
    const hemiLight = new THREE.HemisphereLight(0xd8b4fe, 0x1e1b4b, 1.1);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.9);
    keyLight.position.set(2.5, 3.0, 3.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x8b5cf6, 2.2);
    rimLight.position.set(-2.8, -1.8, -2.5);
    scene.add(rimLight);

    const coreLight = new THREE.PointLight(0xa855f7, 2.6, 8);
    coreLight.position.set(0, 0, 0.5);
    scene.add(coreLight);

    // Composite 3D AI Orb Assembly
    const orbGroup = new THREE.Group();
    scene.add(orbGroup);

    // 1. Inner Fluid Plasma Energy Core
    const coreGeo = new THREE.IcosahedronGeometry(0.58, 4);
    const coreMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uVolume: { value: 0 },
        uWaveIntensity: { value: 0.3 },
        uProcessing: { value: 0 },
        uGlow: { value: 0.5 },
        uDeepColor: { value: _tmpColorA },
        uMidColor: { value: _tmpColorB },
        uHighlightColor: { value: _tmpColorC },
      },
      vertexShader: CORE_VERTEX_SHADER,
      fragmentShader: CORE_FRAGMENT_SHADER,
      transparent: true,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.renderOrder = 1;
    orbGroup.add(coreMesh);

    // 2. Translucent Optical Glass Sphere Shell
    const glassGeo = new THREE.SphereGeometry(0.84, 36, 36);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xc4b5fd,
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      iridescence: 0.72,
      ior: 1.48,
      thickness: 1.1,
      transmission: isSoftwareGl ? 0 : 0.75,
      transparent: true,
      opacity: isSoftwareGl ? 0.32 : 0.92,
      depthWrite: false,
      envMapIntensity: 1.4,
    });
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.renderOrder = 2;
    orbGroup.add(glassMesh);

    // 3. Outer Atmospheric Bloom Halo
    const auraGeo = new THREE.SphereGeometry(1.06, 28, 28);
    const auraMat = new THREE.ShaderMaterial({
      uniforms: {
        uGlowColor: { value: new THREE.Color(0x9333ea) },
        uGlow: { value: 0.5 },
      },
      vertexShader: AURA_VERTEX_SHADER,
      fragmentShader: AURA_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
    });
    const auraMesh = new THREE.Mesh(auraGeo, auraMat);
    auraMesh.renderOrder = 3;
    orbGroup.add(auraMesh);

    // 4-6. Flowing Orbital Energy Wave Rings
    const ringConfigs = [
      { radius: 1.02, tube: 0.017, color: 0xc084fc, rotX: 1.1, rotY: 0.4 },
      { radius: 1.14, tube: 0.013, color: 0x8b5cf6, rotX: -0.9, rotY: 1.1 },
      { radius: 1.24, tube: 0.011, color: 0xe9d5ff, rotX: 0.4, rotY: -1.2 },
    ];
    const rings: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>[] = [];
    for (const rc of ringConfigs) {
      const rGeo = new THREE.TorusGeometry(rc.radius, rc.tube, 14, 64);
      const rMat = new THREE.MeshStandardMaterial({
        color: rc.color,
        emissive: rc.color,
        emissiveIntensity: 0.85,
        roughness: 0.25,
        metalness: 0.65,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const rMesh = new THREE.Mesh(rGeo, rMat);
      rMesh.rotation.set(rc.rotX, rc.rotY, 0);
      rMesh.renderOrder = 4;
      orbGroup.add(rMesh);
      rings.push(rMesh);
    }

    // 7. Floating Orbital Purple Particle Field
    const particleCount = 110;
    const particlePositions = new Float32Array(particleCount * 3);
    const particleAngles = new Float32Array(particleCount);
    const particleRadii = new Float32Array(particleCount);
    const particlePhases = new Float32Array(particleCount);
    const particleTilts = new Float32Array(particleCount);

    for (let i = 0; i < particleCount; i += 1) {
      const angle = (i / particleCount) * Math.PI * 2 + (i % 7) * 0.3;
      const radius = 0.96 + (i % 9) * 0.065;
      const tilt = (((i * 37) % 100) / 100 - 0.5) * 1.4;
      particleAngles[i] = angle;
      particleRadii[i] = radius;
      particlePhases[i] = i * 0.47;
      particleTilts[i] = tilt;

      particlePositions[i * 3] = Math.cos(angle) * radius;
      particlePositions[i * 3 + 1] = Math.sin(tilt) * 0.55;
      particlePositions[i * 3 + 2] = Math.sin(angle) * radius;
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const particleTexture = createParticleGlowTexture();
    particleTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const particleMat = new THREE.PointsMaterial({
      color: 0xd8b4fe,
      map: particleTexture,
      size: 0.11,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    particles.frustumCulled = false;
    orbGroup.add(particles);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let kinematics: OrbKinematics = { ...INITIAL_ORB_KINEMATICS };
    let lastNow = performance.now();
    let elapsed = 0;
    let frameId = 0;
    let disposed = false;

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
      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      elapsed += dt;

      const metrics = audioMetricsRef.current;
      const activeState = voiceStateRef.current;
      kinematics = stepOrbKinematics(kinematics, activeState, metrics.volume, dt);

      // Organic breathing + audio-reactive orb expansion
      const breath = 1 + Math.sin(elapsed * 2.3) * 0.028;
      const finalScale = kinematics.scale * breath;
      orbGroup.scale.setScalar(finalScale);

      // Update plasma core uniforms
      coreMat.uniforms.uTime.value = elapsed;
      coreMat.uniforms.uVolume.value = kinematics.volume;
      coreMat.uniforms.uWaveIntensity.value = kinematics.waveIntensity;
      coreMat.uniforms.uProcessing.value = kinematics.processingMix;
      coreMat.uniforms.uGlow.value = kinematics.glow;

      auraMat.uniforms.uGlow.value = kinematics.glow;
      coreLight.intensity = 2.0 + kinematics.glow * 2.2;

      // Rotate and tighten energy rings during processing
      const ringScale = 1 - kinematics.processingMix * 0.1;
      for (let i = 0; i < rings.length; i += 1) {
        const ring = rings[i];
        const dir = i % 2 === 0 ? 1 : -1;
        ring.rotation.z += dt * kinematics.ringSpeed * (0.85 + i * 0.25) * dir;
        ring.rotation.x += dt * kinematics.ringSpeed * 0.35 * dir;
        ring.scale.setScalar(ringScale + metrics.mid * 0.08);
        ring.material.emissiveIntensity = 0.65 + kinematics.glow * 0.9;
        ring.material.opacity = 0.45 + kinematics.glow * 0.4;
      }

      // Update floating purple particles smoothly without allocations
      const posAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const orbitSpeed = 0.35 + kinematics.ringSpeed * 0.42;
      const radialBoost = 1 + kinematics.volume * 0.22 - kinematics.processingMix * 0.08;

      for (let i = 0; i < particleCount; i += 1) {
        const a = particleAngles[i] + elapsed * orbitSpeed * (i % 2 === 0 ? 1 : -0.75);
        const r = particleRadii[i] * radialBoost;
        const bob = Math.sin(elapsed * 1.9 + particlePhases[i]) * (0.16 + metrics.high * 0.14);
        arr[i * 3] = Math.cos(a) * r;
        arr[i * 3 + 1] = Math.sin(particleTilts[i] + elapsed * 0.4) * 0.65 + bob;
        arr[i * 3 + 2] = Math.sin(a) * r;
      }
      posAttr.needsUpdate = true;

      orbGroup.rotation.y += dt * (0.28 + kinematics.processingMix * 0.7);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    if (isSoftwareGl) {
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      canvas.removeEventListener('webglcontextlost', onContextLost);

      coreGeo.dispose();
      coreMat.dispose();
      glassGeo.dispose();
      glassMat.dispose();
      auraGeo.dispose();
      auraMat.dispose();
      for (const ring of rings) {
        ring.geometry.dispose();
        ring.material.dispose();
      }
      particleGeo.dispose();
      particleTexture.dispose();
      particleMat.dispose();
      envTexture.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [audioMetricsRef, sizePx, useFallback]);

  const isProcessing = voiceState === 'processing';

  if (useFallback) {
    return (
      <div
        data-testid="voice-orb-canvas"
        className="relative flex items-center justify-center rounded-full"
        style={{ width: sizePx, height: sizePx }}
        aria-hidden="true"
      >
        <div
          className={`absolute inset-1 rounded-full bg-gradient-to-br from-purple-500/40 via-violet-600/30 to-indigo-700/20 border border-purple-400/50 shadow-[0_0_24px_rgba(139,92,246,0.45)] ${
            isProcessing ? 'animate-spin' : ''
          }`}
        />
        <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#6d28d9] via-[#8b5cf6] to-[#e9d5ff] opacity-90 shadow-[0_0_16px_rgba(168,85,247,0.75)]" />
      </div>
    );
  }

  return (
    <div
      data-testid="voice-orb-canvas"
      className="relative flex items-center justify-center shrink-0 select-none"
      style={{ width: sizePx, height: sizePx }}
      aria-hidden="true"
    >
      <div
        className="absolute inset-2 rounded-full pointer-events-none transition-opacity duration-300"
        style={{
          background: isProcessing
            ? 'radial-gradient(circle, rgba(168,85,247,0.34) 0%, rgba(109,40,217,0.12) 55%, transparent 75%)'
            : 'radial-gradient(circle, rgba(139,92,246,0.28) 0%, rgba(109,40,217,0.08) 55%, transparent 75%)',
        }}
      />
      <div ref={mountRef} className="w-full h-full relative z-10" />
    </div>
  );
};
