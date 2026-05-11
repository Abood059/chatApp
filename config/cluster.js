const cluster = require('cluster');
const os = require('os');
const logger = require('./logger');

class ClusterService {
  constructor() {
    this.numCPUs = os.cpus().length;
    this.workers = new Map();
    this.isMaster = cluster.isMaster;
    this.isWorker = cluster.isWorker;
  }

  // Start cluster with optimal worker count
  startCluster(app, options = {}) {
    const {
      workers = this.numCPUs,
      enableGracefulShutdown = true,
      maxRestarts = 10,
      restartDelay = 5000
    } = options;

    if (this.isMaster) {
      logger.info(`Starting cluster with ${workers} workers`);
      
      // Fork workers
      for (let i = 0; i < workers; i++) {
        this.forkWorker(i);
      }

      // Handle worker events
      this.setupWorkerEvents(maxRestarts, restartDelay);

      // Handle process events
      if (enableGracefulShutdown) {
        this.setupGracefulShutdown();
      }

      // Setup load balancing
      this.setupLoadBalancing();

      return { isMaster: true, workers: this.workers.size };
    } else {
      // Worker process - start the application
      logger.info(`Worker ${process.pid} started`);
      return { isMaster: false, workerId: cluster.worker.id };
    }
  }

  forkWorker(workerId) {
    const worker = cluster.fork({
      WORKER_ID: workerId
    });
    
    this.workers.set(worker.id, {
      worker,
      workerId,
      restarts: 0,
      lastRestart: Date.now()
    });

    logger.info(`Forked worker ${worker.id} (ID: ${workerId})`);
    return worker;
  }

  setupWorkerEvents(maxRestarts, restartDelay) {
    cluster.on('online', (worker) => {
      logger.info(`Worker ${worker.id} is online`);
    });

    cluster.on('exit', (worker, code, signal) => {
      const workerInfo = this.workers.get(worker.id);
      
      logger.warn(`Worker ${worker.id} died (code: ${code}, signal: ${signal})`);
      
      if (workerInfo) {
        workerInfo.restarts++;
        workerInfo.lastRestart = Date.now();
        
        // Check if we should restart the worker
        if (workerInfo.restarts < maxRestarts) {
          logger.info(`Restarting worker ${worker.id} (restart #${workerInfo.restarts})`);
          
          setTimeout(() => {
            this.forkWorker(workerInfo.workerId);
          }, restartDelay);
        } else {
          logger.error(`Worker ${worker.id} exceeded max restarts (${maxRestarts})`);
          this.workers.delete(worker.id);
        }
      }
    });

    cluster.on('disconnect', (worker) => {
      logger.warn(`Worker ${worker.id} disconnected`);
    });

    cluster.on('listening', (worker, address) => {
      logger.info(`Worker ${worker.id} listening on ${address.address}:${address.port}`);
    });
  }

  setupGracefulShutdown() {
    const shutdown = (signal) => {
      logger.info(`Received ${signal}, starting graceful shutdown...`);
      
      // Shutdown all workers
      for (const [workerId, workerInfo] of this.workers) {
        logger.info(`Shutting down worker ${workerId}`);
        workerInfo.worker.send({ cmd: 'shutdown' });
        
        // Force kill after timeout
        setTimeout(() => {
          if (workerInfo.worker.process.connected) {
            workerInfo.worker.kill();
          }
        }, 10000);
      }

      // Shutdown master after all workers are down
      setTimeout(() => {
        logger.info('All workers shut down, exiting master');
        process.exit(0);
      }, 15000);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGUSR2', () => shutdown('SIGUSR2')); // For nodemon
  }

  setupLoadBalancing() {
    // Implement sticky sessions for WebSocket connections
    cluster.on('fork', (worker) => {
      worker.on('message', (msg) => {
        if (msg.cmd === 'notify-master') {
          // Broadcast to all workers
          for (const [id, workerInfo] of this.workers) {
            if (id !== worker.id) {
              workerInfo.worker.send(msg.data);
            }
          }
        }
      });
    });

    // Setup health monitoring
    setInterval(() => {
      this.checkWorkerHealth();
    }, 30000); // Check every 30 seconds
  }

  checkWorkerHealth() {
    for (const [workerId, workerInfo] of this.workers) {
      if (!workerInfo.worker.isConnected()) {
        logger.warn(`Worker ${workerId} appears to be disconnected`);
        
        // Try to restart disconnected worker
        if (workerInfo.restarts < 10) {
          logger.info(`Restarting disconnected worker ${workerId}`);
          this.forkWorker(workerInfo.workerId);
        }
      }
    }
  }

  // Get cluster statistics
  getStats() {
    if (!this.isMaster) {
      return null;
    }

    const stats = {
      totalWorkers: this.workers.size,
      activeWorkers: 0,
      totalRestarts: 0,
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      cpu: process.cpuUsage()
    };

    for (const [workerId, workerInfo] of this.workers) {
      if (workerInfo.worker.isConnected()) {
        stats.activeWorkers++;
      }
      stats.totalRestarts += workerInfo.restarts;
    }

    return stats;
  }

  // Send message to all workers
  broadcastToWorkers(message) {
    if (!this.isMaster) {
      return false;
    }

    for (const [workerId, workerInfo] of this.workers) {
      if (workerInfo.worker.isConnected()) {
        workerInfo.worker.send(message);
      }
    }

    return true;
  }

  // Setup worker message handling
  setupWorkerMessageHandler(callback) {
    if (this.isWorker) {
      process.on('message', (msg) => {
        if (msg.cmd === 'shutdown') {
          logger.info(`Worker ${process.pid} received shutdown command`);
          process.exit(0);
        } else if (callback) {
          callback(msg);
        }
      });
    }
  }

  // Notify master of events (from worker)
  notifyMaster(data) {
    if (this.isWorker) {
      process.send({ cmd: 'notify-master', data });
    }
  }
}

module.exports = ClusterService;
