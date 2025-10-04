/**
 * 事件总线系统
 * 实现高性能的事件驱动架构核心
 */

import { EventEmitter } from 'events';
import { EventName, EventBus, Logger, LogLevel } from './type';

export interface EventBusOptions {
  maxListeners?: number;
  enableWildcard?: boolean;
  enableAsync?: boolean;
  errorHandler?: (error: Error, event: EventName, data?: any) => void;
}

export class FrameworkEventBus implements EventBus {
  private emitter: EventEmitter;
  private logger?: Logger;
  private options: Required<EventBusOptions>;
  private wildcardListeners: Map<string, Set<Function>> = new Map();
  private stats = {
    eventsEmitted: 0,
    errorsCount: 0,
    listenersCount: 0
  };

  constructor(options: EventBusOptions = {}, logger?: Logger) {
    this.options = {
      maxListeners: options.maxListeners ?? 100,
      enableWildcard: options.enableWildcard ?? true,
      enableAsync: options.enableAsync ?? true,
      errorHandler: options.errorHandler ?? this.defaultErrorHandler.bind(this)
    };

    this.emitter = new EventEmitter();
    this.emitter.setMaxListeners(this.options.maxListeners);
    this.logger = logger;

    // 监听错误事件
    this.emitter.on('error', this.options.errorHandler);
  }

  /**
   * 注册事件监听器
   */
  on<T = any>(event: EventName, listener: (data: T) => void | Promise<void>): void {
    try {
      if (this.options.enableWildcard && this.isWildcardPattern(event)) {
        this.addWildcardListener(event, listener);
      } else {
        const wrappedListener = this.wrapListener(listener, event);
        this.emitter.on(event, wrappedListener);
      }

      this.stats.listenersCount++;
      this.logger?.debug(`事件监听器已注册`, { event, listenersCount: this.listenerCount(event) });
    } catch (error) {
      this.logger?.error(`注册事件监听器失败`, error as Error, { event });
      throw error;
    }
  }

  /**
   * 注册一次性事件监听器
   */
  once<T = any>(event: EventName, listener: (data: T) => void | Promise<void>): void {
    try {
      const wrappedListener = this.wrapListener(listener, event);
      this.emitter.once(event, wrappedListener);

      this.stats.listenersCount++;
      this.logger?.debug(`一次性事件监听器已注册`, { event });
    } catch (error) {
      this.logger?.error(`注册一次性事件监听器失败`, error as Error, { event });
      throw error;
    }
  }

  /**
   * 移除事件监听器
   */
  off<T = any>(event: EventName, listener: (data: T) => void | Promise<void>): void {
    try {
      if (this.options.enableWildcard && this.isWildcardPattern(event)) {
        this.removeWildcardListener(event, listener);
      } else {
        this.emitter.off(event, listener as any);
      }

      this.stats.listenersCount = Math.max(0, this.stats.listenersCount - 1);
      this.logger?.debug(`事件监听器已移除`, { event, listenersCount: this.listenerCount(event) });
    } catch (error) {
      this.logger?.error(`移除事件监听器失败`, error as Error, { event });
      throw error;
    }
  }

  /**
   * 发送事件
   */
  async emit<T = any>(event: EventName, data?: T): Promise<void> {
    try {
      this.stats.eventsEmitted++;

      const startTime = Date.now();
      this.logger?.debug(`发送事件`, { event, hasData: data !== undefined });

      // 发送给普通监听器
      if (this.options.enableAsync) {
        await this.emitAsync(event, data);
      } else {
        this.emitter.emit(event, data);
      }

      // 发送给通配符监听器
      if (this.options.enableWildcard) {
        await this.emitToWildcardListeners(event, data);
      }

      const duration = Date.now() - startTime;
      this.logger?.debug(`事件发送完成`, { event, duration, listenersCount: this.listenerCount(event) });

    } catch (error) {
      this.stats.errorsCount++;
      this.logger?.error(`发送事件失败`, error as Error, { event });
      this.options.errorHandler(error as Error, event, data);
    }
  }

  /**
   * 移除所有监听器
   */
  removeAllListeners(event?: EventName): void {
    try {
      if (event) {
        const count = this.listenerCount(event);
        this.emitter.removeAllListeners(event);
        this.stats.listenersCount = Math.max(0, this.stats.listenersCount - count);

        // 移除通配符监听器
        if (this.options.enableWildcard) {
          this.wildcardListeners.delete(event);
        }

        this.logger?.debug(`已移除事件的所有监听器`, { event, removedCount: count });
      } else {
        const totalCount = this.stats.listenersCount;
        this.emitter.removeAllListeners();
        this.wildcardListeners.clear();
        this.stats.listenersCount = 0;

        this.logger?.debug(`已移除所有事件监听器`, { removedCount: totalCount });
      }
    } catch (error) {
      this.logger?.error(`移除监听器失败`, error as Error, { event });
      throw error;
    }
  }

  /**
   * 获取事件监听器数量
   */
  listenerCount(event: EventName): number {
    let count = this.emitter.listenerCount(event);

    // 添加通配符监听器数量
    if (this.options.enableWildcard) {
      for (const [pattern, listeners] of this.wildcardListeners) {
        if (this.matchWildcard(pattern, event)) {
          count += listeners.size;
        }
      }
    }

    return count;
  }

  /**
   * 获取所有事件名称
   */
  eventNames(): EventName[] {
    const names = this.emitter.eventNames() as EventName[];

    // 添加通配符模式
    if (this.options.enableWildcard) {
      names.push(...Array.from(this.wildcardListeners.keys()));
    }

    return [...new Set(names)];
  }

  /**
   * 获取统计信息
   */
  getStats() {
    return {
      ...this.stats,
      activeEvents: this.eventNames().length,
      memoryUsage: process.memoryUsage()
    };
  }

  /**
   * 设置最大监听器数量
   */
  setMaxListeners(n: number): void {
    this.options.maxListeners = n;
    this.emitter.setMaxListeners(n);
    this.logger?.debug(`设置最大监听器数量`, { maxListeners: n });
  }

  /**
   * 获取最大监听器数量
   */
  getMaxListeners(): number {
    return this.options.maxListeners;
  }

  /**
   * 销毁事件总线
   */
  destroy(): void {
    try {
      this.removeAllListeners();
      this.emitter.removeAllListeners();
      this.wildcardListeners.clear();

      this.logger?.info(`事件总线已销毁`, this.getStats());
    } catch (error) {
      this.logger?.error(`销毁事件总线失败`, error as Error);
      throw error;
    }
  }

  // ==================== 私有方法 ====================

  /**
   * 包装监听器以支持异步和错误处理
   */
  private wrapListener<T>(listener: (data: T) => void | Promise<void>, event: EventName) {
    return async (data: T) => {
      try {
        const result = listener(data);
        if (result instanceof Promise) {
          await result;
        }
      } catch (error) {
        this.stats.errorsCount++;
        this.logger?.error(`事件监听器执行失败`, error as Error, { event });
        this.options.errorHandler(error as Error, event, data);
      }
    };
  }

  /**
   * 异步发送事件
   */
  private async emitAsync<T>(event: EventName, data?: T): Promise<void> {
    const listeners = this.emitter.listeners(event);

    if (listeners.length === 0) {
      return;
    }

    // 并行执行所有监听器
    const promises = listeners.map(async (listener) => {
      try {
        const result = (listener as any)(data);
        if (result instanceof Promise) {
          await result;
        }
      } catch (error) {
        this.stats.errorsCount++;
        this.logger?.error(`异步事件监听器执行失败`, error as Error, { event });
        this.options.errorHandler(error as Error, event, data);
      }
    });

    await Promise.allSettled(promises);
  }

  /**
   * 检查是否为通配符模式
   */
  private isWildcardPattern(pattern: string): boolean {
    return pattern.includes('*') || pattern.includes('?');
  }

  /**
   * 添加通配符监听器
   */
  private addWildcardListener(pattern: string, listener: Function): void {
    if (!this.wildcardListeners.has(pattern)) {
      this.wildcardListeners.set(pattern, new Set());
    }
    this.wildcardListeners.get(pattern)!.add(listener);
  }

  /**
   * 移除通配符监听器
   */
  private removeWildcardListener(pattern: string, listener: Function): void {
    const listeners = this.wildcardListeners.get(pattern);
    if (listeners) {
      listeners.delete(listener);
      if (listeners.size === 0) {
        this.wildcardListeners.delete(pattern);
      }
    }
  }

  /**
   * 向通配符监听器发送事件
   */
  private async emitToWildcardListeners<T>(event: EventName, data?: T): Promise<void> {
    const matchingListeners: Function[] = [];

    for (const [pattern, listeners] of this.wildcardListeners) {
      if (this.matchWildcard(pattern, event)) {
        matchingListeners.push(...Array.from(listeners));
      }
    }

    if (matchingListeners.length === 0) {
      return;
    }

    // 并行执行匹配的监听器
    const promises = matchingListeners.map(async (listener) => {
      try {
        const result = listener(data);
        if (result instanceof Promise) {
          await result;
        }
      } catch (error) {
        this.stats.errorsCount++;
        this.logger?.error(`通配符事件监听器执行失败`, error as Error, { event });
        this.options.errorHandler(error as Error, event, data);
      }
    });

    await Promise.allSettled(promises);
  }

  /**
   * 通配符匹配
   */
  private matchWildcard(pattern: string, event: string): boolean {
    // 将通配符模式转换为正则表达式
    const regexPattern = pattern
      .replace(/\./g, '\\.')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');

    const regex = new RegExp(`^${regexPattern}$`);
    return regex.test(event);
  }

  /**
   * 默认错误处理器
   */
  private defaultErrorHandler(error: Error, event: EventName, data?: any): void {
    this.logger?.error(`事件总线错误`, error, { event, hasData: data !== undefined });

    // 在开发环境下抛出错误
    if (process.env.NODE_ENV === 'development') {
      console.error(`EventBus Error [${event}]:`, error);
    }
  }
}

/**
 * 创建事件总线实例
 */
export function createEventBus(options?: EventBusOptions, logger?: Logger): EventBus {
  return new FrameworkEventBus(options, logger);
}

/**
 * 事件总线工具函数
 */
export class EventBusUtils {
  /**
   * 创建事件名称
   */
  static createEventName(namespace: string, action: string, target?: string): EventName {
    return target ? `${namespace}:${action}:${target}` : `${namespace}:${action}`;
  }

  /**
   * 解析事件名称
   */
  static parseEventName(eventName: EventName): { namespace: string; action: string; target?: string } {
    const parts = eventName.split(':');
    return {
      namespace: parts[0],
      action: parts[1],
      target: parts[2]
    };
  }

  /**
   * 验证事件名称格式
   */
  static isValidEventName(eventName: string): boolean {
    return /^[a-zA-Z][a-zA-Z0-9_-]*(?::[a-zA-Z][a-zA-Z0-9_-]*)*$/.test(eventName);
  }

  /**
   * 创建事件数据包装器
   */
  static wrapEventData<T>(data: T, metadata?: Record<string, any>) {
    return {
      data,
      metadata: {
        timestamp: Date.now(),
        ...metadata
      }
    };
  }
}

export default FrameworkEventBus;