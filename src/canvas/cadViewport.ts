import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type {
  CadArtifactMeta,
  CadLightingPreset,
  CanvasCommentSurface3D,
} from '../types/relic';
import {
  CAD_MATERIAL_PALETTE,
  evaluateCadModel,
  type CompiledCadModel,
} from '../core/cad';

export type CadCameraPreset = 'iso' | 'front' | 'side' | 'top' | 'eye';
export type CadSectionAxis = 'y' | 'x' | 'z';

export interface CadSurfaceHit extends CanvasCommentSurface3D {
  label: string;
}

let cachedSoftwareGl: boolean | null = null;

function probeSoftwareGl(renderer: THREE.WebGLRenderer): boolean {
  if (cachedSoftwareGl !== null) return cachedSoftwareGl;
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '')
      : String(gl.getParameter(gl.RENDERER) ?? '');
    cachedSoftwareGl = /swiftshader|llvmpipe|software|mesa offscreen|angle.*google/i.test(name);
  } catch {
    cachedSoftwareGl = false;
  }
  return cachedSoftwareGl;
}

function createProceduralStoneTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#dcd9d2';
    ctx.fillRect(0, 0, size, size);

    // Subtle stratified cast-stone / limestone formwork bands
    for (let y = 0; y < size; y += 16) {
      const shade = 212 + ((y * 7) % 18) - 9;
      ctx.fillStyle = `rgb(${shade}, ${shade - 2}, ${shade - 5})`;
      ctx.fillRect(0, y, size, 15);
      ctx.fillStyle = 'rgba(40, 36, 30, 0.08)';
      ctx.fillRect(0, y + 15, size, 1);
    }

    // Deterministic fine mineral speckle (no Math.random flicker)
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 2400; i += 1) {
      const x = Math.floor(rand() * size);
      const y = Math.floor(rand() * size);
      const dark = rand() > 0.5;
      ctx.fillStyle = dark ? 'rgba(30,28,25,0.065)' : 'rgba(255,252,245,0.08)';
      ctx.fillRect(x, y, 2, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createSoftShadowDiscTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.08,
      size / 2,
      size / 2,
      size * 0.48,
    );
    grad.addColorStop(0, 'rgba(15, 13, 10, 0.42)');
    grad.addColorStop(0.55, 'rgba(15, 13, 10, 0.16)');
    grad.addColorStop(1, 'rgba(15, 13, 10, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createDimensionBadgeSprite(text: string, dark: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = dark ? 'rgba(20, 20, 22, 0.92)' : 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(23, 23, 23, 0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(16, 10, 224, 44, 22);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = dark ? '#F5F5F5' : '#171717';
    ctx.font = '600 24px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 33);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 10;
  return sprite;
}

export class CadViewportController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private modelGroup: THREE.Group;
  private groundGroup: THREE.Group;
  private dimsGroup: THREE.Group;
  private sectionPlane: THREE.Plane;
  private sectionFrame: THREE.LineLoop | null = null;
  private envMap: THREE.Texture | null = null;
  private stoneTex: THREE.CanvasTexture;
  private shadowDiscTex: THREE.CanvasTexture;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private gridHelper: THREE.GridHelper | null = null;
  private shadowPlane: THREE.Mesh | null = null;

  private compiled: CompiledCadModel | null = null;
  private lightingPreset: CadLightingPreset = 'arrakis';
  private sectionRatio = 0.56;
  private sectionAxis: CadSectionAxis = 'y';
  private darkTheme = true;
  private isSoftwareGl = false;
  private rafId: number | null = null;
  private disposed = false;
  private needsFirstFrameCamera = true;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private resizeObserver: ResizeObserver | null = null;
  private renderCount = 0;
  private diffActive = false;
  private diffAddedIds = new Set<string>();
  private diffModifiedIds = new Set<string>();
  private selectedPartId: string | null = null;
  private showDimensions = false;
  private onPosterFrame?: (dataUrl: string) => void;
  private posterTimer: ReturnType<typeof setTimeout> | null = null;
  private posterDirty = false;
  private lastSizeW = 0;
  private lastSizeH = 0;

  constructor(
    container: HTMLElement,
    darkTheme: boolean,
    opts?: { onPosterFrame?: (dataUrl: string) => void },
  ) {
    this.container = container;
    this.darkTheme = darkTheme;
    this.onPosterFrame = opts?.onPosterFrame;

    const initialW = Math.max(200, container.clientWidth || 560);
    const initialH = Math.max(160, container.clientHeight || 400);

    const tryAa = cachedSoftwareGl === true ? false : true;
    this.renderer = new THREE.WebGLRenderer({
      antialias: tryAa,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true, // Needed for 4-view sheet, poster cache & turntable capture
    });
    this.isSoftwareGl = probeSoftwareGl(this.renderer);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.setSize(initialW, initialH, false);
    this.lastSizeW = initialW;
    this.lastSizeH = initialH;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    if (!this.isSoftwareGl) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    this.renderer.localClippingEnabled = false;

    const canvasEl = this.renderer.domElement;
    canvasEl.style.width = '100%';
    canvasEl.style.height = '100%';
    canvasEl.style.display = 'block';
    canvasEl.setAttribute('data-testid', 'cad-webgl-canvas');
    container.appendChild(canvasEl);

    this.scene = new THREE.Scene();

    // Procedural RoomEnvironment IBL (disposes PMREMGenerator immediately)
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const roomEnv = new RoomEnvironment();
      this.envMap = pmrem.fromScene(roomEnv, 0.04).texture;
      this.scene.environment = this.envMap;
      roomEnv.dispose();
      pmrem.dispose();
    } catch {
      this.envMap = null;
    }

    this.stoneTex = createProceduralStoneTexture();
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.stoneTex.anisotropy = Math.min(8, Math.max(1, maxAniso));
    this.shadowDiscTex = createSoftShadowDiscTexture();

    this.camera = new THREE.PerspectiveCamera(38, initialW / initialH, 0.2, 600);
    this.camera.position.set(34, 24, 38);

    this.controls = new OrbitControls(this.camera, canvasEl);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 160;
    this.controls.addEventListener('change', this.onControlsChange);

    // 3-point architectural lighting rig
    this.hemiLight = new THREE.HemisphereLight('#d6e0ec', '#8c7860', 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#ffe4bf', 2.55);
    this.sunLight.position.set(32, 34, 24);
    this.sunLight.castShadow = !this.isSoftwareGl;
    if (!this.isSoftwareGl) {
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.04;
      const d = 28;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.near = 2;
      this.sunLight.shadow.camera.far = 120;
    }
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight('#c4d5e8', 0.62);
    this.rimLight.position.set(-28, 16, -24);
    this.scene.add(this.rimLight);

    this.sectionPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 12);

    this.groundGroup = new THREE.Group();
    this.scene.add(this.groundGroup);

    this.modelGroup = new THREE.Group();
    this.scene.add(this.modelGroup);

    this.dimsGroup = new THREE.Group();
    this.scene.add(this.dimsGroup);

    this.applyEnvironmentTheme();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize();
      });
      this.resizeObserver.observe(container);
    }
  }

  private onControlsChange = (): void => {
    this.posterDirty = true;
    this.requestRender();
  };

  setInteractive(enabled: boolean): void {
    this.controls.enabled = enabled;
  }

  setDarkTheme(dark: boolean): void {
    if (this.darkTheme === dark) return;
    this.darkTheme = dark;
    this.applyEnvironmentTheme();
    this.rebuildGround();
    this.rebuildDimensions();
    this.posterDirty = true;
    this.requestRender();
  }

  setModel(spec: CadArtifactMeta): CompiledCadModel {
    const compiled = evaluateCadModel(spec);
    this.compiled = compiled;
    this.lightingPreset = spec.lightingPreset ?? 'arrakis';
    this.sectionRatio = spec.sectionRatio ?? 0.56;
    this.sectionAxis = spec.sectionAxis ?? 'y';

    this.applyEnvironmentTheme();
    this.rebuildModelMeshes();
    this.rebuildGround();
    this.rebuildDimensions();
    this.posterDirty = true;

    if (this.needsFirstFrameCamera) {
      this.needsFirstFrameCamera = false;
      this.setCameraPreset('iso');
      this.drawFrameNow();
    } else {
      this.requestRender();
    }
    return compiled;
  }

  setLightingPreset(
    preset: CadLightingPreset,
    sectionRatio?: number,
    sectionAxis?: CadSectionAxis,
  ): void {
    this.lightingPreset = preset;
    if (typeof sectionRatio === 'number') {
      this.sectionRatio = Math.max(0.12, Math.min(0.98, sectionRatio));
    }
    if (sectionAxis) {
      this.sectionAxis = sectionAxis;
    }
    this.applyEnvironmentTheme();
    this.rebuildModelMeshes();
    this.rebuildGround();
    this.posterDirty = true;
    this.requestRender();
  }

  setSectionPlane(ratio: number, axis?: CadSectionAxis): void {
    this.sectionRatio = Math.max(0.12, Math.min(0.98, ratio));
    if (axis) this.sectionAxis = axis;
    this.updateSectionPlaneTransform();
    this.posterDirty = true;
    this.requestRender();
  }

  setSectionRatio(ratio: number): void {
    this.setSectionPlane(ratio, this.sectionAxis);
  }

  setShowDimensions(show: boolean): void {
    if (this.showDimensions === show) return;
    this.showDimensions = show;
    this.rebuildDimensions();
    this.posterDirty = true;
    this.requestRender();
  }

  setSelectedPart(partId: string | null): void {
    if (this.selectedPartId === partId) return;
    this.selectedPartId = partId;
    this.rebuildModelMeshes();
    this.requestRender();
  }

  setDiffHighlight(
    addedPartIds: readonly string[],
    modifiedPartIds: readonly string[],
    active: boolean,
  ): void {
    this.diffActive = active;
    this.diffAddedIds = new Set(addedPartIds);
    this.diffModifiedIds = new Set(modifiedPartIds);
    this.rebuildModelMeshes();
    this.requestRender();
  }

  setCameraPreset(preset: CadCameraPreset): void {
    const c = this.compiled?.center ?? [0, 8, 0];
    const b = this.compiled?.telemetry.bounds ?? { width: 24, height: 18, depth: 24 };
    const r = Math.max(12, this.compiled?.boundingRadius ?? 18);
    const dist = r * 2.48;

    this.controls.target.set(c[0], c[1] * 0.9, c[2]);
    if (preset === 'iso') {
      this.camera.position.set(c[0] + dist * 0.72, c[1] + dist * 0.45, c[2] + dist * 0.76);
    } else if (preset === 'front') {
      this.camera.position.set(c[0], c[1] * 0.95, c[2] + dist * 1.08);
    } else if (preset === 'side') {
      this.camera.position.set(c[0] + dist * 1.08, c[1] * 0.95, c[2]);
    } else if (preset === 'top') {
      this.camera.position.set(c[0], c[1] + dist * 1.28, c[2] + 0.01);
    } else if (preset === 'eye') {
      // Human 1.7m eye-level heroic architectural perspective looking up slightly
      const approach = Math.max(b.depth * 0.85 + 10, r * 1.38);
      this.controls.target.set(c[0], Math.max(3.5, b.height * 0.36), c[2]);
      this.camera.position.set(c[0] + b.width * 0.24, 1.75, c[2] + approach);
    }
    this.camera.lookAt(this.controls.target);
    this.controls.update();
    this.posterDirty = true;
    this.requestRender();
  }

  resize(): void {
    if (this.disposed) return;
    const w = Math.max(160, Math.round(this.container.clientWidth));
    const h = Math.max(120, Math.round(this.container.clientHeight));
    if (w === this.lastSizeW && h === this.lastSizeH) return;
    this.lastSizeW = w;
    this.lastSizeH = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.posterDirty = true;
    this.drawFrameNow();
  }

  raycastSurface(clientX: number, clientY: number): CadSurfaceHit | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.ndc, this.camera);
    const meshes: THREE.Object3D[] = [];
    this.modelGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj.userData?.partId) {
        meshes.push(obj);
      }
    });
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (hits.length === 0) return null;
    const hit = hits[0];
    const partId = String(hit.object.userData.partId);
    const label = String(hit.object.userData.partLabel || partId);
    const pt = hit.point;
    const n = hit.face?.normal ?? new THREE.Vector3(0, 1, 0);
    return {
      partId,
      label,
      point: [
        Number(pt.x.toFixed(2)),
        Number(pt.y.toFixed(2)),
        Number(pt.z.toFixed(2)),
      ],
      normal: [
        Number(n.x.toFixed(2)),
        Number(n.y.toFixed(2)),
        Number(n.z.toFixed(2)),
      ],
    };
  }

  /**
   * Exports a clean binary `.GLB` (glTF 2.0) containing only solid PBR part meshes
   * with preserved part names and materials (excluding crease overlays and guides).
   */
  async exportGlb(): Promise<Blob | null> {
    if (this.disposed || !this.compiled) return null;
    const exportScene = new THREE.Scene();
    for (const part of this.compiled.parts) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(part.uvs, 2));
      const p = CAD_MATERIAL_PALETTE[part.material] ?? CAD_MATERIAL_PALETTE.sandstone;
      const mat = new THREE.MeshStandardMaterial({
        name: part.material,
        color: new THREE.Color(part.color || p.color),
        roughness: p.roughness,
        metalness: p.metalness,
        transparent: Boolean(p.opacity && p.opacity < 1),
        opacity: p.opacity ?? 1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = part.id;
      exportScene.add(mesh);
    }

    const exporter = new GLTFExporter();
    try {
      const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        exporter.parse(
          exportScene,
          (result) => {
            if (result instanceof ArrayBuffer) resolve(result);
            else {
              const encoded = new TextEncoder().encode(JSON.stringify(result));
              resolve(encoded.buffer);
            }
          },
          (err) => reject(err),
          { binary: true },
        );
      });
      return new Blob([buffer], { type: 'model/gltf-binary' });
    } finally {
      exportScene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const m = mesh.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else if (m) m.dispose();
      });
    }
  }

  /**
   * Records a smooth 360° turntable WebM video of the current 3D model, restoring
   * the user's exact camera position afterward.
   */
  async captureTurntableVideo(durationMs = 2600): Promise<Blob | null> {
    if (this.disposed || !this.compiled) return null;
    const canvas = this.renderer.domElement as HTMLCanvasElement & {
      captureStream?: (fps?: number) => MediaStream;
    };
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      return null;
    }

    const savedPos = this.camera.position.clone();
    const savedTarget = this.controls.target.clone();
    const savedEnabled = this.controls.enabled;
    this.controls.enabled = false;

    const c = this.compiled.center;
    const target = new THREE.Vector3(c[0], c[1] * 0.9, c[2]);
    const offset = savedPos.clone().sub(target);
    const radius = Math.max(8, Math.hypot(offset.x, offset.z));
    const startAngle = Math.atan2(offset.z, offset.x);
    const camY = Math.max(c[1] * 0.65, savedPos.y);

    const stream = canvas.captureStream(30);
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : '';

    const chunks: BlobPart[] = [];
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    recorder.ondataavailable = (evt) => {
      if (evt.data && evt.data.size > 0) chunks.push(evt.data);
    };

    const done = new Promise<Blob | null>((resolve) => {
      recorder.onstop = () => {
        resolve(chunks.length > 0 ? new Blob(chunks, { type: mimeType || 'video/webm' }) : null);
      };
      recorder.onerror = () => resolve(null);
    });

    recorder.start();
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const step = (now: number) => {
        if (this.disposed) {
          resolve();
          return;
        }
        const t = Math.min(1, (now - t0) / durationMs);
        const angle = startAngle + t * Math.PI * 2;
        this.camera.position.set(
          target.x + Math.cos(angle) * radius,
          camY,
          target.z + Math.sin(angle) * radius,
        );
        this.camera.lookAt(target);
        this.drawFrameNow();
        if (t < 1) {
          requestAnimationFrame(step);
        } else {
          resolve();
        }
      };
      requestAnimationFrame(step);
    });

    if (recorder.state !== 'inactive') recorder.stop();
    stream.getTracks().forEach((tr) => tr.stop());

    this.camera.position.copy(savedPos);
    this.controls.target.copy(savedTarget);
    this.camera.lookAt(savedTarget);
    this.controls.enabled = savedEnabled;
    this.controls.update();
    this.drawFrameNow();

    return done;
  }

  /**
   * Renders a crisp 2×2 architectural orthographic + perspective contact sheet
   * (Perspective, Front Elevation, Side Elevation, Top Plan) as a PNG Blob.
   */
  async captureFourViewContactSheet(title: string): Promise<Blob | null> {
    if (this.disposed || !this.compiled) return null;

    const savedPos = this.camera.position.clone();
    const savedTarget = this.controls.target.clone();
    const savedAspect = this.camera.aspect;

    const sheetW = 1024;
    const sheetH = 768;
    const headerH = 44;
    const pad = 12;
    const cellW = Math.floor((sheetW - pad * 3) / 2);
    const cellH = Math.floor((sheetH - headerH - pad * 3) / 2);

    const out = document.createElement('canvas');
    out.width = sheetW;
    out.height = sheetH;
    const ctx = out.getContext('2d');
    if (!ctx) return null;

    const dark = this.darkTheme;
    ctx.fillStyle = dark ? '#111111' : '#F6F5F2';
    ctx.fillRect(0, 0, sheetW, sheetH);

    ctx.fillStyle = dark ? '#F2F2F2' : '#171717';
    ctx.font = '600 14px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    ctx.fillText(title.slice(0, 56), pad, 27);

    const b = this.compiled.telemetry.bounds;
    const metaText = `${b.width}m × ${b.depth}m × ${b.height}m  ·  ${this.compiled.telemetry.partCount} parts  ·  ${this.compiled.telemetry.triangleCount} tris`;
    ctx.fillStyle = dark ? '#A0A0A0' : '#5E5E5E';
    ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    const mw = ctx.measureText(metaText).width;
    ctx.fillText(metaText, sheetW - mw - pad, 27);

    ctx.fillStyle = dark ? 'rgba(255,255,255,0.12)' : 'rgba(23,23,23,0.12)';
    ctx.fillRect(0, headerH - 1, sheetW, 1);

    const views: Array<{ preset: CadCameraPreset; label: string; col: number; row: number }> = [
      { preset: 'iso', label: '01 · PERSPECTIVE', col: 0, row: 0 },
      { preset: 'front', label: '02 · FRONT ELEVATION', col: 1, row: 0 },
      { preset: 'side', label: '03 · SIDE ELEVATION', col: 0, row: 1 },
      { preset: 'top', label: '04 · PLAN VIEW', col: 1, row: 1 },
    ];

    this.camera.aspect = cellW / cellH;
    this.camera.updateProjectionMatrix();

    for (const v of views) {
      this.setCameraPreset(v.preset);
      this.drawFrameNow();
      const x = pad + v.col * (cellW + pad);
      const y = headerH + pad + v.row * (cellH + pad);
      ctx.drawImage(this.renderer.domElement, x, y, cellW, cellH);

      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.16)' : 'rgba(23,23,23,0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, cellW - 1, cellH - 1);

      ctx.fillStyle = dark ? 'rgba(17,17,17,0.82)' : 'rgba(255,255,255,0.86)';
      ctx.fillRect(x + 8, y + 8, 152, 22);
      ctx.fillStyle = dark ? '#F2F2F2' : '#171717';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(v.label, x + 15, y + 22);
    }

    this.camera.aspect = savedAspect;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(savedPos);
    this.controls.target.copy(savedTarget);
    this.controls.update();
    this.drawFrameNow();

    return new Promise((resolve) => {
      out.toBlob((blob) => resolve(blob), 'image/png');
    });
  }

  getRenderCount(): number {
    return this.renderCount;
  }

  private applyEnvironmentTheme(): void {
    const dark = this.darkTheme;
    let bgHex: string;

    if (this.lightingPreset === 'arrakis') {
      bgHex = dark ? '#1a1815' : '#ece7de';
      this.sunLight.color.set('#ffe2b8');
      this.sunLight.intensity = dark ? 2.65 : 2.35;
      this.sunLight.position.set(34, 30, 26);
      this.hemiLight.color.set(dark ? '#d2dce8' : '#ffffff');
      this.hemiLight.groundColor.set(dark ? '#7a654b' : '#b8a48b');
      this.hemiLight.intensity = dark ? 0.82 : 1.05;
      this.rimLight.color.set('#c4d4e6');
      this.rimLight.intensity = 0.65;
    } else if (this.lightingPreset === 'clay') {
      bgHex = dark ? '#171717' : '#f1f1ef';
      this.sunLight.color.set('#ffffff');
      this.sunLight.intensity = 2.05;
      this.sunLight.position.set(24, 38, 28);
      this.hemiLight.color.set('#f5f7fa');
      this.hemiLight.groundColor.set('#6e6e6e');
      this.hemiLight.intensity = 1.0;
      this.rimLight.color.set('#e0e6ed');
      this.rimLight.intensity = 0.55;
    } else if (this.lightingPreset === 'noir') {
      // Dramatic high-contrast architectural silhouette studio lighting
      bgHex = '#0d0e11';
      this.sunLight.color.set('#ffd9b0');
      this.sunLight.intensity = 3.15;
      this.sunLight.position.set(38, 22, 16);
      this.hemiLight.color.set('#364152');
      this.hemiLight.groundColor.set('#141312');
      this.hemiLight.intensity = 0.34;
      this.rimLight.color.set('#9ec5f0');
      this.rimLight.position.set(-34, 24, -28);
      this.rimLight.intensity = 1.45;
    } else if (this.lightingPreset === 'wireframe') {
      bgHex = dark ? '#111111' : '#f7f7f5';
      this.sunLight.color.set('#ffffff');
      this.sunLight.intensity = 1.2;
      this.hemiLight.intensity = 0.9;
      this.rimLight.intensity = 0.4;
    } else {
      bgHex = dark ? '#161513' : '#efede8';
      this.sunLight.color.set('#fff0da');
      this.sunLight.intensity = 2.35;
      this.hemiLight.intensity = 0.95;
      this.rimLight.intensity = 0.6;
    }

    const bgColor = new THREE.Color(bgHex);
    this.scene.background = bgColor;
    this.scene.fog = new THREE.Fog(bgColor, 85, 210);
    this.renderer.localClippingEnabled = this.lightingPreset === 'section';
    this.updateSectionPlaneTransform();
  }

  private updateSectionPlaneTransform(): void {
    const b = this.compiled?.telemetry.bounds ?? { width: 26, height: 22, depth: 26 };
    const c = this.compiled?.center ?? [0, b.height * 0.5, 0];

    if (this.sectionAxis === 'y') {
      const cutY = Math.max(0.4, b.height * this.sectionRatio);
      this.sectionPlane.set(new THREE.Vector3(0, -1, 0), cutY);
      if (this.sectionFrame) {
        this.sectionFrame.visible = this.lightingPreset === 'section';
        this.sectionFrame.rotation.set(0, 0, 0);
        this.sectionFrame.position.set(c[0], cutY + 0.02, c[2]);
      }
    } else if (this.sectionAxis === 'x') {
      const minX = c[0] - b.width * 0.5;
      const cutX = minX + b.width * this.sectionRatio;
      this.sectionPlane.set(new THREE.Vector3(-1, 0, 0), cutX);
      if (this.sectionFrame) {
        this.sectionFrame.visible = this.lightingPreset === 'section';
        this.sectionFrame.rotation.set(0, 0, Math.PI * 0.5);
        this.sectionFrame.position.set(cutX + 0.02, c[1], c[2]);
      }
    } else {
      const minZ = c[2] - b.depth * 0.5;
      const cutZ = minZ + b.depth * this.sectionRatio;
      this.sectionPlane.set(new THREE.Vector3(0, 0, -1), cutZ);
      if (this.sectionFrame) {
        this.sectionFrame.visible = this.lightingPreset === 'section';
        this.sectionFrame.rotation.set(Math.PI * 0.5, 0, 0);
        this.sectionFrame.position.set(c[0], c[1], cutZ + 0.02);
      }
    }
  }

  private disposeGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material;
        const disposeMat = (m: THREE.Material) => {
          const spriteMat = m as THREE.SpriteMaterial;
          if (spriteMat.map && spriteMat.map !== this.stoneTex && spriteMat.map !== this.shadowDiscTex) {
            spriteMat.map.dispose();
          }
          m.dispose();
        };
        if (Array.isArray(mat)) mat.forEach(disposeMat);
        else if (mat) disposeMat(mat);
      });
    }
  }

  private rebuildDimensions(): void {
    this.disposeGroup(this.dimsGroup);
    if (!this.showDimensions || !this.compiled) return;

    const b = this.compiled.telemetry.bounds;
    const c = this.compiled.center;
    const minX = c[0] - b.width * 0.5;
    const maxX = c[0] + b.width * 0.5;
    const minY = Math.max(0, c[1] - b.height * 0.5);
    const maxY = minY + b.height;
    const minZ = c[2] - b.depth * 0.5;
    const maxZ = c[2] + b.depth * 0.5;
    const gap = Math.max(1.4, this.compiled.boundingRadius * 0.14);
    const tick = Math.max(0.45, gap * 0.34);

    const isNoir = this.lightingPreset === 'noir';
    const dark = this.darkTheme || isNoir;
    const lineMat = new THREE.LineBasicMaterial({
      color: dark ? 0xededed : 0x1a1a1a,
      transparent: true,
      opacity: 0.72,
    });

    const addSeg = (a: THREE.Vector3, d: THREE.Vector3) => {
      const geo = new THREE.BufferGeometry().setFromPoints([a, d]);
      this.dimsGroup.add(new THREE.Line(geo, lineMat.clone()));
    };

    // Width (X) line along front edge
    const wz = maxZ + gap;
    addSeg(new THREE.Vector3(minX, 0.06, wz), new THREE.Vector3(maxX, 0.06, wz));
    addSeg(new THREE.Vector3(minX, 0.06, wz - tick), new THREE.Vector3(minX, 0.06, wz + tick));
    addSeg(new THREE.Vector3(maxX, 0.06, wz - tick), new THREE.Vector3(maxX, 0.06, wz + tick));

    // Depth (Z) line along right edge
    const dx = maxX + gap;
    addSeg(new THREE.Vector3(dx, 0.06, minZ), new THREE.Vector3(dx, 0.06, maxZ));
    addSeg(new THREE.Vector3(dx - tick, 0.06, minZ), new THREE.Vector3(dx + tick, 0.06, minZ));
    addSeg(new THREE.Vector3(dx - tick, 0.06, maxZ), new THREE.Vector3(dx + tick, 0.06, maxZ));

    // Height (Y) vertical pole at front-right corner
    addSeg(new THREE.Vector3(dx, minY, maxZ), new THREE.Vector3(dx, maxY, maxZ));
    addSeg(new THREE.Vector3(dx - tick, minY, maxZ), new THREE.Vector3(dx + tick, minY, maxZ));
    addSeg(new THREE.Vector3(dx - tick, maxY, maxZ), new THREE.Vector3(dx + tick, maxY, maxZ));

    lineMat.dispose();

    const badgeScale = Math.max(3.6, this.compiled.boundingRadius * 0.24);
    const wSprite = createDimensionBadgeSprite(`W ${b.width}m`, dark);
    wSprite.scale.set(badgeScale, badgeScale * 0.25, 1);
    wSprite.position.set(c[0], 0.9, wz + gap * 0.35);
    this.dimsGroup.add(wSprite);

    const dSprite = createDimensionBadgeSprite(`D ${b.depth}m`, dark);
    dSprite.scale.set(badgeScale, badgeScale * 0.25, 1);
    dSprite.position.set(dx + gap * 0.45, 0.9, c[2]);
    this.dimsGroup.add(dSprite);

    const hSprite = createDimensionBadgeSprite(`H ${b.height}m`, dark);
    hSprite.scale.set(badgeScale, badgeScale * 0.25, 1);
    hSprite.position.set(dx + gap * 0.55, (minY + maxY) * 0.5, maxZ);
    this.dimsGroup.add(hSprite);
  }

  private rebuildGround(): void {
    this.disposeGroup(this.groundGroup);
    const radius = Math.max(18, (this.compiled?.boundingRadius ?? 18) * 1.9);
    const dark = this.darkTheme || this.lightingPreset === 'noir';

    const shadowGeo = new THREE.PlaneGeometry(radius * 2.2, radius * 2.2);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowDiscTex,
      transparent: true,
      opacity: this.lightingPreset === 'wireframe' ? 0.14 : dark ? 0.72 : 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });
    this.shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowPlane.position.y = -0.02;
    this.groundGroup.add(this.shadowPlane);

    const gridSize = Math.ceil((radius * 2.4) / 4) * 4;
    const divisions = Math.max(12, Math.min(36, Math.round(gridSize / 2)));
    const major = dark ? 0x35322d : 0xc7c2b8;
    const minor = dark ? 0x24221f : 0xdcd7ce;
    this.gridHelper = new THREE.GridHelper(gridSize, divisions, major, minor);
    this.gridHelper.position.y = -0.03;
    const gridMat = this.gridHelper.material;
    if (Array.isArray(gridMat)) {
      gridMat.forEach((m) => {
        m.transparent = true;
        m.opacity = this.lightingPreset === 'wireframe' ? 0.55 : this.lightingPreset === 'noir' ? 0.26 : 0.42;
      });
    } else {
      gridMat.transparent = true;
      gridMat.opacity = this.lightingPreset === 'wireframe' ? 0.55 : this.lightingPreset === 'noir' ? 0.26 : 0.42;
    }
    this.groundGroup.add(this.gridHelper);

    const b = this.compiled?.telemetry.bounds ?? { width: 26, height: 22, depth: 26 };
    const span = Math.max(b.width, b.depth, b.height) * 0.58;
    const framePts = [
      new THREE.Vector3(-span, 0, -span),
      new THREE.Vector3(span, 0, -span),
      new THREE.Vector3(span, 0, span),
      new THREE.Vector3(-span, 0, span),
    ];
    const frameGeo = new THREE.BufferGeometry().setFromPoints(framePts);
    const frameMat = new THREE.LineBasicMaterial({
      color: dark ? 0xf5f5f5 : 0x171717,
      transparent: true,
      opacity: 0.72,
    });
    this.sectionFrame = new THREE.LineLoop(frameGeo, frameMat);
    this.groundGroup.add(this.sectionFrame);
    this.updateSectionPlaneTransform();
  }

  private rebuildModelMeshes(): void {
    this.disposeGroup(this.modelGroup);
    if (!this.compiled) return;

    const isWire = this.lightingPreset === 'wireframe';
    const isClay = this.lightingPreset === 'clay';
    const isSection = this.lightingPreset === 'section';
    const isNoir = this.lightingPreset === 'noir';
    const clippingPlanes = isSection ? [this.sectionPlane] : [];

    for (const part of this.compiled.parts) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(part.uvs, 2));
      geo.computeBoundingSphere();

      const paletteEntry = CAD_MATERIAL_PALETTE[part.material] ?? CAD_MATERIAL_PALETTE.sandstone;
      const isDiffAdded = this.diffActive && this.diffAddedIds.has(part.id);
      const isDiffModified = this.diffActive && !isDiffAdded && this.diffModifiedIds.has(part.id);
      const isDiffMuted = this.diffActive && !isDiffAdded && !isDiffModified;
      const isSelectedPart = this.selectedPartId === part.id;
      const isGlass = part.material === 'glass';
      let mat: THREE.Material;

      if (isWire) {
        mat = new THREE.MeshStandardMaterial({
          color: isDiffAdded
            ? '#d99b43'
            : isDiffModified
              ? '#7ca7c8'
              : isSelectedPart
                ? '#d99b43'
                : this.darkTheme
                  ? '#202020'
                  : '#ecebe7',
          roughness: 0.9,
          metalness: 0.05,
          transparent: true,
          opacity: isDiffAdded || isDiffModified || isSelectedPart ? 0.58 : 0.36,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        });
      } else if (isDiffMuted) {
        mat = new THREE.MeshStandardMaterial({
          color: this.darkTheme ? '#45433f' : '#c9c6bf',
          roughness: 0.92,
          metalness: 0.02,
          transparent: true,
          opacity: 0.44,
          clippingPlanes,
          side: isSection ? THREE.DoubleSide : THREE.FrontSide,
        });
      } else if (isClay) {
        mat = new THREE.MeshStandardMaterial({
          color: isDiffAdded ? '#e0b36a' : isDiffModified ? '#9ec0d9' : '#dad6ce',
          emissive: isDiffAdded
            ? new THREE.Color('#b87920')
            : isDiffModified
              ? new THREE.Color('#3b6a8c')
              : isSelectedPart
                ? new THREE.Color('#8c7a5b')
                : new THREE.Color('#000000'),
          emissiveIntensity: isDiffAdded ? 0.28 : isDiffModified ? 0.22 : isSelectedPart ? 0.24 : 0,
          roughness: 0.88,
          metalness: 0.02,
          map: this.stoneTex,
          clippingPlanes,
          side: isSection ? THREE.DoubleSide : THREE.FrontSide,
        });
      } else {
        const useTex =
          part.material !== 'brass' &&
          part.material !== 'obsidian' &&
          part.material !== 'glass' &&
          part.material !== 'anodized';
        mat = new THREE.MeshStandardMaterial({
          color: part.color || paletteEntry.color,
          emissive: isDiffAdded
            ? new THREE.Color('#c88a2e')
            : isDiffModified
              ? new THREE.Color('#4a83ad')
              : isSelectedPart
                ? new THREE.Color('#a68f68')
                : new THREE.Color('#000000'),
          emissiveIntensity: isDiffAdded ? 0.36 : isDiffModified ? 0.28 : isSelectedPart ? 0.22 : 0,
          roughness: paletteEntry.roughness,
          metalness: paletteEntry.metalness,
          map: useTex ? this.stoneTex : null,
          transparent: isGlass,
          opacity: paletteEntry.opacity ?? 1,
          depthWrite: !isGlass,
          clippingPlanes,
          side: isSection || isGlass ? THREE.DoubleSide : THREE.FrontSide,
        });
      }

      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !this.isSoftwareGl && !isWire && !isDiffMuted && !isGlass;
      mesh.receiveShadow = !this.isSoftwareGl && !isWire;
      mesh.userData = {
        partId: part.id,
        partLabel: part.label,
      };
      this.modelGroup.add(mesh);

      const edgesGeo = new THREE.EdgesGeometry(geo, 20);
      const edgesMat = new THREE.LineBasicMaterial({
        color: isSelectedPart
          ? 0xf5d48e
          : isDiffAdded
            ? 0xf0b254
            : isDiffModified
              ? 0x8ec5ea
              : isWire
                ? this.darkTheme
                  ? 0xf2f2f2
                  : 0x171717
                : isNoir
                  ? 0x3b414c
                  : this.darkTheme
                    ? 0x141210
                    : 0x2a2722,
        transparent: true,
        opacity: isSelectedPart
          ? 0.95
          : isDiffAdded || isDiffModified
            ? 0.96
            : isDiffMuted
              ? 0.16
              : isWire
                ? 0.85
                : isNoir
                  ? 0.42
                  : isClay
                    ? 0.28
                    : 0.24,
        clippingPlanes,
      });
      const edges = new THREE.LineSegments(edgesGeo, edgesMat);
      this.modelGroup.add(edges);
    }
  }

  requestRender(): void {
    if (this.disposed || this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.drawFrameNow();
    });
  }

  private schedulePosterSnapshot(): void {
    if (!this.onPosterFrame || !this.posterDirty || !this.compiled || this.disposed) return;
    this.posterDirty = false;
    if (this.posterTimer) clearTimeout(this.posterTimer);
    this.posterTimer = setTimeout(() => {
      this.posterTimer = null;
      if (this.disposed || !this.onPosterFrame || !this.compiled) return;
      try {
        // Re-render synchronously in the same turn so the drawing buffer is guaranteed populated (never black)
        this.renderer.render(this.scene, this.camera);
        const url = this.renderer.domElement.toDataURL('image/jpeg', 0.84);
        if (url && url.startsWith('data:image/')) {
          this.onPosterFrame(url);
        }
      } catch {
        // Ignore security/context edge cases
      }
    }, 120);
  }

  private drawFrameNow(): void {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
    this.renderCount += 1;

    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext();
      if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
        const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        if (fence) gl.deleteSync(fence);
      } else {
        gl.flush();
      }
    }

    this.schedulePosterSnapshot();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.posterTimer) {
      clearTimeout(this.posterTimer);
      this.posterTimer = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.controls.removeEventListener('change', this.onControlsChange);
    this.controls.dispose();
    this.disposeGroup(this.modelGroup);
    this.disposeGroup(this.groundGroup);
    this.disposeGroup(this.dimsGroup);
    this.stoneTex.dispose();
    this.shadowDiscTex.dispose();
    this.envMap?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
