import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { 
    getDatabase, 
    ref, 
    set, 
    onValue, 
    push, 
    remove, 
    onDisconnect, 
    update,
    off 
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";
import * as THREE from 'three';

// IMPORTAR MÓDULOS
import { setupTrack, createEnvironment, TRACK_WIDTH } from './track_manager.js';
import { RaceSystem } from './race_logic.js';

// --- 1. CONFIGURACIÓN FIREBASE ---
const firebaseConfig = {
    apiKey: "AIzaSyBxlmzjYjOEAwc_DVtFpt9DnN7XnuRkbKw",
    authDomain: "silenos-fc5e5.firebaseapp.com",
    databaseURL: "https://silenos-fc5e5-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "silenos-fc5e5",
    storageBucket: "silenos-fc5e5.firebasestorage.app",
    messagingSenderId: "314671855826",
    appId: "1:314671855826:web:ea0af5cd962baa1fd6150b",
    measurementId: "G-V636CRYZ8X"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

// --- 2. VARIABLES DOM Y GLOBALES DEL JUEGO ---
const uiContainer = document.getElementById('ui-container');
const loginScreen = document.getElementById('login-screen');
const lobbyScreen = document.getElementById('lobby-screen');
const statusDiv = document.getElementById('status');
const btnSearch = document.getElementById('btn-search');
const inputName = document.getElementById('username');
const selectCar = document.getElementById('car-select'); 
const gameContainer = document.getElementById('game-container');
const hud = document.getElementById('hud');
const p1Info = document.getElementById('p1-info');
const p2Info = document.getElementById('p2-info');
const timerDisplay = document.getElementById('timer-display');

// Identidad y Red
let myId = 'racer_' + Math.random().toString(36).substr(2, 9);
let myName = "Anon";
let mySkin = "manu"; 
let currentRoomId = null;
let playerRole = null; 
let roomRef = null;
let playerQueueRef = ref(db, 'queue_racing');
let myQueueRef = null;

// Variables Three.js
let scene, camera, renderer;
let myCarMesh, rivalCarMesh;
let ground;
let textureLoader;
let trackCurve; 
let trackPoints;

// Lógica de Carrera
let raceSystem;
const TOTAL_LAPS = 3;

// Estado del juego
let gameActive = false;
let currentTrackIndex = 0; // NUEVO: Rastreador de posición física independiente

// Estado Local
let myCarState = {
    x: 0,
    y: 0, 
    z: 0,
    rotation: 0,
    velocity: { x: 0, z: 0 },
    speed: 0,
    name: '',
    lap: 1,
    finished: false
};

// Estado Rival
let rivalCarState = {
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    name: '',
    lap: 1,
    finished: false
};

// Configuración de Coche
const MAX_SPEED = 3.2; 
const ACCELERATION = 0.06;
const FRICTION = 0.98;
const TURN_SPEED = 0.045;
const DRIFT_FACTOR = 0.96;

// Input
let keys = { w: false, a: false, s: false, d: false };

// --- 3. LISTENERS DE UI Y INPUT ---
btnSearch.addEventListener('click', () => {
    const name = inputName.value.trim();
    if (!name) {
        statusDiv.innerText = "Introduce un nombre válido.";
        return;
    }
    myName = name;
    mySkin = selectCar.value; 
    joinMatchmaking();
});

window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (keys.hasOwnProperty(k)) keys[k] = true;
});

window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (keys.hasOwnProperty(k)) keys[k] = false;
});

// --- 4. SISTEMA DE MATCHMAKING ---

async function joinMatchmaking() {
    loginScreen.style.display = 'none';
    lobbyScreen.style.display = 'block';
    statusDiv.innerText = "Buscando corredor...";

    myQueueRef = push(playerQueueRef);
    const myQueueKey = myQueueRef.key;
    
    onDisconnect(myQueueRef).remove();

    await set(myQueueRef, {
        id: myId,
        name: myName,
        skin: mySkin, 
        joinedAt: Date.now()
    });

    // Escuchar la cola
    onValue(playerQueueRef, async (snapshot) => {
        if (!snapshot.exists()) return;

        const queueData = snapshot.val();
        const queueList = Object.keys(queueData).map(key => ({
            key: key,
            ...queueData[key]
        })).sort((a, b) => a.joinedAt - b.joinedAt);

        if (queueList.length < 2) {
            statusDiv.innerText = "Esperando rival en boxes...";
            return;
        }

        const player1 = queueList[0];
        const player2 = queueList[1];

        if (myQueueKey === player1.key) {
            if (!currentRoomId) { 
                off(playerQueueRef); 
                playerRole = 'host';
                statusDiv.innerText = "Creando circuito...";
                createRoom(player1, player2);
            }
        } else if (myQueueKey === player2.key) {
            if (!currentRoomId) {
                off(playerQueueRef); 
                playerRole = 'client';
                statusDiv.innerText = "Sincronizando motores...";
                const roomId = `${player1.id}_${player2.id}`;
                waitForRoom(roomId, player1, player2);
            }
        }
    });
}

async function createRoom(p1Data, p2Data) {
    const roomId = `${p1Data.id}_${p2Data.id}`;
    currentRoomId = roomId;
    roomRef = ref(db, `rooms_racing/${roomId}`);
    
    const initialGameState = {
        players: {
            host: { 
                id: p1Data.id, 
                name: p1Data.name, 
                skin: p1Data.skin, 
                x: 0, z: 0, rotation: 0, lap: 1, finished: false 
            },
            client: { 
                id: p2Data.id, 
                name: p2Data.name, 
                skin: p2Data.skin, 
                x: 0, z: 0, rotation: 0, lap: 1, finished: false 
            }
        },
        status: 'playing',
        startTime: 0 
    };

    onDisconnect(roomRef).remove();
    await set(roomRef, initialGameState);
    
    setTimeout(() => {
        update(roomRef, { startTime: Date.now() + 3000 });
        startGameSetup(initialGameState);
    }, 500);
}

function waitForRoom(roomId, p1Data, p2Data) {
    currentRoomId = roomId;
    roomRef = ref(db, `rooms_racing/${roomId}`);
    
    const unsub = onValue(roomRef, (snapshot) => {
        if (snapshot.exists()) {
            const data = snapshot.val();
            if (data.players && data.players.host && data.players.client) {
                unsub(); 
                onDisconnect(roomRef).remove();
                startGameSetup(data);
            }
        }
    });
}

// --- 5. INICIALIZACIÓN DEL JUEGO 3D ---

function startGameSetup(roomData) {
    if (myQueueRef) {
        remove(myQueueRef);
    }

    uiContainer.style.display = 'none';
    gameContainer.style.display = 'block';
    hud.style.display = 'block';
    
    const hostSkin = roomData.players.host.skin || 'manu';
    const clientSkin = roomData.players.client.skin || 'chatter';

    init3D(hostSkin, clientSkin);
    syncGame();

    raceSystem.startRace();
    gameActive = true;
    animate();
}

function init3D(hostSkin, clientSkin) {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87CEEB); 
    scene.fog = new THREE.Fog(0x87CEEB, 40, 600); 

    camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 2000);
    camera.position.set(0, 10, -10);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    gameContainer.appendChild(renderer.domElement);

    // Luces
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(100, 200, 100);
    dirLight.castShadow = true;
    dirLight.shadow.camera.left = -500;
    dirLight.shadow.camera.right = 500;
    dirLight.shadow.camera.top = 500;
    dirLight.shadow.camera.bottom = -500;
    dirLight.shadow.mapSize.width = 4096;
    dirLight.shadow.mapSize.height = 4096;
    scene.add(dirLight);

    // Suelo
    const planeGeometry = new THREE.PlaneGeometry(3000, 3000);
    const planeMaterial = new THREE.MeshStandardMaterial({ color: 0x2b4a2c, roughness: 1 });
    ground = new THREE.Mesh(planeGeometry, planeMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Circuito
    const trackData = setupTrack(scene);
    trackCurve = trackData.curve;
    trackPoints = trackData.pathPoints;
    
    createEnvironment(scene, trackPoints);

    raceSystem = new RaceSystem(TOTAL_LAPS, trackData.checkpoints);

    // Posiciones de salida
    const startX = trackData.startPosition.x;
    const startZ = trackData.startPosition.z;
    const startRot = trackData.startPosition.rotation;
    
    // Inicializamos el rastreador de segmento en el inicio (índice 0)
    currentTrackIndex = 0; 

    const offsetX = Math.cos(startRot) * 10; 
    const offsetZ = Math.sin(startRot) * 10;

    if (playerRole === 'host') {
        myCarState.x = startX - offsetZ; 
        myCarState.z = startZ + offsetX;
        myCarState.rotation = startRot;
        
        rivalCarState.x = startX + offsetZ;
        rivalCarState.z = startZ - offsetX;
        rivalCarState.rotation = startRot;
    } else {
        myCarState.x = startX + offsetZ;
        myCarState.z = startZ - offsetX;
        myCarState.rotation = startRot;

        rivalCarState.x = startX - offsetZ;
        rivalCarState.z = startZ + offsetX;
        rivalCarState.rotation = startRot;
    }

    // Texturas
    textureLoader = new THREE.TextureLoader();
    
    const skinMap = {
        'belen': 'belen.png',
        'chatter': 'chatter.png',
        'coco': 'coco.png',
        'manu': 'manu.png',
        'monta': 'monta.png',
        'urtza': 'urtza.png'
    };

    const myTextureFile = (playerRole === 'host') ? skinMap[hostSkin] : skinMap[clientSkin];
    const rivalTextureFile = (playerRole === 'host') ? skinMap[clientSkin] : skinMap[hostSkin];

    const myTex = textureLoader.load(myTextureFile || 'manu.png');
    const rivalTex = textureLoader.load(rivalTextureFile || 'chatter.png');

    myCarMesh = createCarMesh(0xffffff, myTex); 
    rivalCarMesh = createCarMesh(0xcccccc, rivalTex); 

    scene.add(myCarMesh);
    scene.add(rivalCarMesh);
    updateVisuals();

    window.addEventListener('resize', onWindowResize, false);
}

function createCarMesh(color, spriteTexture) {
    const group = new THREE.Group();
    // Cuerpo físico transparente
    const geometry = new THREE.BoxGeometry(2, 1, 4);
    const material = new THREE.MeshStandardMaterial({ color: 0x333333, transparent: true, opacity: 0 }); 
    const carBody = new THREE.Mesh(geometry, material);
    carBody.position.y = 0.5;
    group.add(carBody);
    
    // Sombra falsa
    const shadowGeo = new THREE.CylinderGeometry(1.5, 1.5, 0.1, 32);
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0.6, transparent: true });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.1;
    group.add(shadow);

    // Sprite visual
    const spriteMat = new THREE.MeshBasicMaterial({ map: spriteTexture, transparent: true, side: THREE.DoubleSide, alphaTest: 0.5 });
    const spriteGeo = new THREE.PlaneGeometry(4, 6); 
    const spriteMesh = new THREE.Mesh(spriteGeo, spriteMat);
    spriteMesh.position.set(0, 3.5, 0); 
    group.add(spriteMesh);
    
    return group;
}

// --- 6. BUCLE PRINCIPAL ---

function animate() {
    if (!gameActive) return;
    updatePhysics();
    updateRaceLogic();
    updateNetwork();
    updateVisuals();
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
}

function updatePhysics() {
    if (myCarState.finished) {
        myCarState.speed *= 0.95;
        myCarState.velocity.x *= 0.95;
        myCarState.velocity.z *= 0.95;
        return;
    }
    let accel = 0;
    if (keys.w) accel = ACCELERATION;
    if (keys.s) accel = -ACCELERATION * 0.5;

    if (Math.abs(myCarState.speed) > 0.1) {
        const dir = (myCarState.speed > 0) ? 1 : -1;
        if (keys.a) myCarState.rotation += TURN_SPEED * dir;
        if (keys.d) myCarState.rotation -= TURN_SPEED * dir;
    }

    const forwardX = Math.sin(myCarState.rotation);
    const forwardZ = Math.cos(myCarState.rotation);
    myCarState.velocity.x += forwardX * accel;
    myCarState.velocity.z += forwardZ * accel;
    myCarState.velocity.x *= FRICTION;
    myCarState.velocity.z *= FRICTION;

    const currentSpeedMag = Math.sqrt(myCarState.velocity.x**2 + myCarState.velocity.z**2);
    if (currentSpeedMag > 0.01) {
        myCarState.velocity.x = myCarState.velocity.x * DRIFT_FACTOR + (forwardX * currentSpeedMag) * (1 - DRIFT_FACTOR);
        myCarState.velocity.z = myCarState.velocity.z * DRIFT_FACTOR + (forwardZ * currentSpeedMag) * (1 - DRIFT_FACTOR);
    }
    if (currentSpeedMag > MAX_SPEED) {
        const ratio = MAX_SPEED / currentSpeedMag;
        myCarState.velocity.x *= ratio;
        myCarState.velocity.z *= ratio;
    }
    myCarState.speed = (keys.s) ? -currentSpeedMag : currentSpeedMag;

    checkTrackLimits();

    myCarState.x += myCarState.velocity.x;
    myCarState.z += myCarState.velocity.z;
}

// --- COLISIONES CORREGIDAS PARA COINCIDIR EXACTAMENTE CON EL CIRCUITO VISUAL ---
function checkTrackLimits() {
    if (!trackPoints || trackPoints.length < 2) return;
    
    const carPos = new THREE.Vector3(myCarState.x, 0, myCarState.z);
    const len = trackPoints.length;

    // 1. Búsqueda Local Optimizada:
    // En lugar de usar la lógica de carrera, buscamos geométricamente cerca de donde estábamos antes.
    // Esto asegura que si derrapas, el juego sabe que pared tienes al lado, no la de 3 curvas más adelante.
    const searchRange = 150; // Buscamos 150 puntos adelante y atrás
    let closestDistSq = Infinity;
    let bestSegmentIndex = -1;

    for (let i = -searchRange; i <= searchRange; i++) {
        // Manejo circular de índices
        let idx = currentTrackIndex + i;
        while (idx < 0) idx += len;
        while (idx >= len) idx -= len;
        
        // Segmento P1 -> P2
        let nextIdx = idx + 1;
        if (nextIdx >= len) nextIdx = 0;

        const p1 = trackPoints[idx];
        const p2 = trackPoints[nextIdx];

        // Calcular punto más cercano en este segmento de línea
        const vX = p2.x - p1.x;
        const vZ = p2.z - p1.z;
        const wX = carPos.x - p1.x;
        const wZ = carPos.z - p1.z;

        const c1 = wX * vX + wZ * vZ; // Producto punto
        const c2 = vX * vX + vZ * vZ; // Longitud cuadrada del segmento

        let b = 0;
        if (c2 > 0) b = c1 / c2;
        b = Math.max(0, Math.min(1, b)); // Clampear al segmento

        // Punto proyectado
        const pX = p1.x + b * vX;
        const pZ = p1.z + b * vZ;

        const distSq = (carPos.x - pX)**2 + (carPos.z - pZ)**2;

        if (distSq < closestDistSq) {
            closestDistSq = distSq;
            bestSegmentIndex = idx;
        }
    }

    // Actualizamos el índice actual para la siguiente frame
    if (bestSegmentIndex !== -1) {
        currentTrackIndex = bestSegmentIndex;
    }

    // 2. Comprobar colisión contra el radio del tubo
    // TRACK_WIDTH es 55, el radio es 27.5.
    // Restamos 2.0 unidades como "radio del coche" para que no se vea que atraviesa la pared.
    const tubeRadius = (TRACK_WIDTH / 2) - 2.0; 
    const currentDist = Math.sqrt(closestDistSq);

    if (currentDist > tubeRadius) {
        // --- COLISIÓN DETECTADA ---
        
        // Recalcular el punto exacto en la línea central del mejor segmento
        let idx = currentTrackIndex;
        let nextIdx = idx + 1;
        if (nextIdx >= len) nextIdx = 0;
        
        const p1 = trackPoints[idx];
        const p2 = trackPoints[nextIdx];
        
        const vX = p2.x - p1.x;
        const vZ = p2.z - p1.z;
        const wX = carPos.x - p1.x;
        const wZ = carPos.z - p1.z;
        const c1 = wX * vX + wZ * vZ;
        const c2 = vX * vX + vZ * vZ;
        let b = Math.max(0, Math.min(1, c1 / c2));
        
        const centerX = p1.x + b * vX;
        const centerZ = p1.z + b * vZ;

        // Vector Normal (del centro de la pista hacia el coche)
        // Usamos esto para empujar el coche hacia adentro
        let normalX = carPos.x - centerX;
        let normalZ = carPos.z - centerZ;
        
        // Normalizar
        const length = Math.sqrt(normalX*normalX + normalZ*normalZ);
        if (length > 0) {
            normalX /= length;
            normalZ /= length;
        }

        // Empujar coche dentro de la pista (Corrección de Posición)
        const overlap = currentDist - tubeRadius;
        myCarState.x -= normalX * overlap;
        myCarState.z -= normalZ * overlap;

        // Rebote (Corrección de Velocidad)
        const dot = myCarState.velocity.x * normalX + myCarState.velocity.z * normalZ;
        
        // Solo rebotar si nos estamos moviendo hacia la pared
        if (dot > 0) {
            // Reflejar vector de velocidad
            myCarState.velocity.x -= 1.3 * dot * normalX; // 1.3 = un poco de rebote extra
            myCarState.velocity.z -= 1.3 * dot * normalZ;
            
            // Perder velocidad por el choque (Fricción de muro)
            myCarState.velocity.x *= 0.5;
            myCarState.velocity.z *= 0.5;
            myCarState.speed *= 0.5; 
        }
    }
}

function updateRaceLogic() {
    raceSystem.update(myCarState);
    const status = raceSystem.getStatus();
    myCarState.lap = status.lap;
    myCarState.finished = status.finished;
    timerDisplay.innerText = status.timeStr;
}

function updateVisuals() {
    if (myCarMesh) {
        myCarMesh.position.x = myCarState.x;
        myCarMesh.position.z = myCarState.z;
        myCarMesh.rotation.y = myCarState.rotation;
    }
    if (rivalCarMesh) {
        rivalCarMesh.position.x += (rivalCarState.x - rivalCarMesh.position.x) * 0.2;
        rivalCarMesh.position.z += (rivalCarState.z - rivalCarMesh.position.z) * 0.2;
        rivalCarMesh.rotation.y = rivalCarState.rotation;
    }
    const relativeCameraOffset = new THREE.Vector3(0, 15, -22); 
    const cameraOffset = relativeCameraOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), myCarState.rotation);
    const lookAheadFactor = myCarState.speed * 10; 
    const targetPos = new THREE.Vector3(
        myCarState.x + cameraOffset.x,
        15, 
        myCarState.z + cameraOffset.z
    );
    camera.position.lerp(targetPos, 0.1);
    camera.lookAt(
        myCarState.x + (Math.sin(myCarState.rotation) * lookAheadFactor), 
        1, 
        myCarState.z + (Math.cos(myCarState.rotation) * lookAheadFactor)
    );

    let myStatusText = `${myName.toUpperCase()}: ${Math.round(Math.abs(myCarState.speed) * 100)} km/h | VUELTA ${myCarState.lap}/${TOTAL_LAPS}`;
    if (myCarState.finished) myStatusText = "¡TERMINADO!";
    p1Info.innerText = myStatusText;

    let rivalStatusText = `${rivalCarState.name || 'RIVAL'}: RIVAL | VUELTA ${rivalCarState.lap}/${TOTAL_LAPS}`;
    if (rivalCarState.finished) rivalStatusText = `${rivalCarState.name} HA FINALIZADO!`;
    p2Info.innerText = rivalStatusText;
}

// --- 7. RED ---

function updateNetwork() {
    if (!roomRef) return;
    const myPath = (playerRole === 'host') ? 'players/host' : 'players/client';
    update(roomRef, {
        [`${myPath}/x`]: myCarState.x,
        [`${myPath}/z`]: myCarState.z,
        [`${myPath}/rotation`]: myCarState.rotation,
        [`${myPath}/lap`]: myCarState.lap,
        [`${myPath}/finished`]: myCarState.finished
    });
}

function syncGame() {
    onValue(roomRef, (snapshot) => {
        const data = snapshot.val();
        if (!data) return;
        let rivalData;
        if (playerRole === 'host') {
            rivalData = data.players.client;
        } else {
            rivalData = data.players.host;
        }
        if (rivalData) {
            rivalCarState.x = rivalData.x;
            rivalCarState.z = rivalData.z;
            rivalCarState.rotation = rivalData.rotation;
            rivalCarState.name = rivalData.name;
            rivalCarState.lap = rivalData.lap || 1;
            rivalCarState.finished = rivalData.finished || false;
        }
        if (raceSystem.startTime === 0 && data.startTime && data.startTime > 0) {
            raceSystem.startTime = data.startTime;
        }
    });
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}