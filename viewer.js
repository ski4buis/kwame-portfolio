import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export async function startViewer() {
  const stage = document.getElementById('stage');
  const status = document.getElementById('viewer-status');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  try {
    const gltf = await loader.loadAsync('skyforge-x4.glb', progress => {
      if (progress.total) status.textContent = 'Loading the 3D assembly… ' + Math.round(100 * progress.loaded / progress.total) + '%';
    });
    mountModel(gltf.scene, renderer, stage, reduced);
  } catch (error) {
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
    document.getElementById('poster').hidden = false;
    document.getElementById('viewer-tools').hidden = true;
    throw error;
  }
}

function mountModel(model, renderer, stage, reduced) {
  const canvas = renderer.domElement;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  const scene = new THREE.Scene();
  const room = new RoomEnvironment();
  const environment = new THREE.PMREMGenerator(renderer);
  scene.environment = environment.fromScene(room, 0.04).texture;
  environment.dispose();
  room.dispose();
  const camera = new THREE.PerspectiveCamera(32, 1, .01, 20);
  const key = new THREE.DirectionalLight(0xffffff, 2);
  key.position.set(1, 2, -1.5);
  scene.add(key, new THREE.HemisphereLight(0xebf2ff, 0x293b47, .9), model);
  const root = model.children.length === 1 ? model.children[0] : model;
  const parts = [...root.children];
  // The CAD exporter emits separate primitives for faces with the same material.
  // Keep each named part intact for subsystem selection and exploded views.
  for (const part of parts) {
    const faces = part.children;
    if (faces.length < 2 || !faces.every(face => face.isMesh && face.material === faces[0].material)) continue;
    const geometry = mergeGeometries(faces.map(face => face.geometry));
    if (!geometry) continue;
    const merged = new THREE.Mesh(geometry, faces[0].material);
    merged.name = part.name + '_surface';
    part.clear();
    part.add(merged);
  }
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  /* realistic materials by part name */
  const rules=[
    [/window|lens_inner|radome|diffuser|optical|Multi_coated|lens\b/i,c=>new THREE.MeshPhysicalMaterial({color:c,metalness:0,roughness:.05,transmission:.6,thickness:.004,transparent:true,opacity:.55,clearcoat:1})],
    [/Copper_winding/i,()=>new THREE.MeshStandardMaterial({color:0xb87333,metalness:1,roughness:.32})],
    [/gold/i,()=>new THREE.MeshStandardMaterial({color:0xd4af37,metalness:1,roughness:.25})],
    [/rubber|grommet|gland|dust_cap|harness|cable|conductor|Phase_lead|foot\b|Flexible/i,c=>new THREE.MeshStandardMaterial({color:c,metalness:0,roughness:.85})],
    [/boom|weave|base_plate|stiffener|perimeter_rail|Main_lower_fuselage_tray/i,c=>new THREE.MeshPhysicalMaterial({color:c,metalness:.15,roughness:.42,clearcoat:1,clearcoatRoughness:.18})],
    [/airfoil_blade/i,c=>new THREE.MeshPhysicalMaterial({color:c,metalness:0,roughness:.38,clearcoat:.5})],
    [/screw|bolt|washer|nut|shaft|bearing|race|busbar|fin\b|fin_|hub|clamp|insert|lug|contact|pin|fastener|retainer|adapter|spacer|flange|heat_spreader|lamination|stator|magnet|rotor_bell|Rotor_bell|endbell|carrier|rail|stop|block|riser/i,c=>new THREE.MeshStandardMaterial({color:c,metalness:1,roughness:.3})],
    [/PCB|IC_package|module|BMS/i,c=>new THREE.MeshStandardMaterial({color:c,metalness:.1,roughness:.6})]
  ];

  model.traverse(o=>{if(!o.isMesh)return;
    const name=(o.parent&&o.parent.name)+' '+o.name,c=o.material.color.clone();
    let m=null;for(const [re,f] of rules){if(re.test(name)){m=f(c);break;}}
    o.material=m||new THREE.MeshPhysicalMaterial({color:c,metalness:.05,roughness:.48,clearcoat:.45,clearcoatRoughness:.3});
    });

  /* parts = direct children of the root assembly node */
  const nm=p=>p.name||'';

  /* subsystems */
  const sysOf=n=>/^(MTR|Motor_|Propeller|PWR__|Power_|ESC|BAT)/.test(n)?'propulsion':/^(Avionics|PCB|Flight_controller|IMU|CAM|Camera|Downward|Forward|.*GNSS|Side_status|Side_marker|.*status_light)/.test(n)?'avionics':'airframe';
  const notes={airframe:'The airframe includes the chassis, carbon arms, fuselage shell, and landing gear.',propulsion:'Motors, propellers, speed controllers, wiring, and the battery pack.',avionics:'Flight controller, inertial sensors, satellite receiver, and camera gimbal.'};

  /* explode directions */
  const explodeOf=(n,c)=>{const r=new THREE.Vector3(c.x-center.x,0,c.z-center.z);const rl=r.length();if(rl>1e-4)r.divideScalar(rl);const up=new THREE.Vector3(0,1,0);
    const v=(a,b)=>r.clone().multiplyScalar(a*.7).add(up.clone().multiplyScalar(b*.7));
    if(/Propeller/.test(n))return v(.2,.2);
    if(/^(MTR|Motor_)/.test(n))return v(.2,.07);
    if(/^(ARM|Arm_|PWR__ARM)/.test(n))return v(.1,.0);
    if(/Upper_fuselage|Top_service_hatch|Service_hatch|spine_fairing|GNSS|Hatch_fastener|Upper_shell|SKYFORGE|Top_position/.test(n))return v(0,.34);
    if(/^(Avionics|PCB|Flight_controller|IMU)|Avionics_equipment|Avionics_standoff/.test(n))return v(0,.2);
    if(/^(Power_|PWR__|ESC)/.test(n))return v(.03,.11);
    if(/^BAT/.test(n))return v(0,-.22).add(new THREE.Vector3(0,0,-.08));
    if(/^(CAM|Camera)/.test(n))return v(.1,-.2);
    if(/Landing|Skid/.test(n))return v(.05,-.3);
    if(/Side_panel|side_service_panel|Fuselage_side|Side_/.test(n))return v(.16,.02);
    if(/Front|keel|bumper|Rear|Aft|Forward|Downward/.test(n))return v(.13,-.02);
    return v(.03,0);};
  const info=parts.map(p=>{const b=new THREE.Box3().setFromObject(p),c=b.getCenter(new THREE.Vector3());return {p,home:p.position.clone(),dir:explodeOf(nm(p),c),sys:sysOf(nm(p))};});

  /* rotors: group spinning parts around each motor shaft */
  const rotors=[];
  for(let k=1;k<=4;k++){
    const shaft=parts.find(p=>new RegExp('^MTR'+k+'__.*Motor_shaft').test(nm(p)));if(!shaft)continue;
    const spinRe=new RegExp('^(Propeller_'+k+'_|MTR'+k+'__.*(Rotor_bell|Rotor_magnet|Motor_shaft|Propeller_adapter|Propeller_retaining_nut|Shaft_spacer|inner_race))');
    const pivot=new THREE.Group();pivot.position.set(shaft.position.x,0,shaft.position.z);root.add(pivot);pivot.updateMatrixWorld();
    const spinning=parts.filter(p=>spinRe.test(nm(p)));spinning.forEach(p=>pivot.attach(p));
    const lifts=spinning.filter(p=>/^Propeller/.test(nm(p))).map(p=>({p,h:p.position.clone()}));
    const blades=[];pivot.traverse(o=>{if(o.isMesh&&/airfoil_blade|tip_safety/.test((o.parent&&o.parent.name)+o.name)){o.material=o.material.clone();o.material.transparent=true;blades.push(o);}});
    const bb=new THREE.Box3();spinning.filter(p=>/Propeller/.test(nm(p))).forEach(p=>bb.expandByObject(p));
    const rad=Math.max(bb.max.x-bb.min.x,bb.max.z-bb.min.z)/2;
    const disc=new THREE.Mesh(new THREE.RingGeometry(rad*.12,rad,64),new THREE.MeshBasicMaterial({color:0x9aa7b8,transparent:true,opacity:0,depthWrite:false,side:THREE.DoubleSide}));
    disc.rotation.x=-Math.PI/2;disc.position.y=(bb.min.y+bb.max.y)/2;pivot.add(disc);
    const rinfo=info.find(i=>i.p===shaft);
    rotors.push({pivot,blades,disc,lifts,dir:k%2?1:-1,home:pivot.position.clone(),edir:rinfo?rinfo.dir.clone():new THREE.Vector3()});
    info.forEach(i=>{if(spinning.includes(i.p)){i.inRotor=true;}});
  }

  const home = new THREE.Vector3(.48,.52,-1.28).normalize()
    .multiplyScalar(size.length() * .95).add(center);
  camera.position.copy(home);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(center);
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.update();
  controls.saveState();
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'group');
  canvas.setAttribute('aria-label', 'Interactive SKYFORGE X4. Drag or use the arrow keys to rotate.');
  const spinButton = document.getElementById('btn-spin');
  const explodeButton = document.getElementById('btn-explode');
  const legend = document.getElementById('legend');
  const defaultNote = 'Drag or use the arrow keys on the model to rotate it.';
  const colors = {airframe: 0xc8a84b, propulsion: 0xf97316, avionics: 0x38bdf8};
  let spin = false;
  let exploded = false;
  let speed = 0;
  let spread = 0;
  let highlight = null;
  let visible = true;
  let frame = 0;
  let lastFrame = 0;
  const renderSoon = () => {
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(render);
  };
  function render(time) {
    frame = 0;
    const dt = lastFrame ? Math.min(.05, (time-lastFrame)/1000) : 1/60;
    lastFrame = time;
    speed = approach(speed, Number(spin), dt*4);
    spread = approach(spread, Number(exploded), reduced ? 1 : dt*6);
    const ease = spread*spread*(3-2*spread);
    for (const item of info) if (!item.inRotor) item.p.position.copy(item.home).addScaledVector(item.dir, ease);
    for (const rotor of rotors) {
      rotor.pivot.position.copy(rotor.home).addScaledVector(rotor.edir,ease);
      rotor.pivot.rotation.y += rotor.dir*speed*dt*(reduced ? 5 : 48);
      for (const item of rotor.lifts) item.p.position.set(item.h.x,item.h.y+.1*ease,item.h.z);
      const blur = reduced ? 0 : Math.max(0,(speed-.35)/.65);
      rotor.disc.material.opacity = blur*.28;
      for (const blade of rotor.blades) blade.material.opacity = 1-blur*.75;
    }
    camera.zoom = Math.min(1,camera.aspect/1.35)/(1+.44*ease);
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
    if (speed || spin || spread !== Number(exploded)) renderSoon();
    else lastFrame = 0;
  }
  function approach(value, target, amount) {
    const result = value + (target-value)*Math.min(1,amount);
    return Math.abs(result-target) < .002 ? target : result;
  }
  function setHighlight(next) {
    highlight = next;
    for (const button of legend.querySelectorAll('button')) button.setAttribute('aria-pressed',button.dataset.sys === next);
    document.getElementById('sys-note').textContent = notes[next] || defaultNote;
    for (const item of info) item.p.traverse(object => {
      if (!object.isMesh || !object.material.emissive) return;
      const selected = next && item.sys === next;
      object.material.emissive.setHex(selected ? colors[next] : 0);
      object.material.emissiveIntensity = selected ? .52 : 0;
    });
    renderSoon();
  }
  function syncButtons() {
    spinButton.setAttribute('aria-pressed',spin);
    spinButton.textContent = spin ? 'Spin down' : 'Spin up rotors';
    explodeButton.setAttribute('aria-pressed',exploded);
    explodeButton.textContent = exploded ? 'Reassemble' : 'Explode view';
    renderSoon();
  }
  spinButton.onclick = () => { spin = !spin; syncButtons(); };
  explodeButton.onclick = () => { exploded = !exploded; syncButtons(); };
  legend.onclick = e => {
    const button = e.target.closest('button[data-sys]');
    if (button) setHighlight(button.dataset.sys === highlight ? null : button.dataset.sys);
  };
  document.getElementById('btn-reset').onclick = () => {
    controls.reset();
    spin = exploded = false;
    speed = 0;
    for (const rotor of rotors) rotor.pivot.rotation.y = 0;
    setHighlight(null);
    syncButtons();
  };
  canvas.addEventListener('keydown', event => {
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const orbit = new THREE.Spherical().setFromVector3(camera.position.clone().sub(center));
    if (event.key === 'ArrowLeft') orbit.theta -= .12;
    if (event.key === 'ArrowRight') orbit.theta += .12;
    if (event.key === 'ArrowUp') orbit.phi -= .12;
    if (event.key === 'ArrowDown') orbit.phi += .12;
    orbit.makeSafe();
    camera.position.setFromSpherical(orbit).add(center);
    controls.update();
  });
  controls.addEventListener('change', renderSoon);
  function resize() {
    const {clientWidth:w, clientHeight:h} = stage;
    if (!w || !h) return;
    renderer.setSize(w,h,false);
    camera.aspect = w/h;
    renderSoon();
  }
  function visibilityChanged() {
    if (visible && !document.hidden) renderSoon();
    else { cancelAnimationFrame(frame); frame=0; lastFrame=0; }
  }
  if ('IntersectionObserver' in window) new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    visibilityChanged();
  }).observe(stage);
  document.addEventListener('visibilitychange',visibilityChanged);
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stage);
  else window.addEventListener('resize',resize);
  stage.append(canvas);
  document.getElementById('poster').hidden = true;
  document.getElementById('viewer-tools').hidden = false;
  resize();
  canvas.focus({preventScroll:true});
}
