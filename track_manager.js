import * as THREE from 'three';

export const TRACK_WIDTH = 55; // Mucho más ancho para acomodar el nuevo tamaño

// Definición de los puntos centrales del circuito (X, Z) - ESCALA GIGANTE
const PATH_POINTS = [
    new THREE.Vector3(0, 0, 0),         // Meta / Salida
    new THREE.Vector3(0, 0, -600),      // Recta larguísima inicial
    new THREE.Vector3(200, 0, -800),    // Curva abierta derecha 1
    new THREE.Vector3(500, 0, -800),    // Recta superior
    new THREE.Vector3(700, 0, -600),    // Curva cerrada bajada
    new THREE.Vector3(400, 0, -400),    // Chicane interna 1
    new THREE.Vector3(600, 0, -100),    // Curva amplia hacia meta
    new THREE.Vector3(300, 0, 200),     // Curva inferior derecha
    new THREE.Vector3(-300, 0, 200),    // Recta inferior larga
    new THREE.Vector3(-600, 0, -100),   // Curva amplia izquierda
    new THREE.Vector3(-400, 0, -400),   // Conexión interna
    new THREE.Vector3(-200, 0, -200),   // Última curva antes de meta
    new THREE.Vector3(0, 0, 0)          // Cierre
];

export function setupTrack(scene) {
    // 1. Crear la curva CatmullRom para suavizar el recorrido
    // Tension 0.5 por defecto, lo bajamos un poco para curvas más suaves en largas distancias
    const curve = new THREE.CatmullRomCurve3(PATH_POINTS); 
    curve.tension = 0.4;
    curve.closed = true;
    
    // 2. Generar la geometría de la carretera
    // AUMENTADO: 800 segmentos para que la curva sea suave en un circuito tan grande
    const points = curve.getPoints(800);
    const geometry = new THREE.TubeGeometry(curve, 800, TRACK_WIDTH / 2, 8, true); // Más radio segments (8) para suavidad
    
    // Material de asfalto con textura simple procedural (ruido)
    const roadMaterial = new THREE.MeshStandardMaterial({ 
        color: 0x222222, // Asfalto más oscuro
        roughness: 0.9,
        side: THREE.DoubleSide
    });
    
    const roadMesh = new THREE.Mesh(geometry, roadMaterial);
    // APLANAR: Escalar en Y para que sea plano como una cinta
    roadMesh.scale.y = 0.05; 
    roadMesh.position.y = 0.1; 
    roadMesh.receiveShadow = true;
    scene.add(roadMesh);

    // 3. Generar Línea de Meta
    const startPoint = points[0];
    const nextPoint = points[1];
    
    const dir = new THREE.Vector3().subVectors(nextPoint, startPoint).normalize();
    const angle = Math.atan2(dir.x, dir.z);

    const finishLineGeo = new THREE.PlaneGeometry(TRACK_WIDTH, 12); // Más ancha la línea
    const finishLineMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }); 
    
    const finishLine = new THREE.Mesh(finishLineGeo, finishLineMat);
    finishLine.rotation.x = -Math.PI / 2;
    finishLine.rotation.z = angle + (Math.PI / 2);
    finishLine.position.set(startPoint.x, 0.20, startPoint.z); // Un poco más alto para evitar z-fighting
    scene.add(finishLine);

    // 4. Generar Checkpoints Lógicos
    // Aumentamos MUCHO la resolución para colisiones precisas en circuito gigante
    const checkpointPoints = curve.getSpacedPoints(1200); 
    const checkpoints = checkpointPoints.map((p, index) => ({
        index: index,
        x: p.x,
        z: p.z,
        radius: TRACK_WIDTH // Usamos el nuevo ancho para la detección
    }));

    // Retornamos también la curva y checkpoints de alta resolución para físicas
    return {
        checkpoints: checkpoints,
        startPosition: { x: startPoint.x, z: startPoint.z, rotation: angle },
        curve: curve, // IMPORTANTE: Devolvemos la curva para cálculos matemáticos
        pathPoints: checkpointPoints
    };
}

export function createEnvironment(scene) {
    // Crear Árboles
    const treeGeo = new THREE.ConeGeometry(8, 25, 8); // Árboles más grandes acorde a la escala
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x1a472a, roughness: 0.9 });
    const trunkGeo = new THREE.CylinderGeometry(2, 2, 8);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4d2926 });

    // Generar MUCHOS más árboles y en un radio mucho mayor
    
    for (let i = 0; i < 600; i++) { // 600 árboles
        const angle = Math.random() * Math.PI * 2;
        
        // Radio aleatorio cubriendo todo el mapa gigante (aprox 1000x1000)
        const radius = 100 + Math.random() * 900; 
        
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;

        // Lógica simple para evitar poner árboles JUSTO en el centro (0,0) donde sale el coche
        // (En un juego pro usaríamos Raycaster contra la pista, pero esto ahorra cómputo)
        if (Math.abs(x) < 50 && Math.abs(z) < 50) continue; 

        const group = new THREE.Group();
        
        const trunk = new THREE.Mesh(trunkGeo, trunkMat);
        trunk.position.y = 4;
        trunk.castShadow = true;
        
        const leaves = new THREE.Mesh(treeGeo, treeMat);
        leaves.position.y = 16.5;
        leaves.castShadow = true;

        group.add(trunk);
        group.add(leaves);

        group.position.set(x, 0, z);
        
        // Escala aleatoria
        const s = 1 + Math.random() * 1.5; // Árboles variados
        group.scale.set(s, s, s);

        scene.add(group);
    }
}