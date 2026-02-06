export class RaceSystem {
    constructor(totalLaps, checkpoints) {
        this.totalLaps = totalLaps;
        this.checkpoints = checkpoints; // Array de puntos {x, z, radius}
        
        // Estado del jugador
        this.currentLap = 1;
        this.nextCheckpointIndex = 1; // Empezamos buscando el checkpoint 1 (el 0 es la meta/salida)
        this.isFinished = false;
        
        // Configuracion de detección
        this.detectionThreshold = 25; // Aumentado ligeramente para evitar fallos a alta velocidad

        // Temporizador
        this.startTime = 0;
        this.finishTime = 0;
    }

    startRace() {
        this.startTime = Date.now();
    }

    getCurrentTime() {
        if (this.startTime === 0) return 0;
        if (this.isFinished) return this.finishTime - this.startTime;
        return Date.now() - this.startTime;
    }

    formatTime(ms) {
        const minutes = Math.floor(ms / 60000);
        const seconds = Math.floor((ms % 60000) / 1000);
        const milliseconds = Math.floor((ms % 1000) / 10);

        const m = minutes < 10 ? '0' + minutes : minutes;
        const s = seconds < 10 ? '0' + seconds : seconds;
        const cs = milliseconds < 10 ? '0' + milliseconds : milliseconds;
        
        return `${m}:${s}.${cs}`;
    }

    update(carPosition) {
        if (this.isFinished) return;

        // Obtener el checkpoint objetivo actual
        const targetCP = this.checkpoints[this.nextCheckpointIndex];

        // Calcular distancia al checkpoint objetivo
        const dx = carPosition.x - targetCP.x;
        const dz = carPosition.z - targetCP.z;
        const distance = Math.sqrt(dx*dx + dz*dz);

        // Si estamos cerca del checkpoint
        if (distance < this.detectionThreshold) {
            // Avanzar al siguiente checkpoint
            this.nextCheckpointIndex++;

            // Si hemos pasado todos los checkpoints del array (vuelta completa)
            if (this.nextCheckpointIndex >= this.checkpoints.length) {
                this.completeLap();
            }
        }
    }

    completeLap() {
        this.nextCheckpointIndex = 0; // Reiniciar checkpoints
        
        // Comprobar si terminamos carrera
        if (this.currentLap >= this.totalLaps) {
            this.isFinished = true;
            this.finishTime = Date.now();
            console.log("¡CARRERA TERMINADA!");
        } else {
            this.currentLap++;
            console.log(`Vuelta ${this.currentLap} comenzada`);
        }
    }

    // Obtener estado para enviar por red o mostrar en HUD
    getStatus() {
        return {
            lap: this.currentLap,
            finished: this.isFinished,
            progress: this.nextCheckpointIndex,
            timeStr: this.formatTime(this.getCurrentTime())
        };
    }
}