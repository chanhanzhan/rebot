/**
 * 工作线程管理模块
 * 提供多线程任务处理能力
 */

import { Worker as WorkerThread } from 'worker_threads';
import { EventEmitter } from 'events';
import * as path from 'path';

// 任务接口
export interface WorkerTask {
  id: string;
  type: string;
  payload: any;
  priority: number; // 优先级，数值越小优先级越高
  timeout?: number; // 超时时间（毫秒）
}

// 任务结果接口
export interface TaskResult {
  taskId: string;
  success: boolean;
  result?: any;
  error?: Error;
  executionTime: number; // 执行时间（毫秒）
}

// 工作线程接口
export interface Worker {
  id: string;
  isBusy: boolean;
  lastActive: number; // 上次活跃时间戳
  executeTask(task: WorkerTask): Promise<TaskResult>;
  terminate(): Promise<void>;
}

// 工作线程池配置
export interface WorkerPoolConfig {
  minWorkers: number;        // 最小工作线程数
  maxWorkers: number;        // 最大工作线程数
  workerScript?: string;     // 工作线程脚本路径（可选）
  taskQueueSize: number;     // 任务队列大小
  taskTimeout: number;       // 任务默认超时时间（毫秒）
  workerIdleTimeout: number; // 工作线程空闲超时时间（毫秒）
}

// 默认配置
const DEFAULT_CONFIG: WorkerPoolConfig = {
  minWorkers: 2,
  maxWorkers: 10,
  taskQueueSize: 100,
  taskTimeout: 30000,
  workerIdleTimeout: 300000 // 5分钟
};

/**
 * 内联工作线程代码
 */
const WORKER_CODE = `
const { parentPort } = require('worker_threads');

// 任务处理器映射
const taskHandlers = new Map();

// 注册默认任务处理器
taskHandlers.set('default', async (payload) => {
  // 默认处理：直接返回 payload
  return payload;
});

taskHandlers.set('compute', async (payload) => {
  // 计算任务示例
  const { operation, data } = payload;
  switch (operation) {
    case 'sum':
      return Array.isArray(data) ? data.reduce((a, b) => a + b, 0) : 0;
    case 'multiply':
      return Array.isArray(data) ? data.reduce((a, b) => a * b, 1) : 1;
    default:
      return data;
  }
});

taskHandlers.set('async', async (payload) => {
  // 异步任务示例
  const { delay, data } = payload;
  await new Promise(resolve => setTimeout(resolve, delay || 100));
  return data;
});

// 监听父线程消息
parentPort.on('message', async (task) => {
  const startTime = Date.now();
  
  try {
    const handler = taskHandlers.get(task.type) || taskHandlers.get('default');
    const result = await handler(task.payload);
    
    parentPort.postMessage({
      taskId: task.id,
      success: true,
      result,
      executionTime: Date.now() - startTime
    });
  } catch (error) {
    parentPort.postMessage({
      taskId: task.id,
      success: false,
      error: { message: error.message, stack: error.stack },
      executionTime: Date.now() - startTime
    });
  }
});
`;

/**
 * 工作线程实现
 */
class WorkerImpl extends EventEmitter implements Worker {
  id: string;
  isBusy: boolean = false;
  lastActive: number = Date.now();

  private worker: WorkerThread;
  private currentTask: WorkerTask | null = null;
  private taskResolve: ((result: TaskResult) => void) | null = null;
  private taskReject: ((error: Error) => void) | null = null;

  constructor(id: string, workerScript?: string) {
    super();
    this.id = id;

    // 创建工作线程
    if (workerScript) {
      this.worker = new WorkerThread(workerScript);
    } else {
      // 使用内联代码创建工作线程
      this.worker = new WorkerThread(WORKER_CODE, { eval: true });
    }

    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    this.worker.on('message', (result: TaskResult) => {
      if (this.taskResolve) {
        this.taskResolve(result);
        this.taskResolve = null;
        this.taskReject = null;
      }
      this.isBusy = false;
      this.lastActive = Date.now();
      this.emit('task:complete', result);
    });

    this.worker.on('error', (error: Error) => {
      if (this.taskReject) {
        this.taskReject(error);
        this.taskResolve = null;
        this.taskReject = null;
      }
      this.isBusy = false;
      this.emit('error', error);
    });

    this.worker.on('exit', (code: number) => {
      if (code !== 0 && this.taskReject) {
        this.taskReject(new Error(`Worker stopped with exit code ${code}`));
      }
      this.emit('exit', code);
    });
  }

  async executeTask(task: WorkerTask): Promise<TaskResult> {
    if (this.isBusy) {
      throw new Error(`Worker ${this.id} is busy`);
    }

    this.isBusy = true;
    this.currentTask = task;
    this.lastActive = Date.now();

    return new Promise<TaskResult>((resolve, reject) => {
      this.taskResolve = resolve;
      this.taskReject = reject;

      // 设置超时
      const timeout = task.timeout || DEFAULT_CONFIG.taskTimeout;
      const timeoutId = setTimeout(() => {
        if (this.taskReject) {
          this.taskReject(new Error(`Task ${task.id} timeout after ${timeout}ms`));
          this.taskResolve = null;
          this.taskReject = null;
          this.isBusy = false;
        }
      }, timeout);

      // 发送任务到工作线程
      this.worker.postMessage(task);

      // 清除超时（任务完成后）
      const originalResolve = this.taskResolve;
      this.taskResolve = (result) => {
        clearTimeout(timeoutId);
        originalResolve(result);
      };
    });
  }

  async terminate(): Promise<void> {
    await this.worker.terminate();
    this.removeAllListeners();
  }
}

/**
 * 工作线程池
 */
export class WorkerPool extends EventEmitter {
  private config: WorkerPoolConfig;
  private workers: Worker[] = [];
  private taskQueue: WorkerTask[] = [];
  private waitingTasks: { task: WorkerTask; resolve: Function; reject: Function }[] = [];
  private taskTimeouts: Map<string, NodeJS.Timeout> = new Map();
  private isTerminated = false;

  constructor(config?: Partial<WorkerPoolConfig>) {
    super();
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.initializeWorkers();
  }

  /**
   * 初始化工作线程
   */
  private initializeWorkers(): void {
    for (let i = 0; i < this.config.minWorkers; i++) {
      const worker = new WorkerImpl(`worker-${i}`, this.config.workerScript);
      this.workers.push(worker);
      this.setupWorkerEvents(worker);
    }
    this.emit('initialized', { workerCount: this.config.minWorkers });
  }

  /**
   * 设置工作线程事件监听
   */
  private setupWorkerEvents(worker: Worker): void {
    worker.on('task:complete', (result) => {
      this.emit('task:complete', result);
      this.processQueuedTasks();
    });

    worker.on('error', (error) => {
      this.emit('worker:error', { workerId: worker.id, error });
    });

    worker.on('exit', (code) => {
      this.emit('worker:exit', { workerId: worker.id, code });
      // 如果线程池未终止，替换退出的工作线程
      if (!this.isTerminated && this.workers.length < this.config.minWorkers) {
        const newWorker = new WorkerImpl(`worker-${Date.now()}`, this.config.workerScript);
        this.workers.push(newWorker);
        this.setupWorkerEvents(newWorker);
      }
    });
  }

  /**
   * 提交任务
   * @param task 任务对象
   * @returns Promise<TaskResult>
   */
  async submitTask(task: WorkerTask): Promise<TaskResult> {
    return new Promise((resolve, reject) => {
      // 检查任务队列是否已满
      if (this.taskQueue.length >= this.config.taskQueueSize) {
        reject(new Error('任务队列已满'));
        return;
      }

      // 如果有空闲的工作线程，直接执行任务
      const idleWorker = this.getIdleWorker();
      if (idleWorker) {
        this.executeTaskOnWorker(task, idleWorker, resolve, reject);
      } else {
        // 否则将任务加入队列
        this.taskQueue.push(task);
        this.waitingTasks.push({ task, resolve, reject });

        // 如果需要，创建新的工作线程
        if (this.workers.length < this.config.maxWorkers) {
          this.createWorker();
        }
      }

      // 设置任务超时
      if (task.timeout || this.config.taskTimeout) {
        const timeout = setTimeout(() => {
          this.handleTaskTimeout(task.id);
        }, task.timeout || this.config.taskTimeout);

        this.taskTimeouts.set(task.id, timeout);
      }
    });
  }

  /**
   * 获取空闲的工作线程
   */
  private getIdleWorker(): Worker | null {
    return this.workers.find(worker => !worker.isBusy) || null;
  }

  /**
   * 在工作线程上执行任务
   */
  private async executeTaskOnWorker(
    task: WorkerTask,
    worker: Worker,
    resolve: Function,
    reject: Function
  ): Promise<void> {
    try {
      const result = await worker.executeTask(task);

      // 清除任务超时
      const timeout = this.taskTimeouts.get(task.id);
      if (timeout) {
        clearTimeout(timeout);
        this.taskTimeouts.delete(task.id);
      }

      resolve(result);

      // 检查是否有等待的任务
      this.processQueuedTasks();
    } catch (error) {
      reject(error);
    }
  }

  /**
   * 处理队列中的任务
   */
  private async processQueuedTasks(): Promise<void> {
    while (this.taskQueue.length > 0) {
      const idleWorker = this.getIdleWorker();
      if (!idleWorker) break;

      const task = this.taskQueue.shift();
      if (task) {
        const waitingTask = this.waitingTasks.find(t => t.task.id === task.id);
        if (waitingTask) {
          this.waitingTasks = this.waitingTasks.filter(t => t.task.id !== task.id);
          this.executeTaskOnWorker(task, idleWorker, waitingTask.resolve, waitingTask.reject);
        }
      }
    }
  }

  /**
   * 创建新的工作线程
   */
  private createWorker(): void {
    const workerId = `worker-${Date.now()}`;
    const worker = new WorkerImpl(workerId, this.config.workerScript);
    this.workers.push(worker);
    this.setupWorkerEvents(worker);
    this.emit('worker:created', { workerId });

    // 处理队列中的任务
    this.processQueuedTasks();
  }

  /**
   * 处理任务超时
   */
  private handleTaskTimeout(taskId: string): void {
    const waitingTask = this.waitingTasks.find(t => t.task.id === taskId);
    if (waitingTask) {
      this.waitingTasks = this.waitingTasks.filter(t => t.task.id !== taskId);
      this.taskQueue = this.taskQueue.filter(task => task.id !== taskId);

      const timeoutError = new Error(`任务 ${taskId} 执行超时`);
      waitingTask.reject(timeoutError);
      console.warn(`任务 ${taskId} 执行超时`);
    }

    this.taskTimeouts.delete(taskId);
  }

  /**
   * 获取线程池统计信息
   */
  getStats(): {
    totalWorkers: number;
    busyWorkers: number;
    idleWorkers: number;
    queuedTasks: number;
    waitingTasks: number;
  } {
    const busyWorkers = this.workers.filter(w => w.isBusy).length;
    return {
      totalWorkers: this.workers.length,
      busyWorkers,
      idleWorkers: this.workers.length - busyWorkers,
      queuedTasks: this.taskQueue.length,
      waitingTasks: this.waitingTasks.length
    };
  }

  /**
   * 终止所有工作线程
   */
  async terminate(): Promise<void> {
    this.isTerminated = true;

    // 清除所有超时
    for (const timeout of this.taskTimeouts.values()) {
      clearTimeout(timeout);
    }
    this.taskTimeouts.clear();

    // 终止所有工作线程
    await Promise.all(this.workers.map(worker => worker.terminate()));
    this.workers = [];

    // 拒绝所有等待的任务
    for (const waitingTask of this.waitingTasks) {
      waitingTask.reject(new Error('工作线程池已终止'));
    }
    this.waitingTasks = [];
    this.taskQueue = [];

    this.emit('terminated');
    this.removeAllListeners();
  }

  /**
   * 清理空闲的工作线程
   */
  async cleanupIdleWorkers(): Promise<number> {
    if (this.isTerminated) {
      return 0;
    }

    const now = Date.now();
    const idleWorkers = this.workers.filter(
      worker => !worker.isBusy && (now - worker.lastActive) > this.config.workerIdleTimeout
    );

    // 保留最少工作线程数
    const workersToTerminate = idleWorkers.slice(0, Math.max(0, this.workers.length - this.config.minWorkers));

    for (const worker of workersToTerminate) {
      await worker.terminate();
      this.workers = this.workers.filter(w => w.id !== worker.id);
      this.emit('worker:terminated', { workerId: worker.id, reason: 'idle' });
    }

    return workersToTerminate.length;
  }
}

export default {
  WorkerPool,
  WorkerImpl
};