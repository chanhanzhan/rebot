import { configManager } from '../../config/config';
import { DatabaseAdapterFactory } from '../type';
import { Logger, DatabaseManager as IDatabaseManager, LifecycleStatus } from '../../core/type';

/**
 * 数据库管理器
 * 负责数据库连接的创建、管理和关闭
 */

// 数据库配置接口
export interface DatabaseConfig {
  type: 'sqlite' | 'redis';
  sqlite?: {
    path: string;
  };
  redis?: {
    host: string;
    port: number;
    password?: string;
  };
}

class DatabaseManager implements IDatabaseManager {
  private adapter: any = null;
  private initialized: boolean = false;
  private logger: Logger | null = null;
  private _status: LifecycleStatus = LifecycleStatus.CREATED;

  /**
   * 初始化数据库管理器
   * @param logger 日志记录器
   */
  async initialize(logger?: Logger): Promise<void> {
    if (this.initialized) {
      console.log('数据库管理器已初始化，跳过重复初始化');
      return;
    }

    this.logger = logger || console;

    try {
      // 获取数据库配置
      const dbConfig = configManager.get<DatabaseConfig>('database');
      if (!dbConfig) {
        throw new Error('数据库配置不存在');
      }

      // 创建数据库适配器
      this.adapter = DatabaseAdapterFactory.createAdapter(dbConfig.type, dbConfig);
      await this.adapter.connect();

      this.initialized = true;
      this.logger.info('数据库管理器初始化完成');
    } catch (error) {
      this.logger.error('数据库管理器初始化失败:', error);
      throw error;
    }
  }

  /**
   * 获取数据库适配器
   */
  getAdapter() {
    if (!this.initialized) {
      throw new Error('数据库管理器未初始化');
    }
    return this.adapter;
  }

  /**
   * 执行查询
   * @param sql SQL语句
   * @param params 查询参数
   */
  async query(sql: string, params?: any[]): Promise<any[]> {
    if (!this.initialized) {
      throw new Error('数据库管理器未初始化');
    }

    try {
      this.logger?.debug(`执行查询: ${sql}`, { params });
      const result = await this.adapter.query(sql, params);
      return result;
    } catch (error) {
      this.logger?.error('查询执行失败:', error);
      throw error;
    }
  }

  /**
   * 执行命令
   * @param sql SQL语句
   * @param params 命令参数
   */
  async execute(sql: string, params?: any[]): Promise<any> {
    if (!this.initialized) {
      throw new Error('数据库管理器未初始化');
    }

    try {
      this.logger?.debug(`执行命令: ${sql}`, { params });
      const result = await this.adapter.execute(sql, params);
      return result;
    } catch (error) {
      this.logger?.error('命令执行失败:', error);
      throw error;
    }
  }

  /**
   * 开始事务
   */
  async beginTransaction(): Promise<any> {
    if (!this.initialized) {
      throw new Error('数据库管理器未初始化');
    }

    try {
      this.logger?.debug('开始事务');
      const transaction = await this.adapter.beginTransaction();
      return transaction;
    } catch (error) {
      this.logger?.error('开始事务失败:', error);
      throw error;
    }
  }

  /**
   * 关闭数据库连接
   */
  async close(): Promise<void> {
    if (!this.initialized || !this.adapter) {
      return;
    }

    try {
      await this.adapter.disconnect();
      this.adapter = null;
      this.initialized = false;
      this.logger?.info('数据库连接已关闭');
    } catch (error) {
      this.logger?.error('关闭数据库连接失败:', error);
      throw error;
    }
  }

  /**
   * 获取数据库状态
   */
  getStatus(): { initialized: boolean; type?: string } {
    return {
      initialized: this.initialized,
      type: this.adapter ? configManager.get<DatabaseConfig>('database')?.type : undefined
    };
  }

  // ==================== 生命周期方法 ====================

  getLifecycleStatus(): LifecycleStatus {
    return this._status;
  }

  async start(): Promise<void> {
    // 初始化即启动
    if (!this.initialized) {
      await this.initialize();
    }
    this._status = LifecycleStatus.RUNNING;
  }

  async stop(): Promise<void> {
    await this.close();
    this._status = LifecycleStatus.STOPPED;
  }

  async destroy(): Promise<void> {
    await this.close();
    this._status = LifecycleStatus.DESTROYED;
  }

  // ==================== 数据库接口实现 ====================

  /**
   * Redis 操作接口
   */
  redis = {
    get: async (key: string): Promise<string | null> => {
      // 如果有 Redis 适配器，使用它；否则返回 null
      if (this.adapter && this.adapter.get) {
        return await this.adapter.get(key);
      }
      return null;
    },

    set: async (key: string, value: string, ttl?: number): Promise<void> => {
      if (this.adapter && this.adapter.set) {
        await this.adapter.set(key, value, ttl);
      }
    },

    del: async (key: string): Promise<void> => {
      if (this.adapter && this.adapter.del) {
        await this.adapter.del(key);
      }
    },

    exists: async (key: string): Promise<boolean> => {
      if (this.adapter && this.adapter.exists) {
        return await this.adapter.exists(key);
      }
      return false;
    },

    keys: async (pattern: string): Promise<string[]> => {
      if (this.adapter && this.adapter.keys) {
        return await this.adapter.keys(pattern);
      }
      return [];
    },

    hget: async (key: string, field: string): Promise<string | null> => {
      if (this.adapter && this.adapter.hget) {
        return await this.adapter.hget(key, field);
      }
      return null;
    },

    hset: async (key: string, field: string, value: string): Promise<void> => {
      if (this.adapter && this.adapter.hset) {
        await this.adapter.hset(key, field, value);
      }
    },

    hdel: async (key: string, field: string): Promise<void> => {
      if (this.adapter && this.adapter.hdel) {
        await this.adapter.hdel(key, field);
      }
    },

    hgetall: async (key: string): Promise<Record<string, string>> => {
      if (this.adapter && this.adapter.hgetall) {
        return await this.adapter.hgetall(key);
      }
      return {};
    },

    expire: async (key: string, seconds: number): Promise<void> => {
      if (this.adapter && this.adapter.expire) {
        await this.adapter.expire(key, seconds);
      }
    },

    ttl: async (key: string): Promise<number> => {
      if (this.adapter && this.adapter.ttl) {
        return await this.adapter.ttl(key);
      }
      return -1;
    }
  };

  /**
   * SQLite 操作接口
   */
  sqlite = {
    query: async <T = any>(sql: string, params?: any[]): Promise<T[]> => {
      if (!this.adapter || !this.adapter.query) {
        throw new Error('SQLite 适配器不可用');
      }
      return await this.adapter.query(sql, params);
    },

    run: async (sql: string, params?: any[]): Promise<{ changes: number; lastInsertRowid: number }> => {
      if (!this.adapter || !this.adapter.execute) {
        throw new Error('SQLite 适配器不可用');
      }
      const result = await this.adapter.execute(sql, params);
      return {
        changes: result.changes || 0,
        lastInsertRowid: result.lastID || 0
      };
    },

    prepare: (sql: string): any => {
      if (!this.adapter || !this.adapter.prepare) {
        throw new Error('SQLite 适配器不支持 prepare 操作');
      }
      return this.adapter.prepare(sql);
    },

    transaction: async <T>(fn: () => Promise<T>): Promise<T> => {
      if (!this.adapter || !this.adapter.beginTransaction) {
        throw new Error('SQLite 适配器不支持事务');
      }
      const transaction = await this.adapter.beginTransaction();
      try {
        const result = await fn();
        await transaction.commit();
        return result;
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    }
  };
}

// 导出单例数据库管理器
export const databaseManager = new DatabaseManager();

export default databaseManager;