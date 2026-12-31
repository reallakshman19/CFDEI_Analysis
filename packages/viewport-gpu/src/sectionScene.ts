import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export type SectionPoint = [number, number, number];
export interface SectionHardwareHints {
  flanges?: boolean;
  supports?: boolean;
  flow?: { a: SectionPoint; b: SectionPoint };
  valveAt?: { p: SectionPoint; dir: SectionPoint; bodyOd: number };
  weldBeadAt?: { p: SectionPoint; od: number };
  wallHeaderAt?: { p: SectionPoint; dir: SectionPoint; size: number };
  flangeSpecs?: { flangeOdMm: number; boltCircleMm: number; flangeThicknessMm: number; numBolts: number };
}

export type SectionScene = {
  name: string;
  nodes: { id: string; p: SectionPoint }[];
  segments: { id: string; a: SectionPoint; b: SectionPoint; od: number; tip: number; bore: number }[];
  arc?: { r: number; angle: number; plane: string };
  marker?: SectionPoint;
  hardware?: SectionHardwareHints;
};

export interface SectionViewOptions {
  showGrid?: boolean;
  showHardware?: boolean;
  showFlow?: boolean;
}

/** Draw rich CAD piping hardware and studio grid directly without solver side effects. */
export function sectionViewer(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new T.Scene();
  scene.background = new T.Color(0x0b1526);

  const hemi = new T.HemisphereLight(0xf1f6ff, 0x1e293b, 1.35);
  const key = new T.DirectionalLight(0xffffff, 1.85);
  key.position.set(4, 7, 5);
  const rim = new T.DirectionalLight(0x93c5fd, 0.85);
  rim.position.set(-4, 3, -5);
  const group = new T.Group();
  const envGroup = new T.Group();
  scene.add(group, envGroup, hemi, key, rim);

  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.0001, 200);
  const controls = new OrbitControls(camera, canvas);
  const render = () => renderer.render(scene, camera);

  let extent = 1;
  let lastModel: SectionScene | null = null;
  let opts: Required<SectionViewOptions> = { showGrid: true, showHardware: true, showFlow: true };

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!(w && h)) return;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.right = extent * Math.max(1, aspect);
    camera.left = -camera.right;
    camera.top = extent * Math.max(1, 1 / aspect);
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    render();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  controls.addEventListener("change", render);

  const mat = (color: number, metal = 0.35, rough = 0.36, opacity = 1) =>
    new T.MeshStandardMaterial({
      color,
      metalness: metal,
      roughness: rough,
      side: T.DoubleSide,
      transparent: opacity < 1,
      opacity,
    });
  const mSteel = mat(0x52a8d8, 0.48, 0.34);
  const mBranch = mat(0xf59e0b, 0.35, 0.38);
  const mInner = mat(0x162944, 0.25, 0.6);
  const mFace = mat(0xdce8f4, 0.55, 0.32);
  const mFlange = mat(0x94a3b8, 0.65, 0.28);
  const mBolt = mat(0xf1f5f9, 0.75, 0.24);
  const mGasket = mat(0x1e293b, 0.15, 0.8);
  const mSupport = mat(0xd97706, 0.32, 0.48);
  const mFlow = mat(0x22c55e, 0.15, 0.45, 0.82);
  const mValve = mat(0x14b8a6, 0.42, 0.35);
  const mMarker = mat(0xf43f5e, 0.25, 0.4);

  const disposeGroup = (g: T.Group) => {
    g.traverse((obj) => {
      if (obj instanceof T.Mesh || obj instanceof T.LineSegments) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else if (obj.material && ![mSteel, mBranch, mInner, mFace, mFlange, mBolt, mGasket, mSupport, mFlow, mValve, mMarker].includes(obj.material as T.MeshStandardMaterial)) {
          (obj.material as T.Material).dispose();
        }
      }
    });
    g.clear();
  };

  function addFlangeAt(parent: T.Group, p: T.Vector3, dir: T.Vector3, pipeOd: number, specs?: SectionHardwareHints["flangeSpecs"]) {
    const flgOd = specs ? specs.flangeOdMm / 1000 : Math.max(pipeOd * 1.55, pipeOd + 0.045);
    const thick = specs ? Math.max(0.014, specs.flangeThicknessMm / 1000) : Math.max(0.016, pipeOd * 0.12);
    const boltCircle = specs ? specs.boltCircleMm / 1000 : (pipeOd + flgOd) * 0.5;
    const nBolts = specs?.numBolts ?? 8;
    const flg = new T.Group();
    flg.position.copy(p);
    flg.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.clone().normalize());
    flg.add(new T.Mesh(new T.CylinderGeometry(flgOd / 2, flgOd / 2, thick, 36), mFlange));
    const neck = new T.Mesh(new T.CylinderGeometry(pipeOd * 0.52, (pipeOd + flgOd) * 0.3, thick * 1.1, 32), mFlange);
    neck.position.y = thick * 0.9;
    flg.add(neck);
    const gsk = new T.Mesh(new T.CylinderGeometry(pipeOd * 0.62, pipeOd * 0.62, thick * 0.18, 32), mGasket);
    gsk.position.y = -thick * 0.55;
    flg.add(gsk);
    const studR = Math.max(0.004, (flgOd - pipeOd) * 0.08);
    const studGeo = new T.CylinderGeometry(studR, studR, thick * 1.65, 10);
    for (let i = 0; i < nBolts; i += 1) {
      const a = (i / nBolts) * Math.PI * 2;
      const stud = new T.Mesh(studGeo, mBolt);
      stud.position.set(Math.cos(a) * (boltCircle / 2), 0, Math.sin(a) * (boltCircle / 2));
      flg.add(stud);
    }
    parent.add(flg);
  }

  function addSupportSaddle(parent: T.Group, p: T.Vector3, od: number, floorY: number) {
    const h = Math.max(od * 0.35, Math.min(od * 1.4, p.y - floorY));
    const post = new T.Mesh(new T.BoxGeometry(od * 0.5, h, od * 0.8), mSupport);
    post.position.set(p.x, p.y - od * 0.35 - h / 2, p.z);
    const foot = new T.Mesh(new T.BoxGeometry(od * 0.9, Math.max(0.012, od * 0.12), od * 1.1), mFlange);
    foot.position.set(p.x, p.y - od * 0.35 - h, p.z);
    parent.add(post, foot);
  }

  function addValveBody(parent: T.Group, v: NonNullable<SectionHardwareHints["valveAt"]>) {
    const grp = new T.Group();
    grp.position.set(...v.p);
    grp.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(...v.dir).normalize());
    const r = v.bodyOd / 2;
    const neckR = r * 0.62;
    const endFlgR = r * 0.94;
    grp.add(new T.Mesh(new T.CylinderGeometry(r * 0.72, r * 0.72, r * 1.1, 24), mValve));
    for (const sign of [-1, 1]) {
      const neck = new T.Mesh(new T.CylinderGeometry(sign > 0 ? neckR : r * 0.7, sign > 0 ? r * 0.7 : neckR, r * 0.52, 20), mValve);
      neck.position.y = sign * r * 0.8;
      const flg = new T.Mesh(new T.CylinderGeometry(endFlgR, endFlgR, Math.max(0.012, r * 0.16), 28), mFlange);
      flg.position.y = sign * r * 1.08;
      grp.add(neck, flg);
    }
    const bonnet = new T.Mesh(new T.CylinderGeometry(r * 0.24, r * 0.4, r * 0.65, 20), mValve);
    bonnet.position.set(r * 0.72, 0, 0);
    bonnet.rotation.z = -Math.PI / 2;
    const bonFlg = new T.Mesh(new T.CylinderGeometry(r * 0.44, r * 0.44, r * 0.14, 24), mFlange);
    bonFlg.position.set(r * 1.06, 0, 0);
    bonFlg.rotation.z = -Math.PI / 2;
    const stem = new T.Mesh(new T.CylinderGeometry(r * 0.08, r * 0.08, r * 0.58, 12), mBolt);
    stem.position.set(r * 1.38, 0, 0);
    stem.rotation.z = -Math.PI / 2;
    const wheel = new T.Mesh(new T.TorusGeometry(r * 0.55, Math.max(0.006, r * 0.08), 12, 28), mBranch);
    wheel.position.set(r * 1.66, 0, 0);
    wheel.rotation.y = Math.PI / 2;
    grp.add(bonnet, bonFlg, stem, wheel);
    parent.add(grp);
  }

  function addFlowArrow(parent: T.Group, aPt: T.Vector3, bPt: T.Vector3, od: number) {
    const delta = bPt.clone().sub(aPt);
    const len = delta.length();
    if (!(len > 1e-4)) return;
    const dir = delta.normalize();
    const arrowLen = Math.min(len * 0.45, Math.max(od * 2.2, 0.25));
    const mid = aPt.clone().lerp(bPt, 0.5);
    mid.y += od * 1.05;
    const grp = new T.Group();
    grp.position.copy(mid);
    grp.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
    const shaft = new T.Mesh(new T.CylinderGeometry(od * 0.09, od * 0.09, arrowLen * 0.72, 12), mFlow);
    shaft.position.y = -arrowLen * 0.14;
    const head = new T.Mesh(new T.ConeGeometry(od * 0.22, arrowLen * 0.32, 14), mFlow);
    head.position.y = arrowLen * 0.36;
    grp.add(shaft, head);
    parent.add(grp);
  }

  function view(direction: SectionPoint) {
    camera.position.set(...direction).normalize().multiplyScalar(extent * 4.8);
    camera.zoom = 1;
    camera.far = Math.max(30, extent * 25);
    controls.target.set(0, 0, 0);
    controls.update();
    resize();
  }
  view([1, 0.65, 1.8]);

  function rebuild() {
    const model = lastModel;
    if (!model) return;
    const direction = camera.position.clone().sub(controls.target).normalize().toArray() as SectionPoint;
    disposeGroup(group);
    disposeGroup(envGroup);
    group.position.set(0, 0, 0);

    let maxOd = 0.05;
    for (const seg of model.segments) {
      const { a, b, od, tip, bore, id } = seg;
      const start = new T.Vector3(...a);
      const end = new T.Vector3(...b);
      const axis = end.clone().sub(start);
      const length = axis.length();
      if (!length || !Number.isFinite(length + od + tip + bore)) continue;
      maxOd = Math.max(maxOd, od, tip);
      const mesh = new T.Group();
      mesh.name = id;
      group.add(mesh);
      const valid = bore > 0 && bore < Math.min(od, tip);
      const outside = id === "branch" || id === "tip" ? mBranch : mSteel;

      if (model.arc) {
        const { r, angle, plane } = model.arc;
        const elbow = new T.Group();
        elbow.position.y = r;
        elbow.rotation.z = -Math.PI / 2;
        mesh.add(elbow);
        elbow.add(new T.Mesh(new T.TorusGeometry(r, od / 2, 40, 80, angle), outside));
        if (valid) elbow.add(new T.Mesh(new T.TorusGeometry(r, bore / 2, 36, 80, angle), mInner));
        for (const t of [0, angle]) {
          const ring = new T.Mesh(new T.RingGeometry(valid ? bore / 2 : 0, od / 2, 40), mFace);
          ring.position.set(r * Math.cos(t), r * Math.sin(t), 0);
          ring.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(-Math.sin(t), Math.cos(t), 0));
          elbow.add(ring);
        }
        if (plane === "XZ") mesh.rotation.x = Math.PI / 2;
        if (plane === "YZ") mesh.quaternion.setFromAxisAngle(new T.Vector3(1, 1, 1).normalize(), (2 * Math.PI) / 3);
      } else {
        const unitAxis = axis.clone().normalize();
        mesh.position.copy(start.clone().lerp(end, 0.5));
        mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), unitAxis);
        mesh.add(new T.Mesh(new T.CylinderGeometry(tip / 2, od / 2, length, 44, 1, true), outside));
        if (valid) mesh.add(new T.Mesh(new T.CylinderGeometry(bore / 2, bore / 2, length, 40, 1, true), mInner));
        for (const sign of [-1, 1]) {
          const ring = new T.Mesh(new T.RingGeometry(valid ? bore / 2 : 0, (sign > 0 ? tip : od) / 2, 44), mFace);
          ring.rotation.x = Math.PI / 2;
          ring.position.y = sign * (length / 2);
          mesh.add(ring);
        }
      }
    }

    if (opts.showHardware && model.segments.length > 0) {
      const hw = model.hardware;
      if (hw?.flanges && !model.arc) {
        const s0 = model.segments[0];
        const sLast = model.segments[model.segments.length - 1];
        const d0 = new T.Vector3(...s0.b).sub(new T.Vector3(...s0.a)).normalize();
        addFlangeAt(group, new T.Vector3(...s0.a), d0.negate(), s0.od, hw.flangeSpecs);
        if (model.name !== "thermowell_ei_t4" && model.name !== "thermowell_ptc193" && model.name !== "sbc") {
          const d1 = new T.Vector3(...sLast.b).sub(new T.Vector3(...sLast.a)).normalize();
          addFlangeAt(group, new T.Vector3(...sLast.b), d1, sLast.tip, hw.flangeSpecs);
        }
      }
      if (hw?.wallHeaderAt) {
        const wh = hw.wallHeaderAt;
        const plate = new T.Mesh(new T.BoxGeometry(Math.max(0.014, wh.size * 0.08), wh.size, wh.size), mFlange);
        plate.position.set(...wh.p);
        plate.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), new T.Vector3(...wh.dir).normalize());
        group.add(plate);
      }
      if (hw?.valveAt) addValveBody(group, hw.valveAt);
      if (hw?.weldBeadAt) {
        const wb = hw.weldBeadAt;
        const collar = new T.Mesh(new T.TorusGeometry(wb.od * 0.52, Math.max(0.008, wb.od * 0.055), 14, 32), mBranch);
        collar.position.set(...wb.p);
        collar.rotation.x = Math.PI / 2;
        group.add(collar);
      }
    }

    if (model.marker) {
      const mark = new T.Mesh(new T.SphereGeometry(maxOd * (model.name === "bs7608_fatigue" ? 0.11 : 0.35), 24, 16), mMarker);
      mark.position.set(...model.marker);
      group.add(mark);
    }

    const box = new T.Box3().setFromObject(group);
    const center = box.getCenter(new T.Vector3());
    group.position.copy(center).negate();
    const sizeVec = box.getSize(new T.Vector3());
    const span = Math.max(0.08, sizeVec.length());
    const floorWorldY = box.min.y - center.y - Math.max(0.04, maxOd * 0.4);
    const floorGroupY = box.min.y - Math.max(0.04, maxOd * 0.4);

    if (opts.showHardware && model.hardware?.supports && !model.arc && model.segments.length > 0) {
      const s0 = model.segments[0];
      addSupportSaddle(group, new T.Vector3(...s0.a), s0.od, floorGroupY);
    }
    if (opts.showFlow && model.hardware?.flow) {
      addFlowArrow(group, new T.Vector3(...model.hardware.flow.a), new T.Vector3(...model.hardware.flow.b), maxOd);
    }

    extent = Math.max(0.05, span * 0.62);
    if (opts.showGrid) {
      const gridSize = Math.max(1, Math.ceil(span * 2.4));
      const grid = new T.GridHelper(gridSize, 16, 0x334155, 0x1e293b);
      grid.position.y = floorWorldY;
      const axes = new T.AxesHelper(Math.max(0.15, span * 0.32));
      axes.position.set(-gridSize * 0.42, floorWorldY + 0.002, gridSize * 0.42);
      envGroup.add(grid, axes);
    }

    view(direction);
  }

  return {
    draw(model: SectionScene) {
      lastModel = model;
      rebuild();
    },
    setOptions(next: SectionViewOptions) {
      opts = { ...opts, ...next };
      rebuild();
    },
    view,
    dispose() {
      observer.disconnect();
      controls.dispose();
      disposeGroup(group);
      disposeGroup(envGroup);
      for (const m of [mSteel, mBranch, mInner, mFace, mFlange, mBolt, mGasket, mSupport, mFlow, mValve, mMarker]) m.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
