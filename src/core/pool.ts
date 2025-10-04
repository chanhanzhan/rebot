/**
 * 对象池模块
 * 提供通用的对象池管理功能，用于复用昂贵的对象创建
 */

// 对象池接口
export interface ObjectPool<T> {
  acquire(): T;
  release(obj: T): void;
  size(): number;
  available(): number;
  destroy(): void;
}

// 对象工厂接口
export interface ObjectFactory<T> {
  create(): T;
  reset(obj: T): void;
  destroy(obj: T): void;
}

// 对象池配置
export interface PoolConfig {
  minSize: number;    // 最小池大小
  maxSize: number;    // 最大池大小
  acquireTimeout?: number; // 获取对象超时时间（毫秒）
  idleTimeout?: number;    // 空闲对象超时时间（毫秒）
}

// 默认配置
const DEFAULT_CONFIG: PoolConfig = {
  minSize: 2,
  maxSize: 10,
  acquireTimeout: 30000,
  idleTimeout: 60000
};

/**
 * 通用对象池实现
 */
export class GenericObjectPool<T> implements ObjectPool<T> {
  private factory: ObjectFactory<T>;
  private config: PoolConfig;
  private pool: T[] = [];
  private used: Set<T> = new Set();
  private timeouts: Map<T, NodeJS.Timeout> = new Map();

  constructor(factory: ObjectFactory<T>, config?: Partial<PoolConfig>) {
    this.factory = factory;
    this.config = { ...DEFAULT_CONFIG, ...config };

    // 初始化最小池大小
    this.initializePool();
  }

  /**
   * 初始化对象池
   */
  private initializePool(): void {
    for (let i = 0; i < this.config.minSize; i++) {
      const obj = this.factory.create();
      this.pool.push(obj);
    }
    console.log(`对象池初始化完成，大小: ${this.pool.length}`);
  }

  /**
   * 获取对象
   */
  acquire(): T {
    let obj: T;

    // 如果池中有可用对象，直接使用
    if (this.pool.length > 0) {
      obj = this.pool.pop()!;
      clearTimeout(this.timeouts.get(obj));
      this.timeouts.delete(obj);
    } else if (this.size() < this.config.maxSize) {
      // 如果池中没有对象但未达到最大大小，创建新对象
      obj = this.factory.create();
    } else {
      // 如果达到最大大小，抛出错误
      throw new Error('对象池已达到最大大小，无法创建更多对象');
    }

    this.used.add(obj);
    return obj;
  }

  /**
   * 归还对象
   */
  release(obj: T): void {
    if (!this.used.has(obj)) {
      console.warn('尝试归还不在使用中的对象');
      return;
    }

    // 重置对象状态
    try {
      this.factory.reset(obj);
    } catch (error) {
      console.error('对象重置失败，销毁对象:', error);
      this.factory.destroy(obj);
      this.used.delete(obj);
      return;
    }

    this.used.delete(obj);

    // 如果池未满，将对象放回池中
    if (this.pool.length < this.config.maxSize) {
      this.pool.push(obj);

      // 设置空闲超时
      if (this.config.idleTimeout) {
        const timeout = setTimeout(() => {
          this.removeIdleObject(obj);
        }, this.config.idleTimeout);

        this.timeouts.set(obj, timeout);
      }
    } else {
      // 如果池已满，直接销毁对象
      this.factory.destroy(obj);
    }
  }

  /**
   * 移除空闲对象
   */
  private removeIdleObject(obj: T): void {
    const index = this.pool.indexOf(obj);
    if (index !== -1) {
      this.pool.splice(index, 1);
      this.factory.destroy(obj);
      this.timeouts.delete(obj);
      console.log('空闲对象已移除并销毁');
    }
  }

  /**
   * 获取池大小
   */
  size(): number {
    return this.pool.length + this.used.size;
  }

  /**
   * 获取可用对象数量
   */
  available(): number {
    return this.pool.length;
  }

  /**
   * 销毁对象池
   */
  destroy(): void {
    // 清除所有超时
    for (const timeout of this.timeouts.values()) {
      clearTimeout(timeout);
    }
    this.timeouts.clear();

    // 销毁池中的所有对象
    for (const obj of this.pool) {
      this.factory.destroy(obj);
    }
    this.pool = [];

    // 销毁正在使用的对象
    for (const obj of this.used) {
      this.factory.destroy(obj);
    }
    this.used.clear();

    console.log('对象池已销毁');
  }

  /**
   * 预加载对象到池中
   * @param count 预加载数量
   */
  preload(count: number): void {
    const currentSize = this.size();
    const needed = Math.min(count, this.config.maxSize - currentSize);

    for (let i = 0; i < needed; i++) {
      const obj = this.factory.create();
      this.pool.push(obj);
    }

    console.log(`预加载了 ${needed} 个对象到池中`);
  }

  /**
   * 获取池统计信息
   */
  getStats(): { total: number; available: number; used: number } {
    return {
      total: this.size(),
      available: this.available(),
      used: this.used.size
    };
  }
}

/**
 * 数据库连接池工厂示例
 */
export class DatabaseConnectionFactory implements ObjectFactory<any> {
  private connectionString: string;

  constructor(connectionString: string) {
    this.connectionString = connectionString;
  }

  create(): any {
    console.log('创建数据库连接');
    // 这里应该是实际的数据库连接创建逻辑
    return {
      id: Math.random().toString(36),
      connect: () => console.log('连接数据库'),
      disconnect: () => console.log('断开数据库连接'),
      query: (sql: string) => console.log(`执行查询: ${sql}`)
    };
  }

  reset(connection: any): void {
    console.log('重置数据库连接');
    // 重置连接状态的逻辑
  }

  destroy(connection: any): void {
    console.log('销毁数据库连接');
    // 关闭连接的逻辑
    if (connection.disconnect) {
      connection.disconnect();
    }
  }
}

/**
 * HTTP客户端连接池工厂示例
 */
export class HttpClientConnectionFactory implements ObjectFactory<any> {
  create(): any {
    console.log('创建HTTP客户端');
    // 这里应该是实际的HTTP客户端创建逻辑
    return {
      id: Math.random().toString(36),
      get: (url: string) => console.log(`GET ${url}`),
      post: (url: string, data: any) => console.log(`POST ${url}`, data)
    };
  }

  reset(client: any): void {
    console.log('重置HTTP客户端');
    // 重置客户端状态的逻辑
  }

  destroy(client: any): void {
    console.log('销毁HTTP客户端');
    // 清理客户端资源的逻辑
  }
}

export default {
  GenericObjectPool,
  DatabaseConnectionFactory,
  HttpClientConnectionFactory
};