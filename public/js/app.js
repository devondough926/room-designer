let scene, camera, renderer;
let room, furniture = [];
let selectedFurnitureType = null;
let selectedObject = null;
let raycaster, mouse;
let isDragging = false, isMouseDown = false;
let dragPlane, dragStartMouse;
let gridHelper = null, transformControls = null;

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

function init() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0a0a);

  camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
  camera.position.set(5, 5, 5);

  renderer = new THREE.WebGLRenderer({ antialias:true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  document.getElementById('canvas-container').appendChild(renderer.domElement);
  resizeRendererToCanvas();

  // react to container size changes, not just window
  new ResizeObserver(resizeRendererToCanvas).observe(document.getElementById('canvas-container'));

  // lighting
  const ambientLight = new THREE.AmbientLight(0x404040, 0.6);
  scene.add(ambientLight);
  const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
  dirLight.position.set(5,10,5);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048,2048);
  scene.add(dirLight);

  raycaster = new THREE.Raycaster();
  mouse = new THREE.Vector2();

  // TransformControls
  transformControls = new THREE.TransformControls(camera, renderer.domElement);
  transformControls.addEventListener('dragging-changed', (e) => {
    // While gizmo is being dragged, ignore our custom drag logic
    isDragging = e.value;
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
  room.add(backWall);

  const frontWall = new THREE.Mesh(backWallGeom, wallMat);
  frontWall.position.set(0, height/2, length/2);
  frontWall.rotation.y = Math.PI;
  room.add(frontWall);

  const sideWallGeom = new THREE.PlaneGeometry(length, height);
  const leftWall = new THREE.Mesh(sideWallGeom, wallMat);
  leftWall.position.set(-width/2, height/2, 0);
  leftWall.rotation.y = Math.PI / 2;
  room.add(leftWall);

  const rightWall = new THREE.Mesh(sideWallGeom, wallMat);
  rightWall.position.set(width/2, height/2, 0);
  rightWall.rotation.y = -Math.PI / 2;
  room.add(rightWall);

  // grid helper on floor
  if (gridHelper) scene.remove(gridHelper);
  const divisions = Math.max(2, Math.round(Math.max(width, length) / gridSize));
  gridHelper = new THREE.GridHelper(Math.max(width, length), divisions, 0x444444, 0x222222);
  gridHelper.position.y = 0.001; // tiny offset to avoid z-fighting
  gridHelper.visible = gridVisible;
  scene.add(gridHelper);

  scene.add(room);
  updateVolumeDisplay();
}

function createFurniture(type, x, z, customData=null) {
  let data, name = type;
  if (type === 'custom' && customData) {
    data = customData;
    name = customData.name || 'Custom Item';
  } else {
    data = furnitureData[type];
  }

  const geometry = new THREE.BoxGeometry(data.width, data.height, data.depth);
  const material = new THREE.MeshLambertMaterial({ color: data.color });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, data.height/2, z);
  mesh.castShadow = true;
  mesh.userData = { type, name, selectable:true, ...data };
  scene.add(mesh);
  furniture.push(mesh);
  return mesh;
}

function setupEventListeners() {
  // furniture palette
  document.querySelectorAll('.furniture-item').forEach(item => {
    item.addEventListener('click', () => {
      document.querySelectorAll('.furniture-item').forEach(i => i.classList.remove('selected'));
      item.classList.add('selected');
      selectedFurnitureType = item.dataset.type;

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
      furniture = furniture.filter(f => f !== selectedObject);
      selectedObject = null;
      updateStatus('Item deleted.');
    }
  });

  document.getElementById('clear-room').addEventListener('click', () => {
    transformControls.detach();
    furniture.forEach(f => scene.remove(f));
    furniture = [];
    selectedObject = null;
    updateStatus('Room cleared.');
  });

  document.getElementById('toggle-grid').addEventListener('click', () => {
    gridVisible = !gridVisible;
    if (gridHelper) gridHelper.visible = gridVisible;
  });

  document.getElementById('grid-size').addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    if (val > 0) {
      gridSize = val;
      if (snapEnabled) {
        transformControls.setTranslationSnap(gridSize);
      }
      createRoom(); // rebuild grid divisions
    }
  });

  document.getElementById('toggle-snap').addEventListener('click', (e) => {
    snapEnabled = !snapEnabled;
    e.target.textContent = `Snap: ${snapEnabled ? 'On' : 'Off'}`;
    transformControls.setTranslationSnap(snapEnabled ? gridSize : null);
    transformControls.setRotationSnap(snapEnabled ? THREE.MathUtils.degToRad(15) : null);
    transformControls.setScaleSnap(snapEnabled ? 0.1 : null);
  });

  document.getElementById('mode-translate').addEventListener('click', () => transformControls.setMode('translate'));
  document.getElementById('mode-rotate').addEventListener('click', () => transformControls.setMode('rotate'));
  document.getElementById('mode-scale').addEventListener('click', () => transformControls.setMode('scale'));
  document.getElementById('detach-gizmo').addEventListener('click', () => { transformControls.detach(); });

  // placement click
  // use capture phase so it runs before document-level handlers (if any)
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
    const intersects = raycaster.intersectObjects(furniture);

    if (e.button === 0 && intersects.length > 0) {
      // select object
      selectedObject = intersects[0].object;

      // start potential drag with plane
      const planeGeometry = new THREE.PlaneGeometry(100, 100);
      const planeMaterial = new THREE.MeshBasicMaterial({ visible:false });
      dragPlane = new THREE.Mesh(planeGeometry, planeMaterial);
      dragPlane.rotation.x = -Math.PI/2;
      dragPlane.position.y = 0;
      scene.add(dragPlane);

      dragStartMouse = { x: mouse.x, y: mouse.y };
      renderer.domElement.style.cursor = 'grabbing';

    } else if (e.button === 0 && !selectedFurnitureType) {
      // orbit rotate (simple)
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
          furniture.forEach(f => f.material.emissive?.setHex(0x000000));
          selectedObject.material.emissive?.setHex(0x333333);
          updateStatus(`Moving ${selectedObject.userData.name || selectedObject.userData.type}. Release to place.`);
          // Detach gizmo while doing custom drag
          transformControls.detach();
        }

        raycaster.setFromCamera(mouse, camera);
        const hits = raycaster.intersectObject(dragPlane);
        if (hits.length > 0) {
          const p = hits[0].point;
          const width = parseFloat(document.getElementById('room-width').value);
          const length = parseFloat(document.getElementById('room-length').value);
          const maxX = width/2 - 0.5;
          const maxZ = length/2 - 0.5;

          let nx = Math.max(-maxX, Math.min(maxX, p.x));
          let nz = Math.max(-maxZ, Math.min(maxZ, p.z));

          if (snapEnabled) {
            nx = Math.round(nx / gridSize) * gridSize;
            nz = Math.round(nz / gridSize) * gridSize;
          }

          selectedObject.position.x = nx;
          selectedObject.position.z = nz;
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
      const intersects = raycaster.intersectObjects(furniture);
      renderer.domElement.style.cursor = (intersects.length > 0) ? 'grab' : (selectedFurnitureType ? 'crosshair' : 'default');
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
      // Re-attach gizmo after move
      if (selectedObject) transformControls.attach(selectedObject);

    } else if (selectedObject && dragPlane && clickDuration < 300 && !hasMovedWhileDragging) {
      // it was a click (select)
      if (dragPlane) { scene.remove(dragPlane); dragPlane = null; }
      furniture.forEach(f => f.material.emissive?.setHex(0x000000));
      selectedObject.material.emissive?.setHex(0x222222);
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
  if (selectedFurnitureType) {
    setMouseFromEvent(event);
    raycaster.setFromCamera(mouse, camera);
    // floor is room.children[0]
    const floor = room.children.find(c => c.name === 'floor') || room.children[0];
    const intersects = raycaster.intersectObject(floor);
    if (intersects.length > 0) {
      const p = intersects[0].point;
      const width = parseFloat(document.getElementById('room-width').value);
      const length = parseFloat(document.getElementById('room-length').value);

      if (Math.abs(p.x) < width/2 - 0.5 && Math.abs(p.z) < length/2 - 0.5) {
        let px = p.x, pz = p.z;
        if (snapEnabled) {
          px = Math.round(px / gridSize) * gridSize;
          pz = Math.round(pz / gridSize) * gridSize;
        }

        if (selectedFurnitureType === 'custom') {
          const customData = {
            name: document.getElementById('custom-name').value,
            width: parseFloat(document.getElementById('custom-width').value),
            depth: parseFloat(document.getElementById('custom-depth').value),
            height: parseFloat(document.getElementById('custom-height').value),
            color: parseInt(document.getElementById('custom-color').value.replace('#','0x'))
          };
          createFurniture('custom', px, pz, customData);
        } else {
          createFurniture(selectedFurnitureType, px, pz);
        }

        selectedFurnitureType = null;
        document.querySelectorAll('.furniture-item').forEach(i => i.classList.remove('selected'));
        document.getElementById('custom-section').style.display = 'none';
        updateStatus('Furniture placed. Click to select, drag or use gizmo to edit.');
      }
    }
  } else {
    // deselect on empty click
    setMouseFromEvent(event);
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(furniture);
    if (intersects.length === 0) {
      if (selectedObject) selectedObject.material.emissive?.setHex(0x000000);
      selectedObject = null;
      transformControls.detach();
      updateStatus('Selection cleared. Click furniture to select, or choose type to place new items.');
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
async function saveProject() {
  const title = prompt('Project title:', 'My Room');
  if (!title) return;

  const scene = getSceneState();
  const res = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type':'application/json' },
    body: JSON.stringify({ title, scene })
  });

  if (res.status === 401) {
    alert('Please log in to save projects.');
    window.location = '/login';
    return;
  }

  const data = await res.json();
  if (res.ok) {
    localStorage.setItem('lastProjectId', data.id);
    localStorage.setItem('lastShareKey', data.share_key);
    updateStatus(`Saved! Project ID: ${data.id}`);
    alert(`Saved!\nProject ID: ${data.id}\nShare URL: ${location.origin}/api/p/${data.share_key}`);
  } else {
    alert('Save failed: ' + (data.error || 'Unknown error'));
  }
}


// go!
init();