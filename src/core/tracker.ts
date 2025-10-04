/**
 * 操作追踪和回调系统
 * 提供详细的日志记录和性能监控功能
 */

import { EventEmitter } from 'events';
import { Logger } from './type';

/**
 * 操作类型枚举
 */
export enum OperationType {
  // 适配器操作
  ADAPTER_INIT = 'adapter:init',
  ADAPTER_START = 'adapter:start',
  ADAPTER_STOP = 'adapter:stop',
  ADAPTER_DESTROY = 'adapter:destroy',
  ADAPTER_CONNECT = 'adapter:connect',
  ADAPTER_DISCONNECT = 'adapter:disconnect',
  ADAPTER_SEND_MESSAGE = 'adapter:send_message',
  ADAPTER_RECEIVE_MESSAGE = 'adapter:receive_message',

  // 插件操作
  PLUGIN_LOAD = 'plugin:load',
  PLUGIN_UNLOAD = 'plugin:unload',
  PLUGIN_INIT = 'plugin:init',
  PLUGIN_START = 'plugin:start',
  PLUGIN_STOP = 'plugin:stop',
  PLUGIN_EXECUTE = 'plugin:execute',

  // 消息处理操作
  MESSAGE_PROCESS = 'message:process',
  MESSAGE_TRANSFORM = 'message:transform',
  MESSAGE_VALIDATE = 'message:validate',
  MESSAGE_ROUTE = 'message:route',

  // 数据库操作
  DATABASE_CONNECT = 'database:connect',
  DATABASE_QUERY = 'database:query',
  DATABASE_TRANSACTION = 'database:transaction',

  // 文件系统操作
  FILE_READ = 'file:read',
  FILE_WRITE = 'file:write',
  FILE_DELETE = 'file:delete',

  // 网络操作
  HTTP_REQUEST = 'http:request',
  HTTP_RESPONSE = 'http:response',
  WEBSOCKET_CONNECT = 'websocket:connect',
  WEBSOCKET_MESSAGE = 'websocket:message',

  // 自定义操作
  CUSTOM = 'custom'
}

/**
 * 操作状态枚举
 */
export enum OperationStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  SUCCESS = 'success',
  ERROR = 'error',
  TIMEOUT = 'timeout',
  CANCELLED = 'cancelled'
}

/**
 * 操作上下文接口
 */
export interface OperationContext {
  id: string;
  type: OperationType;
  name: string;
  status: OperationStatus;
  startTime: number;
  endTime?: number;
  duration?: number;
  metadata?: Record<string, any>;
  error?: Error;
  result?: any;
  parentId?: string;
  children?: string[];
  tags?: string[];
  userId?: string;
  sessionId?: string;
  requestId?: string;
}

/**
 * 性能指标接口
 */
export interface PerformanceMetrics {
  operationType: OperationType;
  count: number;
  totalDuration: number;
  averageDuration: number;
  minDuration: number;
  maxDuration: number;
  successCount: number;
  errorCount: number;
  successRate: number;
  lastExecuted: number;
  recentDurations: number[];
}

/**
 * 回调函数类型
 */
export type OperationCallback = (context: OperationContext) => void | Promise<void>;

/**
 * 过滤器函数类型
 */
export type OperationFilter = (context: OperationContext) => boolean;

/**
 * 操作追踪器配置
 */
export interface TrackerConfig {
  enabled: boolean;
  maxOperations: number;
  maxMetricsHistory: number;
  enablePerformanceMetrics: boolean;
  enableCallbacks: boolean;
  enableAutoCleanup: boolean;
  cleanupInterval: number;
  operationTimeout: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  excludeTypes?: OperationType[];
  includeTags?: string[];
  excludeTags?: string[];
}

/**
 * 操作追踪器实现
 */
export class OperationTracker extends EventEmitter {
  private logger: Logger;
  private config: TrackerConfig;
  private operations = new Map<string, OperationContext>();
  private metrics = new Map<OperationType, PerformanceMetrics>();
  private callbacks = new Map<string, OperationCallback>();
  private filters = new Map<string, OperationFilter>();
  private cleanupTimer?: NodeJS.Timeout;
  private operationCounter = 0;

  constructor(logger: Logger, config: Partial<TrackerConfig> = {}) {
    super();
    this.logger = logger.child('operation-tracker');
    this.config = {
      enabled: true,
      maxOperations: 10000,
      maxMetricsHistory: 100,
      enablePerformanceMetrics: true,
      enableCallbacks: true,
      enableAutoCleanup: true,
      cleanupInterval: 60000, // 1分钟
      operationTimeout: 300000, // 5分钟
      logLevel: 'info',
      ...config
    };

    if (this.config.enableAutoCleanup) {
      this.startAutoCleanup();
    }
  }

  /**
   * 开始追踪操作
   */
  startOperation(
    type: OperationType,
    name: string,
    metadata?: Record<string, any>,
    parentId?: string
  ): string {
    if (!this.config.enabled) {
      return '';
    }

    // 检查是否应该排除此操作类型
    if (this.config.excludeTypes?.includes(type)) {
      return '';
    }

    const id = this.generateOperationId();
    const context: OperationContext = {
      id,
      type,
      name,
      status: OperationStatus.PENDING,
      startTime: Date.now(),
      metadata: metadata || {},
      parentId,
      children: [],
      tags: []
    };

    // 添加到父操作的子操作列表
    if (parentId && this.operations.has(parentId)) {
      const parent = this.operations.get(parentId)!;
      parent.children!.push(id);
    }

    this.operations.set(id, context);

    // 检查操作数量限制
    if (this.operations.size > this.config.maxOperations) {
      this.cleanupOldOperations();
    }

    this.logOperation('开始操作', context);
    this.emit('operation:start', context);

    return id;
  }

  /**
   * 更新操作状态
   */
  updateOperation(
    id: string,
    status: OperationStatus,
    result?: any,
    error?: Error,
    metadata?: Record<string, any>
  ): void {
    if (!this.config.enabled || !id || !this.operations.has(id)) {
      return;
    }

    const context = this.operations.get(id)!;
    const now = Date.now();

    context.status = status;
    context.endTime = now;
    context.duration = now - context.startTime;

    if (result !== undefined) {
      context.result = result;
    }

    if (error) {
      context.error = error;
    }

    if (metadata) {
      context.metadata = { ...context.metadata, ...metadata };
    }

    // 更新性能指标
    if (this.config.enablePerformanceMetrics &&
        (status === OperationStatus.SUCCESS || status === OperationStatus.ERROR)) {
      this.updateMetrics(context);
    }

    this.logOperation('更新操作', context);
    this.emit('operation:update', context);

    // 如果操作完成，触发回调
    if (this.config.enableCallbacks && this.isOperationComplete(status)) {
      this.executeCallbacks(context);
    }
  }

  /**
   * 完成操作（成功）
   */
  completeOperation(id: string, result?: any, metadata?: Record<string, any>): void {
    this.updateOperation(id, OperationStatus.SUCCESS, result, undefined, metadata);
  }

  /**
   * 操作失败
   */
  failOperation(id: string, error: Error, metadata?: Record<string, any>): void {
    this.updateOperation(id, OperationStatus.ERROR, undefined, error, metadata);
  }

  /**
   * 取消操作
   */
  cancelOperation(id: string, metadata?: Record<string, any>): void {
    this.updateOperation(id, OperationStatus.CANCELLED, undefined, undefined, metadata);
  }

  /**
   * 添加操作标签
   */
  addOperationTags(id: string, tags: string[]): void {
    if (!this.config.enabled || !id || !this.operations.has(id)) {
      return;
    }

    const context = this.operations.get(id)!;
    context.tags = [...(context.tags || []), ...tags];

    // 检查标签过滤器
    if (this.config.includeTags && !this.config.includeTags.some(tag => context.tags!.includes(tag))) {
      return;
    }

    if (this.config.excludeTags && this.config.excludeTags.some(tag => context.tags!.includes(tag))) {
      this.operations.delete(id);
      return;
    }
  }

  /**
   * 获取操作上下文
   */
  getOperation(id: string): OperationContext | undefined {
    return this.operations.get(id);
  }

  /**
   * 获取所有操作
   */
  getAllOperations(): OperationContext[] {
    return Array.from(this.operations.values());
  }

  /**
   * 按类型获取操作
   */
  getOperationsByType(type: OperationType): OperationContext[] {
    return Array.from(this.operations.values()).filter(op => op.type === type);
  }

  /**
   * 按状态获取操作
   */
  getOperationsByStatus(status: OperationStatus): OperationContext[] {
    return Array.from(this.operations.values()).filter(op => op.status === status);
  }

  /**
   * 获取性能指标
   */
  getMetrics(type?: OperationType): PerformanceMetrics | Map<OperationType, PerformanceMetrics> {
    if (type) {
      return this.metrics.get(type) || this.createEmptyMetrics(type);
    }
    return new Map(this.metrics);
  }

  /**
   * 获取总体统计信息
   */
  getStatistics(): {
    totalOperations: number;
    activeOperations: number;
    completedOperations: number;
    errorOperations: number;
    averageResponseTime: number;
    operationTypes: Record<string, number>;
  } {
    const operations = Array.from(this.operations.values());
    const completed = operations.filter(op => this.isOperationComplete(op.status));
    const errors = operations.filter(op => op.status === OperationStatus.ERROR);
    const active = operations.filter(op => !this.isOperationComplete(op.status));

    const totalDuration = completed.reduce((sum, op) => sum + (op.duration || 0), 0);
    const averageResponseTime = completed.length > 0 ? totalDuration / completed.length : 0;

    const operationTypes: Record<string, number> = {};
    operations.forEach(op => {
      operationTypes[op.type] = (operationTypes[op.type] || 0) + 1;
    });

    return {
      totalOperations: operations.length,
      activeOperations: active.length,
      completedOperations: completed.length,
      errorOperations: errors.length,
      averageResponseTime,
      operationTypes
    };
  }

  /**
   * 注册回调函数
   */
  registerCallback(name: string, callback: OperationCallback): void {
    this.callbacks.set(name, callback);
  }

  /**
   * 取消注册回调函数
   */
  unregisterCallback(name: string): void {
    this.callbacks.delete(name);
  }

  /**
   * 注册过滤器
   */
  registerFilter(name: string, filter: OperationFilter): void {
    this.filters.set(name, filter);
  }

  /**
   * 取消注册过滤器
   */
  unregisterFilter(name: string): void {
    this.filters.delete(name);
  }

  /**
   * 清理操作历史
   */
  cleanup(olderThan?: number): number {
    const cutoff = olderThan || (Date.now() - this.config.operationTimeout);
    let cleaned = 0;

    for (const [id, context] of this.operations.entries()) {
      if (context.startTime < cutoff && this.isOperationComplete(context.status)) {
        this.operations.delete(id);
        cleaned++;
      }
    }

    this.logger.info('清理操作历史', { cleaned, remaining: this.operations.size });
    return cleaned;
  }

  /**
   * 重置所有数据
   */
  reset(): void {
    this.operations.clear();
    this.metrics.clear();
    this.operationCounter = 0;
    this.logger.info('操作追踪器已重置');
  }

  /**
   * 销毁追踪器
   */
  destroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }

    this.reset();
    this.callbacks.clear();
    this.filters.clear();
    this.removeAllListeners();

    this.logger.info('操作追踪器已销毁');
  }

  // ==================== 私有方法 ====================

  /**
   * 生成操作ID
   */
  private generateOperationId(): string {
    return `op_${Date.now()}_${++this.operationCounter}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 检查操作是否完成
   */
  private isOperationComplete(status: OperationStatus): boolean {
    return [
      OperationStatus.SUCCESS,
      OperationStatus.ERROR,
      OperationStatus.TIMEOUT,
      OperationStatus.CANCELLED
    ].includes(status);
  }

  /**
   * 更新性能指标
   */
  private updateMetrics(context: OperationContext): void {
    const type = context.type;
    let metrics = this.metrics.get(type);

    if (!metrics) {
      metrics = this.createEmptyMetrics(type);
      this.metrics.set(type, metrics);
    }

    const duration = context.duration || 0;
    const isSuccess = context.status === OperationStatus.SUCCESS;

    metrics.count++;
    metrics.totalDuration += duration;
    metrics.averageDuration = metrics.totalDuration / metrics.count;
    metrics.minDuration = Math.min(metrics.minDuration, duration);
    metrics.maxDuration = Math.max(metrics.maxDuration, duration);
    metrics.lastExecuted = context.startTime;

    if (isSuccess) {
      metrics.successCount++;
    } else {
      metrics.errorCount++;
    }

    metrics.successRate = metrics.successCount / metrics.count;

    // 保持最近的执行时间历史
    metrics.recentDurations.push(duration);
    if (metrics.recentDurations.length > this.config.maxMetricsHistory) {
      metrics.recentDurations.shift();
    }
  }

  /**
   * 创建空的性能指标
   */
  private createEmptyMetrics(type: OperationType): PerformanceMetrics {
    return {
      operationType: type,
      count: 0,
      totalDuration: 0,
      averageDuration: 0,
      minDuration: Infinity,
      maxDuration: 0,
      successCount: 0,
      errorCount: 0,
      successRate: 0,
      lastExecuted: 0,
      recentDurations: []
    };
  }

  /**
   * 执行回调函数
   */
  private async executeCallbacks(context: OperationContext): Promise<void> {
    for (const [name, callback] of this.callbacks.entries()) {
      try {
        // 应用过滤器
        let shouldExecute = true;
        for (const filter of this.filters.values()) {
          if (!filter(context)) {
            shouldExecute = false;
            break;
          }
        }

        if (shouldExecute) {
          await callback(context);
        }
      } catch (error) {
        this.logger.error('执行回调函数失败', error as Error, { callbackName: name, operationId: context.id });
      }
    }
  }

  /**
   * 记录操作日志
   */
  private logOperation(action: string, context: OperationContext): void {
    const logData = {
      action,
      operationId: context.id,
      type: context.type,
      name: context.name,
      status: context.status,
      duration: context.duration,
      parentId: context.parentId,
      tags: context.tags,
      metadata: context.metadata
    };

    switch (this.config.logLevel) {
      case 'debug':
        this.logger.debug(action, logData);
        break;
      case 'info':
        if (context.status === OperationStatus.ERROR) {
          this.logger.error(action, context.error, logData);
        } else {
          this.logger.info(action, logData);
        }
        break;
      case 'warn':
        if (context.status === OperationStatus.ERROR) {
          this.logger.error(action, context.error, logData);
        } else if (context.duration && context.duration > 5000) { // 超过5秒的操作
          this.logger.warn(action, logData);
        }
        break;
      case 'error':
        if (context.status === OperationStatus.ERROR) {
          this.logger.error(action, context.error, logData);
        }
        break;
    }
  }

  /**
   * 清理旧操作
   */
  private cleanupOldOperations(): void {
    const operations = Array.from(this.operations.entries());
    operations.sort(([, a], [, b]) => a.startTime - b.startTime);

    const toRemove = operations.slice(0, Math.floor(this.config.maxOperations * 0.1));
    toRemove.forEach(([id]) => this.operations.delete(id));

    this.logger.debug('清理旧操作', { removed: toRemove.length, remaining: this.operations.size });
  }

  /**
   * 启动自动清理
   */
  private startAutoCleanup(): void {
    this.cleanupTimer = setInterval(() => {
      this.cleanup();
    }, this.config.cleanupInterval);
  }
}

/**
 * 全局操作追踪器实例
 */
let globalTracker: OperationTracker | null = null;

/**
 * 获取全局操作追踪器
 */
export function getGlobalTracker(): OperationTracker | null {
  return globalTracker;
}

/**
 * 设置全局操作追踪器
 */
export function setGlobalTracker(tracker: OperationTracker): void {
  globalTracker = tracker;
}

/**
 * 创建操作追踪器
 */
export function createTracker(logger: Logger, config?: Partial<TrackerConfig>): OperationTracker {
  return new OperationTracker(logger, config);
}

export default OperationTracker;