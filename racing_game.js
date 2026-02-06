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
let mySkin = "manu"; // Selección por defecto
let currentRoomId = null;
let playerRole = null; 
let roomRef = null;
let playerQueueRef = ref(db, 'queue_racing');
let myQueueRef = null; // Referencia para poder borrarme luego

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
const MAX_SPEED = 3.2; // Un poco más rápido para el circuito grande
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
    mySkin = selectCar.value; // Guardar selección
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

// --- 4. SISTEMA DE MATCHMAKING (CORREGIDO) ---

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
        skin: mySkin, // Enviamos el skin elegido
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

        // Solo actuamos si somos uno de los dos primeros
        if (myQueueKey === player1.key) {
            // Soy el HOST potencial
            if (!currentRoomId) { 
                // IMPORTANTE: Desconectar listener para no disparar lógica doble
                off(playerQueueRef); 
                playerRole = 'host';
                statusDiv.innerText = "Creando circuito...";
                createRoom(player1, player2);
            }
        } else if (myQueueKey === player2.key) {
            // Soy el CLIENTE potencial
            if (!currentRoomId) {
                // IMPORTANTE: Desconectar listener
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

    // NOTA: NO borramos de la cola todavía para evitar que el cliente desaparezca antes de conectar
    
    const initialGameState = {
        players: {
            host: { 
                id: p1Data.id, 
                name: p1Data.name, 
                skin: p1Data.skin, // Guardamos skin
                x: 0, z: 0, rotation: 0, lap: 1, finished: false 
            },
            client: { 
                id: p2Data.id, 
                name: p2Data.name, 
                skin: p2Data.skin, // Guardamos skin
                x: 0, z: 0, rotation: 0, lap: 1, finished: false 
            }
        },
        status: 'playing',
        startTime: 0 
    };

    onDisconnect(roomRef).remove();
    await set(roomRef, initialGameState);
    
    // Iniciar
    setTimeout(() => {
        update(roomRef, { startTime: Date.now() + 3000 });
        // Ahora que la sala está creada y con datos, iniciamos.
        // Pasamos los datos iniciales para saber las skins
        startGameSetup(initialGameState);
    }, 500);
}

function waitForRoom(roomId, p1Data, p2Data) {
    currentRoomId = roomId;
    roomRef = ref(db, `rooms_racing/${roomId}`);
    
    // Esperar a que la sala exista
    const unsub = onValue(roomRef, (snapshot) => {
        if (snapshot.exists()) {
            const data = snapshot.val();
            // Verificamos que los datos de jugadores estén listos
            if (data.players && data.players.host && data.players.client) {
                unsub(); // Dejar de escuchar la creación
                onDisconnect(roomRef).remove();
                startGameSetup(data);
            }
        }
    });
}

// --- 5. INICIALIZACIÓN DEL JUEGO 3D ---

function startGameSetup(roomData) {
    // AQUI es seguro borrarse de la cola, porque ya estamos conectados a la sala
    if (myQueueRef) {
        remove(myQueueRef);
    }

    uiContainer.style.display = 'none';
    gameContainer.style.display = 'block';
    hud.style.display = 'block';
    
    // Extraer skins de los datos de la sala
    // Si no hay skin, por defecto manu y chatter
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
    scene.fog = new THREE.Fog(0x87CEEB, 40, 600); // Niebla más lejana para circuito grande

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
    dirLight.shadow.mapSize.width = 4096; // Más calidad de sombra
    dirLight.shadow.mapSize.height = 4096;
    scene.add(dirLight);

    // Suelo infinito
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
    createEnvironment(scene);

    raceSystem = new RaceSystem(TOTAL_LAPS, trackData.checkpoints);

    // Posiciones de salida
    const startX = trackData.startPosition.x;
    const startZ = trackData.startPosition.z;
    const startRot = trackData.startPosition.rotation;
    
    // Separación horizontal para la salida basada en el nuevo ancho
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
    
    // --- MAPEO DE NUEVOS PERSONAJES ---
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

    // Carga de texturas con fallback por seguridad
    const myTex = textureLoader.load(myTextureFile || 'manu.png');
    const rivalTex = textureLoader.load(rivalTextureFile || 'chatter.png');

    // Colores base (solo para el cubo físico debajo del sprite, por si acaso)
    const myColor = 0xffffff;
    const rivalColor = 0xcccccc;

    myCarMesh = createCarMesh(myColor, myTex); 
    rivalCarMesh = createCarMesh(rivalColor, rivalTex); 

    scene.add(myCarMesh);
    scene.add(rivalCarMesh);
    updateVisuals();

    window.addEventListener('resize', onWindowResize, false);
}

function createCarMesh(color, spriteTexture) {
    const group = new THREE.Group();
    // Cuerpo físico (invisible o base)
    const geometry = new THREE.BoxGeometry(2, 1, 4);
    const material = new THREE.MeshStandardMaterial({ color: 0x333333, transparent: true, opacity: 0.5 });
    const carBody = new THREE.Mesh(geometry, material);
    carBody.position.y = 0.5;
    carBody.castShadow = true;
    group.add(carBody);
    
    // Sprite visual (Personaje)
    const spriteMat = new THREE.MeshBasicMaterial({ map: spriteTexture, transparent: true, side: THREE.DoubleSide, alphaTest: 0.5 });
    // Ajustamos la proporción para que no se vean estirados los personajes (verticales)
    const spriteGeo = new THREE.PlaneGeometry(4, 6); 
    const spriteMesh = new THREE.Mesh(spriteGeo, spriteMat);
    spriteMesh.position.set(0, 3.5, 0); // Elevado para que los pies toquen el suelo imaginario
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

function checkTrackLimits() {
    if (!trackCurve || !trackPoints) return;
    const carPos = new THREE.Vector3(myCarState.x, 0, myCarState.z);
    let closestDist = 99999; // Aumentado para el mapa grande
    let closestPoint = null;

    // Aumentamos el rango de búsqueda porque el array de puntos es mucho más grande (1200 puntos)
    const range = 50; 
    
    // Normalizamos el índice respecto a la nueva longitud de arrays
    const ratio = trackPoints.length / raceSystem.checkpoints.length;
    const centerIndex = Math.floor(raceSystem.nextCheckpointIndex * ratio);
    
    const startIndex = Math.max(0, centerIndex - range);
    const endIndex = Math.min(trackPoints.length, centerIndex + range);

    for (let i = startIndex; i < endIndex; i++) {
        const p = trackPoints[i];
        const d = (p.x - carPos.x)**2 + (p.z - carPos.z)**2;
        if (d < closestDist) { closestDist = d; closestPoint = p; }
    }
    
    // Fallback búsqueda global si nos perdemos (útil en mapa grande)
    if (!closestPoint) {
        // Búsqueda saltando índices para rendimiento
        for (let i = 0; i < trackPoints.length; i += 10) {
             const p = trackPoints[i];
             const d = (p.x - carPos.x)**2 + (p.z - carPos.z)**2;
             if (d < closestDist) { closestDist = d; closestPoint = p; }
        }
    }
    
    if (closestPoint) {
        const realDist = Math.sqrt(closestDist);
        const limit = (TRACK_WIDTH / 2) - 2; // Margen interno

        if (realDist > limit) {
            const normalX = (carPos.x - closestPoint.x) / realDist;
            const normalZ = (carPos.z - closestPoint.z) / realDist;
            const overlap = realDist - limit;
            
            // Corrección de posición
            myCarState.x -= normalX * overlap;
            myCarState.z -= normalZ * overlap;
            
            // Rebote / Fricción contra muro invisible
            const dot = myCarState.velocity.x * normalX + myCarState.velocity.z * normalZ;
            if (dot > 0) {
                myCarState.velocity.x -= 1.5 * dot * normalX; 
                myCarState.velocity.z -= 1.5 * dot * normalZ;
                // Pérdida de velocidad por choque
                myCarState.velocity.x *= 0.5;
                myCarState.velocity.z *= 0.5;
            }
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
    const relativeCameraOffset = new THREE.Vector3(0, 12, -18); // Cámara más alta y lejos
    const cameraOffset = relativeCameraOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), myCarState.rotation);
    const lookAheadFactor = myCarState.speed * 8; // Mira más adelante
    const targetPos = new THREE.Vector3(
        myCarState.x + cameraOffset.x,
        12, 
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