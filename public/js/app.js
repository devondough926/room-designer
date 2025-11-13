let scene, camera, renderer;
let room, furniture = [], lights = [];
let selectedFurnitureType = null;
let selectedLightType = null;
let selectedObject = null;
let raycaster, mouse;
let isDragging = false, isMouseDown = false;
let dragPlane, dragStartMouse;
let gridHelper = null, transformControls = null;
let gltfLoader;
let pendingImportedModel = null;

// Room boundaries
let roomBounds = { minX: -3, maxX: 3, minZ: -4, maxZ: 4 };

// snapping/grid
let gridVisible = true;
let snapEnabled = false;
let gridSize = 0.5;

const furnitureData = {
  chair: { width:0.6, depth:0.6, height:1.0, color:0x8B4513 },
  table: { width:1.2, depth:0.8, height:0.75, color:0x654321 },
  sofa: { width:2.0, depth:0.8, height:0.8, color:0x2F4F4F },
  bed: { width:2.0, depth:1.5, height:0.5, color:0x800080 },
  wardrobe: { width:1.2, depth:0.6, height:2.0, color:0x556B2F },
  desk: { width:1.4, depth:0.7, height:0.75, color:0x8B4513 }
};

function setMouseFromEvent(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
}

function resizeRendererToCanvas() {
  const rect = renderer.domElement.getBoundingClientRect();
  const width = Math.max(1, Math.floor(rect.width));
  const height = Math.max(1, Math.floor(rect.height));
  renderer.setSize(width, height, true);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function updateRoomBounds() {
  const width = parseFloat(document.getElementById('room-width').value);
  const length = parseFloat(document.getElementById('room-length').value);
  roomBounds = {
    minX: -width/2,
    maxX: width/2,
    minZ: -length/2,
    maxZ: length/2
  };
}

function constrainPositionToBounds(position, objectWidth, objectDepth) {
  const halfWidth = (objectWidth || 0.5) / 2;
  const halfDepth = (objectDepth || 0.5) / 2;
  
  position.x = Math.max(roomBounds.minX + halfWidth, Math.min(roomBounds.maxX - halfWidth, position.x));
  position.z = Math.max(roomBounds.minZ + halfDepth, Math.min(roomBounds.maxZ - halfDepth, position.z));
  
  return position;
}

function init() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0a0a);

  camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
  camera.position.set(5, 5, 5);

  renderer = new THREE.WebGLRenderer({ antialias:true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.getElementById('canvas-container').appendChild(renderer.domElement);
  resizeRendererToCanvas();

  new ResizeObserver(resizeRendererToCanvas).observe(document.getElementById('canvas-container'));

  // lighting
  const ambientLight = new THREE.AmbientLight(0x404040, 0.4);
  scene.add(ambientLight);
  const dirLight = new THREE.DirectionalLight(0xffffff, 0.6);
  dirLight.position.set(5,10,5);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048,2048);
  scene.add(dirLight);

  raycaster = new THREE.Raycaster();
  mouse = new THREE.Vector2();

  gltfLoader = new THREE.GLTFLoader();

  // TransformControls
  transformControls = new THREE.TransformControls(camera, renderer.domElement);
  transformControls.addEventListener('dragging-changed', (e) => {
    isDragging = e.value;
  });
  transformControls.addEventListener('objectChange', () => {
    // Constrain position while using gizmo
    if (selectedObject && selectedObject.userData.selectable) {
      const userData = selectedObject.userData;
      if (!userData.isLight) {
        constrainPositionToBounds(
          selectedObject.position, 
          userData.width, 
          userData.depth
        );
      }
    }
  });
  scene.add(transformControls);

  createRoom();
  setupEventListeners();
  setupPointerInteractions();
  animate();
}

function createRoom() {
  if (room) scene.remove(room);
  room = new THREE.Group();

  const width = parseFloat(document.getElementById('room-width').value);
  const length = parseFloat(document.getElementById('room-length').value);
  const height = parseFloat(document.getElementById('room-height').value);

  updateRoomBounds();

  // floor
  const floorGeometry = new THREE.PlaneGeometry(width, length);
  const floorMaterial = new THREE.MeshLambertMaterial({ color:0x2a2a2a });
  const floor = new THREE.Mesh(floorGeometry, floorMaterial);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = 'floor';
  room.add(floor);

  // walls
  const wallMat = new THREE.MeshLambertMaterial({ color:0x1a1a1a, side:THREE.DoubleSide });
  const backWallGeom = new THREE.PlaneGeometry(width, height);
  const backWall = new THREE.Mesh(backWallGeom, wallMat);
  backWall.position.set(0, height/2, -length/2);
  backWall.receiveShadow = true;
  room.add(backWall);

  const frontWall = new THREE.Mesh(backWallGeom, wallMat);
  frontWall.position.set(0, height/2, length/2);
  frontWall.rotation.y = Math.PI;
  frontWall.receiveShadow = true;
  room.add(frontWall);

  const sideWallGeom = new THREE.PlaneGeometry(length, height);
  const leftWall = new THREE.Mesh(sideWallGeom, wallMat);
  leftWall.position.set(-width/2, height/2, 0);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.receiveShadow = true;
  room.add(leftWall);

  const rightWall = new THREE.Mesh(sideWallGeom, wallMat);
  rightWall.position.set(width/2, height/2, 0);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.receiveShadow = true;
  room.add(rightWall);

  // grid helper
  if (gridHelper) scene.remove(gridHelper);
  const divisions = Math.max(2, Math.round(Math.max(width, length) / gridSize));
  gridHelper = new THREE.GridHelper(Math.max(width, length), divisions, 0x444444, 0x222222);
  gridHelper.position.y = 0.001;
  gridHelper.visible = gridVisible;
  scene.add(gridHelper);

  scene.add(room);
  updateVolumeDisplay();
}

function createPresetModel(type, data) {
  const group = new THREE.Group();
  
  switch(type) {
    case 'chair':
      const seatGeom = new THREE.BoxGeometry(data.width, 0.1, data.depth);
      const seatMesh = new THREE.Mesh(seatGeom, new THREE.MeshLambertMaterial({ color: data.color }));
      seatMesh.position.y = 0.45;
      group.add(seatMesh);
      
      const backGeom = new THREE.BoxGeometry(data.width, 0.5, 0.05);
      const backMesh = new THREE.Mesh(backGeom, new THREE.MeshLambertMaterial({ color: data.color }));
      backMesh.position.set(0, 0.7, -data.depth/2 + 0.025);
      group.add(backMesh);
      
      for (let x of [-0.25, 0.25]) {
        for (let z of [-0.25, 0.25]) {
          const legGeom = new THREE.CylinderGeometry(0.03, 0.03, 0.45, 8);
          const legMesh = new THREE.Mesh(legGeom, new THREE.MeshLambertMaterial({ color: 0x654321 }));
          legMesh.position.set(x, 0.225, z);
          group.add(legMesh);
        }
      }
      break;
      
    case 'table':
      const topGeom = new THREE.BoxGeometry(data.width, 0.05, data.depth);
      const topMesh = new THREE.Mesh(topGeom, new THREE.MeshLambertMaterial({ color: data.color }));
      topMesh.position.y = data.height - 0.025;
      group.add(topMesh);
      
      const legHeight = data.height - 0.05;
      for (let x of [-data.width/2 + 0.1, data.width/2 - 0.1]) {
        for (let z of [-data.depth/2 + 0.1, data.depth/2 - 0.1]) {
          const legGeom = new THREE.BoxGeometry(0.05, legHeight, 0.05);
          const legMesh = new THREE.Mesh(legGeom, new THREE.MeshLambertMaterial({ color: 0x654321 }));
          legMesh.position.set(x, legHeight/2, z);
          group.add(legMesh);
        }
      }
      break;
      
    case 'sofa':
      const sofaBaseGeom = new THREE.BoxGeometry(data.width, 0.4, data.depth);
      const sofaBaseMesh = new THREE.Mesh(sofaBaseGeom, new THREE.MeshLambertMaterial({ color: data.color }));
      sofaBaseMesh.position.y = 0.2;
      group.add(sofaBaseMesh);
      
      const sofaBackGeom = new THREE.BoxGeometry(data.width, 0.4, 0.15);
      const sofaBackMesh = new THREE.Mesh(sofaBackGeom, new THREE.MeshLambertMaterial({ color: data.color }));
      sofaBackMesh.position.set(0, 0.5, -data.depth/2 + 0.075);
      group.add(sofaBackMesh);
      
      for (let x of [-data.width/2 + 0.1, data.width/2 - 0.1]) {
        const armGeom = new THREE.BoxGeometry(0.2, 0.3, data.depth);
        const armMesh = new THREE.Mesh(armGeom, new THREE.MeshLambertMaterial({ color: data.color }));
        armMesh.position.set(x, 0.35, 0);
        group.add(armMesh);
      }
      break;
      
    case 'bed':
      const mattressGeom = new THREE.BoxGeometry(data.width, data.height, data.depth);
      const mattressMesh = new THREE.Mesh(mattressGeom, new THREE.MeshLambertMaterial({ color: data.color }));
      mattressMesh.position.y = data.height/2;
      group.add(mattressMesh);
      
      const headboardGeom = new THREE.BoxGeometry(data.width, 0.6, 0.1);
      const headboardMesh = new THREE.Mesh(headboardGeom, new THREE.MeshLambertMaterial({ color: 0x654321 }));
      headboardMesh.position.set(0, 0.55, -data.depth/2 - 0.05);
      group.add(headboardMesh);
      break;
      
    case 'wardrobe':
      const wardrobeGeom = new THREE.BoxGeometry(data.width, data.height, data.depth);
      const wardrobeMesh = new THREE.Mesh(wardrobeGeom, new THREE.MeshLambertMaterial({ color: data.color }));
      wardrobeMesh.position.y = data.height/2;
      group.add(wardrobeMesh);
      
      for (let x of [-0.15, 0.15]) {
        const doorLineGeom = new THREE.BoxGeometry(0.02, data.height * 0.9, 0.01);
        const doorLineMesh = new THREE.Mesh(doorLineGeom, new THREE.MeshLambertMaterial({ color: 0x000000 }));
        doorLineMesh.position.set(x, data.height/2, data.depth/2 + 0.005);
        group.add(doorLineMesh);
      }
      break;
      
    case 'desk':
      const deskTopGeom = new THREE.BoxGeometry(data.width, 0.05, data.depth);
      const deskTopMesh = new THREE.Mesh(deskTopGeom, new THREE.MeshLambertMaterial({ color: data.color }));
      deskTopMesh.position.y = data.height - 0.025;
      group.add(deskTopMesh);
      
      const deskLegHeight = data.height - 0.05;
      for (let x of [-data.width/2 + 0.1, data.width/2 - 0.1]) {
        const legGeom = new THREE.BoxGeometry(0.06, deskLegHeight, data.depth - 0.2);
        const legMesh = new THREE.Mesh(legGeom, new THREE.MeshLambertMaterial({ color: 0x654321 }));
        legMesh.position.set(x, deskLegHeight/2, 0);
        group.add(legMesh);
      }
      
      const drawerGeom = new THREE.BoxGeometry(data.width - 0.3, 0.15, data.depth - 0.3);
      const drawerMesh = new THREE.Mesh(drawerGeom, new THREE.MeshLambertMaterial({ color: 0x654321 }));
      drawerMesh.position.set(0, data.height - 0.35, 0);
      group.add(drawerMesh);
      break;
  }
  
  group.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  
  return group;
}

function createFurniture(type, x, z, customData=null) {
  let data, name = type;
  let furnitureGroup;
  
  if (type === 'custom' && customData) {
    data = customData;
    name = customData.name || 'Custom Item';
    const geometry = new THREE.BoxGeometry(data.width, data.height, data.depth);
    const material = new THREE.MeshLambertMaterial({ color: data.color });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    furnitureGroup = new THREE.Group();
    furnitureGroup.add(mesh);
  } else if (type === 'imported-model' && customData) {
    furnitureGroup = customData.model;
    data = customData;
    name = customData.name || 'Imported Model';
  } else {
    data = furnitureData[type];
    furnitureGroup = createPresetModel(type, data);
  }
  
  furnitureGroup.position.set(x, data.height/2, z);
  constrainPositionToBounds(furnitureGroup.position, data.width, data.depth);
  
  furnitureGroup.userData = { type, name, selectable:true, ...data };
  scene.add(furnitureGroup);
  furniture.push(furnitureGroup);
  return furnitureGroup;
}

function createLight(type, x, z) {
  const lightConfig = document.getElementById('light-config');
  const color = parseInt(document.getElementById('light-color').value.replace('#', '0x'));
  const intensity = parseFloat(document.getElementById('light-intensity').value);
  const height = parseFloat(document.getElementById('light-height').value);
  
  const group = new THREE.Group();
  let light, lightName;
  
  switch(type) {
    case 'point':
      light = new THREE.PointLight(color, intensity, 10);
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      
      const sphereGeom = new THREE.SphereGeometry(0.1, 16, 16);
      const sphereMat = new THREE.MeshBasicMaterial({ color: color });
      const sphere = new THREE.Mesh(sphereGeom, sphereMat);
      group.add(sphere);
      group.add(light);
      
      lightName = 'Point Light';
      break;
      
    case 'spot':
      light = new THREE.SpotLight(color, intensity, 15, Math.PI / 6, 0.5);
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      light.target.position.set(0, -height, 0);
      
      const coneGeom = new THREE.ConeGeometry(0.1, 0.3, 8);
      const coneMat = new THREE.MeshBasicMaterial({ color: color });
      const cone = new THREE.Mesh(coneGeom, coneMat);
      cone.rotation.x = Math.PI;
      group.add(cone);
      group.add(light);
      group.add(light.target);
      
      lightName = 'Spot Light';
      break;
      
    case 'lamp':
      light = new THREE.PointLight(color, intensity, 8);
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      light.position.y = height - 0.2;
      
      const standGeom = new THREE.CylinderGeometry(0.03, 0.05, height, 8);
      const standMat = new THREE.MeshLambertMaterial({ color: 0x444444 });
      const stand = new THREE.Mesh(standGeom, standMat);
      stand.position.y = height / 2;
      stand.castShadow = true;
      
      const shadeGeom = new THREE.CylinderGeometry(0.15, 0.2, 0.3, 8, 1, true);
      const shadeMat = new THREE.MeshLambertMaterial({ 
        color: 0xcccccc, 
        side: THREE.DoubleSide,
        emissive: color,
        emissiveIntensity: 0.3
      });
      const shade = new THREE.Mesh(shadeGeom, shadeMat);
      shade.position.y = height - 0.15;
      
      const baseGeom = new THREE.CylinderGeometry(0.15, 0.15, 0.05, 16);
      const baseMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
      const base = new THREE.Mesh(baseGeom, baseMat);
      base.position.y = 0.025;
      base.castShadow = true;
      
      group.add(stand);
      group.add(shade);
      group.add(base);
      group.add(light);
      
      lightName = 'Floor Lamp';
      break;
  }
  
  group.position.set(x, 0, z);
  constrainPositionToBounds(group.position, 0.3, 0.3);
  
  group.userData = {
    type: type,
    name: lightName,
    selectable: true,
    isLight: true,
    lightObject: light,
    width: 0.3,
    depth: 0.3,
    height: height,
    color: color,
    intensity: intensity
  };
  
  scene.add(group);
  lights.push(group);
  return group;
}

function loadCustomModel(file) {
  const fileName = file.name.toLowerCase();
  
  if (!fileName.endsWith('.glb') && !fileName.endsWith('.gltf')) {
    alert('Please upload a .glb or .gltf file.\n\nGet free models from Sketchfab.com');
    return;
  }
  
  updateStatus('Loading model...');
  
  const reader = new FileReader();
  reader.onload = function(e) {
    const contents = e.target.result;
    
    gltfLoader.parse(contents, '', function(gltf) {
      const model = gltf.scene;
      const modelName = document.getElementById('model-name').value || 'Custom Model';
      
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      box.getSize(size);
      
      const maxDimension = Math.max(size.x, size.y, size.z);
      const targetSize = 1.0;
      const scale = targetSize / maxDimension;
      model.scale.multiplyScalar(scale);
      
      box.setFromObject(model);
      box.getSize(size);
      box.getCenter(model.position);
      model.position.multiplyScalar(-1);
      
      const wrapper = new THREE.Group();
      wrapper.add(model);
      
      wrapper.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      
      pendingImportedModel = {
        model: wrapper,
        name: modelName,
        width: size.x,
        depth: size.z,
        height: size.y,
        isImportedModel: true
      };
      
      selectedFurnitureType = 'imported-model';
      updateStatus(`${modelName} loaded! Click in room to place it.`);
      
    }, function(error) {
      console.error('Error loading GLTF:', error);
      alert('Failed to load model. Make sure it\'s a valid GLTF/GLB file.');
      updateStatus('Model load failed.');
    });
  };
  
  reader.readAsArrayBuffer(file);
}

function setupEventListeners() {
  // furniture palette
  document.querySelectorAll('.furniture-item').forEach(item => {
    item.addEventListener('click', () => {
      document.querySelectorAll('.furniture-item').forEach(i => i.classList.remove('selected'));
      document.querySelectorAll('.light-item').forEach(i => i.classList.remove('selected'));
      item.classList.add('selected');
      selectedFurnitureType = item.dataset.type;
      selectedLightType = null;
      pendingImportedModel = null;
      document.getElementById('light-config').style.display = 'none';

      const customSection = document.getElementById('custom-section');
      if (selectedFurnitureType === 'custom') {
        customSection.style.display = 'block';
        updateStatus('Configure custom furniture, then click in room to place.');
      } else {
        customSection.style.display = 'none';
        updateStatus(`Click in room to place ${selectedFurnitureType}.`);
      }
    });
  });

  // light palette
  document.querySelectorAll('.light-item').forEach(item => {
    item.addEventListener('click', () => {
      document.querySelectorAll('.light-item').forEach(i => i.classList.remove('selected'));
      document.querySelectorAll('.furniture-item').forEach(i => i.classList.remove('selected'));
      item.classList.add('selected');
      selectedLightType = item.dataset.type;
      selectedFurnitureType = null;
      pendingImportedModel = null;
      document.getElementById('custom-section').style.display = 'none';
      document.getElementById('light-config').style.display = 'block';
      updateStatus(`Configure light settings, then click in room to place ${selectedLightType} light.`);
    });
  });

  // light intensity slider
  document.getElementById('light-intensity').addEventListener('input', (e) => {
    document.getElementById('intensity-value').textContent = e.target.value;
  });

  // Custom model loader
  document.getElementById('load-model-btn').addEventListener('click', () => {
    const fileInput = document.getElementById('model-upload');
    if (fileInput.files.length === 0) {
      alert('Please select a model file first.');
      return;
    }
    loadCustomModel(fileInput.files[0]);
  });

  // room dimension changes
  ['room-width','room-length','room-height'].forEach(id => {
    document.getElementById(id).addEventListener('input', createRoom);
  });

  // controls
  document.getElementById('reset-view').addEventListener('click', () => {
    camera.position.set(5,5,5);
    camera.lookAt(0,0,0);
  });

  document.getElementById('delete-selected').addEventListener('click', () => {
    if (selectedObject && selectedObject.userData.selectable) {
      transformControls.detach();
      scene.remove(selectedObject);
      
      if (selectedObject.userData.isLight) {
        lights = lights.filter(l => l !== selectedObject);
      } else {
        furniture = furniture.filter(f => f !== selectedObject);
      }
      
      selectedObject = null;
      updateStatus('Item deleted.');
    }
  });

  document.getElementById('clear-room').addEventListener('click', () => {
    transformControls.detach();
    furniture.forEach(f => scene.remove(f));
    lights.forEach(l => scene.remove(l));
    furniture = [];
    lights = [];
    selectedObject = null;
    updateStatus('Room cleared.');
  });

  document.getElementById('toggle-grid').addEventListener('click', (e) => {
    gridVisible = !gridVisible;
    if (gridHelper) gridHelper.visible = gridVisible;
    e.target.textContent = gridVisible ? 'Hide Grid' : 'Show Grid';
  });

  document.getElementById('grid-size').addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    if (val > 0) {
      gridSize = val;
      if (snapEnabled) {
        transformControls.setTranslationSnap(gridSize);
      }
      createRoom();
    }
  });

  document.getElementById('toggle-snap').addEventListener('click', (e) => {
    snapEnabled = !snapEnabled;
    e.target.textContent = `Snap: ${snapEnabled ? 'On' : 'Off'}`;
    transformControls.setTranslationSnap(snapEnabled ? gridSize : null);
    transformControls.setRotationSnap(snapEnabled ? THREE.MathUtils.degToRad(15) : null);
    transformControls.setScaleSnap(snapEnabled ? 0.1 : null);
  });

  // Mode buttons with visual feedback
  const modeButtons = {
    'mode-translate': 'translate',
    'mode-rotate': 'rotate',
    'mode-scale': 'scale'
  };

  Object.entries(modeButtons).forEach(([btnId, mode]) => {
    document.getElementById(btnId).addEventListener('click', (e) => {
      document.querySelectorAll('.mode-btn').forEach(btn => btn.classList.remove('active'));
      e.target.classList.add('active');
      transformControls.setMode(mode);
    });
  });

  document.getElementById('detach-gizmo').addEventListener('click', () => { 
    transformControls.detach();
    if (selectedObject) {
      selectedObject.traverse(child => {
        if (child.material && child.material.emissive) child.material.emissive.setHex(0x000000);
      });
    }
    selectedObject = null;
    updateStatus('Selection cleared.');
  });

  // Save/Load UI controls
  document.getElementById('save-project-btn').addEventListener('click', () => {
    document.getElementById('save-form').style.display = 'block';
    document.getElementById('projects-list').style.display = 'none';
    document.getElementById('save-message').textContent = '';
  });

  document.getElementById('confirm-save-btn').addEventListener('click', () => {
    saveProject();
  });

  document.getElementById('cancel-save-btn').addEventListener('click', () => {
    document.getElementById('save-form').style.display = 'none';
    document.getElementById('save-message').textContent = '';
  });

  document.getElementById('load-projects-btn').addEventListener('click', () => {
    document.getElementById('projects-list').style.display = 'block';
    document.getElementById('save-form').style.display = 'none';
    loadProjects();
  });

  document.getElementById('close-projects-btn').addEventListener('click', () => {
    document.getElementById('projects-list').style.display = 'none';
  });

  document.getElementById('canvas-container').addEventListener('click', onCanvasClick, true);
}

function setupPointerInteractions() {
  let isRotating = false;
  let prev = { x:0, y:0 };
  let mouseDownTime = 0;
  let hasMovedWhileDragging = false;

  renderer.domElement.addEventListener('mousedown', (e) => {
    isMouseDown = true;
    mouseDownTime = Date.now();
    hasMovedWhileDragging = false;

    setMouseFromEvent(e);
    raycaster.setFromCamera(mouse, camera);
    
    const allObjects = [...furniture, ...lights];
    const intersects = raycaster.intersectObjects(allObjects, true);

    if (e.button === 0 && intersects.length > 0) {
      let obj = intersects[0].object;
      while (obj.parent && !obj.userData.selectable) {
        obj = obj.parent;
      }
      selectedObject = obj;

      const planeGeometry = new THREE.PlaneGeometry(100, 100);
      const planeMaterial = new THREE.MeshBasicMaterial({ visible:false });
      dragPlane = new THREE.Mesh(planeGeometry, planeMaterial);
      dragPlane.rotation.x = -Math.PI/2;
      dragPlane.position.y = 0;
      scene.add(dragPlane);

      dragStartMouse = { x: mouse.x, y: mouse.y };
      renderer.domElement.style.cursor = 'grabbing';

    } else if (e.button === 0 && !selectedFurnitureType && !selectedLightType) {
      isRotating = true;
      prev = { x: e.clientX, y: e.clientY };
    }
  });

  renderer.domElement.addEventListener('mousemove', (e) => {
    setMouseFromEvent(e);

    if (isMouseDown && selectedObject && dragPlane && !isRotating && !transformControls.dragging) {
      const delta = Math.abs(mouse.x - dragStartMouse.x) + Math.abs(mouse.y - dragStartMouse.y);
      if (delta > 0.01) {
        if (!isDragging) {
          isDragging = true;
          hasMovedWhileDragging = true;
          
          const allObjects = [...furniture, ...lights];
          allObjects.forEach(f => f.traverse(child => {
            if (child.material && child.material.emissive) child.material.emissive.setHex(0x000000);
          }));
          
          selectedObject.traverse(child => {
            if (child.material && child.material.emissive) child.material.emissive.setHex(0x333333);
          });
          updateStatus(`Moving ${selectedObject.userData.name || selectedObject.userData.type}. Release to place.`);
          transformControls.detach();
        }

        raycaster.setFromCamera(mouse, camera);
        const hits = raycaster.intersectObject(dragPlane);
        if (hits.length > 0) {
          const p = hits[0].point;
          selectedObject.position.x = p.x;
          selectedObject.position.z = p.z;
          
          const userData = selectedObject.userData;
          constrainPositionToBounds(
            selectedObject.position, 
            userData.width, 
            userData.depth
          );

          if (snapEnabled) {
            selectedObject.position.x = Math.round(selectedObject.position.x / gridSize) * gridSize;
            selectedObject.position.z = Math.round(selectedObject.position.z / gridSize) * gridSize;
          }
        }
      }
    } else if (isRotating && !selectedObject && !transformControls.dragging) {
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      const spherical = new THREE.Spherical().setFromVector3(camera.position);
      spherical.theta -= dx * 0.01;
      spherical.phi += dy * 0.01;
      spherical.phi = Math.max(0.1, Math.min(Math.PI - 0.1, spherical.phi));
      camera.position.setFromSpherical(spherical);
      camera.lookAt(0, 0, 0);
      prev = { x:e.clientX, y:e.clientY };
    } else if (!isDragging && !isRotating && !transformControls.dragging) {
      raycaster.setFromCamera(mouse, camera);
      const allObjects = [...furniture, ...lights];
      const intersects = raycaster.intersectObjects(allObjects, true);
      renderer.domElement.style.cursor = (intersects.length > 0) ? 'grab' : ((selectedFurnitureType || selectedLightType) ? 'crosshair' : 'default');
    }
  });

  renderer.domElement.addEventListener('mouseup', (e) => {
    const clickDuration = Date.now() - mouseDownTime;

    if (isDragging && hasMovedWhileDragging) {
      isDragging = false;
      hasMovedWhileDragging = false;
      if (dragPlane) { scene.remove(dragPlane); dragPlane = null; }
      renderer.domElement.style.cursor = 'grab';
      updateStatus(`${selectedObject.userData.name || selectedObject.userData.type} moved. Click to select again.`);
      if (selectedObject) transformControls.attach(selectedObject);

    } else if (selectedObject && dragPlane && clickDuration < 300 && !hasMovedWhileDragging) {
      if (dragPlane) { scene.remove(dragPlane); dragPlane = null; }
      
      const allObjects = [...furniture, ...lights];
      allObjects.forEach(f => f.traverse(child => {
        if (child.material && child.material.emissive) child.material.emissive.setHex(0x000000);
      }));
      
      selectedObject.traverse(child => {
        if (child.material && child.material.emissive) child.material.emissive.setHex(0x222222);
      });
      renderer.domElement.style.cursor = 'grab';
      updateStatus(`Selected ${selectedObject.userData.name || selectedObject.userData.type}. Use gizmo or drag to move.`);
      transformControls.attach(selectedObject);

    } else if (isRotating) {
      isRotating = false;
      renderer.domElement.style.cursor = 'default';
    } else if (dragPlane) {
      scene.remove(dragPlane);
      dragPlane = null;
    }

    isMouseDown = false;
  });

  renderer.domElement.addEventListener('wheel', (e) => {
    const scale = e.deltaY > 0 ? 1.1 : 0.9;
    camera.position.multiplyScalar(scale);
    camera.position.clampLength(2, 20);
  });
}

function onCanvasClick(event) {
  if (selectedFurnitureType || selectedLightType) {
    setMouseFromEvent(event);
    raycaster.setFromCamera(mouse, camera);
    const floor = room.children.find(c => c.name === 'floor') || room.children[0];
    const intersects = raycaster.intersectObject(floor);
    
    if (intersects.length > 0) {
      const p = intersects[0].point;
      let px = p.x, pz = p.z;
      
      if (snapEnabled) {
        px = Math.round(px / gridSize) * gridSize;
        pz = Math.round(pz / gridSize) * gridSize;
      }

      if (selectedLightType) {
        createLight(selectedLightType, px, pz);
        selectedLightType = null;
        document.querySelectorAll('.light-item').forEach(i => i.classList.remove('selected'));
        updateStatus('Light placed! Click to select and adjust.');
        
      } else if (selectedFurnitureType === 'imported-model' && pendingImportedModel) {
        const modelClone = pendingImportedModel.model.clone();
        modelClone.position.set(px, pendingImportedModel.height / 2, pz);
        constrainPositionToBounds(modelClone.position, pendingImportedModel.width, pendingImportedModel.depth);
        
        modelClone.userData = {
          type: 'imported-model',
          name: pendingImportedModel.name,
          selectable: true,
          width: pendingImportedModel.width,
          depth: pendingImportedModel.depth,
          height: pendingImportedModel.height,
          isImportedModel: true
        };
        scene.add(modelClone);
        furniture.push(modelClone);
        
        selectedFurnitureType = null;
        pendingImportedModel = null;
        updateStatus('Model placed! Click to select.');
        
      } else if (selectedFurnitureType === 'custom') {
        const customData = {
          name: document.getElementById('custom-name').value,
          width: parseFloat(document.getElementById('custom-width').value),
          depth: parseFloat(document.getElementById('custom-depth').value),
          height: parseFloat(document.getElementById('custom-height').value),
          color: parseInt(document.getElementById('custom-color').value.replace('#','0x'))
        };
        createFurniture('custom', px, pz, customData);
        selectedFurnitureType = null;
        document.getElementById('custom-section').style.display = 'none';
        
      } else {
        createFurniture(selectedFurnitureType, px, pz);
        selectedFurnitureType = null;
      }

      document.querySelectorAll('.furniture-item').forEach(i => i.classList.remove('selected'));
      updateStatus('Item placed. Click to select, drag or use gizmo to edit.');
    }
  } else {
    setMouseFromEvent(event);
    raycaster.setFromCamera(mouse, camera);
    const allObjects = [...furniture, ...lights];
    const intersects = raycaster.intersectObjects(allObjects, true);
    if (intersects.length === 0) {
      if (selectedObject) {
        selectedObject.traverse(child => {
          if (child.material && child.material.emissive) child.material.emissive.setHex(0x000000);
        });
      }
      selectedObject = null;
      transformControls.detach();
      updateStatus('Selection cleared. Click furniture or light to select, or choose type to place new items.');
    }
  }
}

function updateVolumeDisplay() {
  const width = parseFloat(document.getElementById('room-width').value);
  const length = parseFloat(document.getElementById('room-length').value);
  const height = parseFloat(document.getElementById('room-height').value);
  const volume = (width * length * height).toFixed(1);
  document.getElementById('volume').textContent = volume;
}

function updateStatus(text) {
  document.getElementById('status-text').textContent = text;
}

function animate() {
  requestAnimationFrame(animate);
  renderer.render(scene, camera);
}

// ============ SAVE/LOAD FUNCTIONALITY ============

let currentProjectId = null;

function getSceneState() {
  const furnitureData = furniture.map(f => ({
    type: f.userData.type,
    name: f.userData.name,
    position: { x: f.position.x, y: f.position.y, z: f.position.z },
    rotation: { x: f.rotation.x, y: f.rotation.y, z: f.rotation.z },
    scale: { x: f.scale.x, y: f.scale.y, z: f.scale.z },
    userData: f.userData
  }));

  const lightsData = lights.map(l => ({
    type: l.userData.type,
    name: l.userData.name,
    position: { x: l.position.x, y: l.position.y, z: l.position.z },
    userData: l.userData
  }));

  return {
    roomDimensions: {
      width: parseFloat(document.getElementById('room-width').value),
      length: parseFloat(document.getElementById('room-length').value),
      height: parseFloat(document.getElementById('room-height').value)
    },
    furniture: furnitureData,
    lights: lightsData,
    gridSize: gridSize,
    gridVisible: gridVisible
  };
}

function loadSceneState(sceneData) {
  // Clear current scene
  furniture.forEach(f => scene.remove(f));
  lights.forEach(l => scene.remove(l));
  furniture = [];
  lights = [];
  transformControls.detach();
  selectedObject = null;

  // Set room dimensions
  document.getElementById('room-width').value = sceneData.roomDimensions.width;
  document.getElementById('room-length').value = sceneData.roomDimensions.length;
  document.getElementById('room-height').value = sceneData.roomDimensions.height;
  createRoom();

  // Restore grid settings
  if (sceneData.gridSize) {
    gridSize = sceneData.gridSize;
    document.getElementById('grid-size').value = gridSize;
  }
  if (sceneData.gridVisible !== undefined) {
    gridVisible = sceneData.gridVisible;
    if (gridHelper) gridHelper.visible = gridVisible;
  }

  // Restore furniture
  sceneData.furniture.forEach(fData => {
    let newFurniture;
    if (fData.type === 'custom') {
      newFurniture = createFurniture('custom', fData.position.x, fData.position.z, fData.userData);
    } else if (fData.type === 'imported-model') {
      updateStatus('Note: Imported 3D models are not saved. Please re-import if needed.');
    } else {
      newFurniture = createFurniture(fData.type, fData.position.x, fData.position.z);
    }

    if (newFurniture) {
      newFurniture.position.set(fData.position.x, fData.position.y, fData.position.z);
      newFurniture.rotation.set(fData.rotation.x, fData.rotation.y, fData.rotation.z);
      newFurniture.scale.set(fData.scale.x, fData.scale.y, fData.scale.z);
    }
  });

  // Restore lights
  sceneData.lights.forEach(lData => {
    const prevColor = document.getElementById('light-color').value;
    const prevIntensity = document.getElementById('light-intensity').value;
    const prevHeight = document.getElementById('light-height').value;

    document.getElementById('light-color').value = '#' + lData.userData.color.toString(16).padStart(6, '0');
    document.getElementById('light-intensity').value = lData.userData.intensity;
    document.getElementById('light-height').value = lData.userData.height;

    const newLight = createLight(lData.type, lData.position.x, lData.position.z);
    newLight.position.set(lData.position.x, lData.position.y, lData.position.z);

    document.getElementById('light-color').value = prevColor;
    document.getElementById('light-intensity').value = prevIntensity;
    document.getElementById('light-height').value = prevHeight;
  });

  updateStatus('Design loaded successfully!');
}

async function saveProject() {
  const title = document.getElementById('project-title').value || 'Untitled Design';
  const scene = getSceneState();
  const saveMessage = document.getElementById('save-message');

  try {
    let response;
    if (currentProjectId) {
      response = await fetch(`/api/projects/${currentProjectId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, scene })
      });
    } else {
      response = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, scene })
      });
    }

    if (response.status === 401) {
      saveMessage.textContent = 'Please log in to save designs.';
      saveMessage.style.color = '#ff6b6b';
      setTimeout(() => window.location = '/login', 2000);
      return;
    }

    const data = await response.json();
    if (response.ok) {
      currentProjectId = data.id;
      saveMessage.textContent = '✓ Saved successfully!';
      saveMessage.style.color = '#51cf66';
      updateStatus(`Design "${title}" saved!`);
      
      setTimeout(() => {
        document.getElementById('save-form').style.display = 'none';
        saveMessage.textContent = '';
      }, 2000);
    } else {
      saveMessage.textContent = 'Save failed: ' + (data.error || 'Unknown error');
      saveMessage.style.color = '#ff6b6b';
    }
  } catch (error) {
    console.error('Save error:', error);
    saveMessage.textContent = 'Network error. Please try again.';
    saveMessage.style.color = '#ff6b6b';
  }
}

async function loadProjects() {
  const container = document.getElementById('projects-container');
  container.innerHTML = '<p style="color:#888; text-align:center; padding:20px;">Loading...</p>';

  try {
    const response = await fetch('/api/projects');
    
    if (response.status === 401) {
      container.innerHTML = '<p style="color:#ff6b6b; text-align:center; padding:20px;">Please log in to view your designs.</p>';
      setTimeout(() => window.location = '/login', 2000);
      return;
    }

    const projects = await response.json();
    
    if (projects.length === 0) {
      container.innerHTML = '<p style="color:#888; text-align:center; padding:20px;">No saved designs yet.</p>';
      return;
    }

    container.innerHTML = projects.map(p => `
      <div class="project-item">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div style="flex:1;">
            <div style="font-weight:600; color:#fff; margin-bottom:4px;">${p.title}</div>
            <div style="font-size:10px; color:#888;">
              Updated: ${new Date(p.updated_at).toLocaleDateString()}
            </div>
          </div>
          <div style="display:flex; gap:6px;">
            <button class="control-btn" onclick="loadProjectById(${p.id})" style="padding:6px 10px; font-size:10px;">Load</button>
            <button class="control-btn" onclick="deleteProject(${p.id})" style="padding:6px 10px; font-size:10px; background:#5c1f1f;">Delete</button>
          </div>
        </div>
      </div>
    `).join('');
  } catch (error) {
    console.error('Load projects error:', error);
    container.innerHTML = '<p style="color:#ff6b6b; text-align:center; padding:20px;">Failed to load designs.</p>';
  }
}

async function loadProjectById(id) {
  try {
    const response = await fetch(`/api/projects/${id}`);
    const data = await response.json();
    
    if (response.ok) {
      currentProjectId = data.id;
      document.getElementById('project-title').value = data.title;
      loadSceneState(data.scene_json);
      document.getElementById('projects-list').style.display = 'none';
    } else {
      alert('Failed to load design: ' + (data.error || 'Unknown error'));
    }
  } catch (error) {
    console.error('Load project error:', error);
    alert('Network error. Please try again.');
  }
}

async function deleteProject(id) {
  if (!confirm('Are you sure you want to delete this design?')) return;

  try {
    const response = await fetch(`/api/projects/${id}`, { method: 'DELETE' });
    
    if (response.ok) {
      if (currentProjectId === id) {
        currentProjectId = null;
        document.getElementById('project-title').value = 'Untitled Design';
      }
      loadProjects();
      updateStatus('Design deleted.');
    } else {
      const data = await response.json();
      alert('Failed to delete: ' + (data.error || 'Unknown error'));
    }
  } catch (error) {
    console.error('Delete project error:', error);
    alert('Network error. Please try again.');
  }
}

window.loadProjectById = loadProjectById;
window.deleteProject = deleteProject;

init();