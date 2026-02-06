import * as THREE from 'three';

export const TRACK_WIDTH = 55; // Ancho visual del circuito

// Definición de los puntos centrales del circuito (X, Z)
const PATH_POINTS = [
    new THREE.Vector3(0, 0, 0),         // Meta / Salida
    new THREE.Vector3(0, 0, -600),      // Recta larguísima inicial
    new THREE.Vector3(200, 0, -800),    // Curva abierta derecha 1
    new THREE.Vector3(500, 0, -800),    // Recta superior
    new THREE.Vector3(750, 0, -550),    // Curva cerrada bajada
    new THREE.Vector3(400, 0, -350),    // Chicane interna 1
    new THREE.Vector3(600, 0, -50),     // Curva amplia hacia meta
    new THREE.Vector3(300, 0, 250),     // Curva inferior derecha
    new THREE.Vector3(-300, 0, 250),    // Recta inferior larga
    new THREE.Vector3(-650, 0, -100),   // Curva amplia izquierda extrema
    new THREE.Vector3(-400, 0, -450),   // Conexión interna
    new THREE.Vector3(-200, 0, -200),   // Última curva antes de meta
    new THREE.Vector3(0, 0, 0)          // Cierre
];

export function setupTrack(scene) {
    // 1. Crear la curva CatmullRom
    const curve = new THREE.CatmullRomCurve3(PATH_POINTS); 
    curve.tension = 0.4;
    curve.closed = true;
    
    // 2. Generar la geometría de la carretera
    // 1500 segmentos visuales
    const geometry = new THREE.TubeGeometry(curve, 1500, TRACK_WIDTH / 2, 8, true);
    
    // Material de asfalto
    const roadMaterial = new THREE.MeshStandardMaterial({ 
        color: 0x222222, 
        roughness: 0.9,
        side: THREE.DoubleSide
    });
    
    const roadMesh = new THREE.Mesh(geometry, roadMaterial);
    roadMesh.scale.y = 0.05; // Aplanado
    roadMesh.position.y = 0.1; 
    roadMesh.receiveShadow = true;
    scene.add(roadMesh);

    // 3. Generar Línea de Meta
    const points = curve.getPoints(1500);
    const startPoint = points[0];
    const nextPoint = points[1];
    
    const dir = new THREE.Vector3().subVectors(nextPoint, startPoint).normalize();
    const angle = Math.atan2(dir.x, dir.z);

    const finishLineGeo = new THREE.PlaneGeometry(TRACK_WIDTH, 12);
    const finishLineMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }); 
    
    const finishLine = new THREE.Mesh(finishLineGeo, finishLineMat);
    finishLine.rotation.x = -Math.PI / 2;
    finishLine.rotation.z = angle + (Math.PI / 2);
    finishLine.position.set(startPoint.x, 0.20, startPoint.z);
    scene.add(finishLine);

    // 4. Generar Puntos de Lógica (Checkpoints y Física)
    // Usamos ALTA resolución (3000 puntos) para que los segmentos de línea sean muy suaves
    const checkpointPoints = curve.getSpacedPoints(3000); 
    const checkpoints = checkpointPoints.map((p, index) => ({
        index: index,
        x: p.x,
        z: p.z,
        radius: TRACK_WIDTH
    }));

    return {
        checkpoints: checkpoints,
        startPosition: { x: startPoint.x, z: startPoint.z, rotation: angle },
        curve: curve,
        pathPoints: checkpointPoints
    };
}

export function createEnvironment(scene, trackPoints) {
    const treeGeo = new THREE.ConeGeometry(8, 25, 8);
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x1a472a, roughness: 0.9 });
    const trunkGeo = new THREE.CylinderGeometry(2, 2, 8);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4d2926 });

    const totalTrees = 800;
    let createdTrees = 0;
    
    // MARGEN DE SEGURIDAD AUMENTADO
    // (Ancho pista / 2) + 20 unidades extra para asegurar que no tocan ni el borde
    const safetyDistance = (TRACK_WIDTH / 2) + 20; 
    const safetyDistanceSq = safetyDistance * safetyDistance;

    for (let i = 0; i < totalTrees * 3; i++) {
        if (createdTrees >= totalTrees) break;

        const angle = Math.random() * Math.PI * 2;
        const radius = 100 + Math.random() * 1100;
        
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;

        // Verificación de colisión con pista
        let tooClose = false;
        
        // Saltamos de 20 en 20 puntos para optimizar, dado que tenemos 3000 puntos es seguro
        for (let j = 0; j < trackPoints.length; j += 20) {
            const tp = trackPoints[j];
            const dx = x - tp.x;
            const dz = z - tp.z;
            const distSq = dx*dx + dz*dz;

            if (distSq < safetyDistanceSq) {
                tooClose = true;
                break;
            }
        }

        if (tooClose) continue;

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
        
        const s = 1 + Math.random() * 1.5;
        group.scale.set(s, s, s);

        scene.add(group);
        createdTrees++;
    }
}