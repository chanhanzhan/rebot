import sqlite3 from 'sqlite3';
import { createClient, RedisClientType } from 'redis';

/**
 * 数据库类型定义和适配器工厂
 */

// 数据库适配器接口
export interface DatabaseAdapter {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  query(sql: string, params?: any[]): Promise<any[]>;
  execute(sql: string, params?: any[]): Promise<any>;
  beginTransaction(): Promise<Transaction>;
}

// 事务接口
export interface Transaction {
  commit(): Promise<void>;
  rollback(): Promise<void>;
  query(sql: string, params?: any[]): Promise<any[]>;
  execute(sql: string, params?: any[]): Promise<any>;
}

// SQLite 适配器
class SQLiteAdapter implements DatabaseAdapter {
  private db: sqlite3.Database | null = null;
  private readonly dbPath: string;

  constructor(config: { path: string }) {
    this.dbPath = config.path;
  }

  async connect(): Promise<void> {
    // 确保数据库文件的目录存在
    const path = require('path');
    const fs = require('fs');
    const dir = path.dirname(this.dbPath);

    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    return new Promise((resolve, reject) => {
      this.db = new sqlite3.Database(this.dbPath, (err) => {
        if (err) {
          reject(err);
        } else {
          console.log('SQLite 数据库连接成功');
          resolve();
        }
      });
    });
  }

  async disconnect(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.db) {
        this.db.close((err) => {
          if (err) {
            reject(err);
          } else {
            this.db = null;
            console.log('SQLite 数据库连接已关闭');
            resolve();
          }
        });
      } else {
        resolve();
      }
    });
  }

  async query(sql: string, params?: any[]): Promise<any[]> {
    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject(new Error('数据库未连接'));
        return;
      }

      this.db.all(sql, params || [], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async execute(sql: string, params?: any[]): Promise<any> {
    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject(new Error('数据库未连接'));
        return;
      }

      this.db.run(sql, params || [], function (err) {
        if (err) {
          reject(err);
        } else {
          resolve({ lastID: this.lastID, changes: this.changes });
        }
      });
    });
  }

  async beginTransaction(): Promise<Transaction> {
    if (!this.db) {
      throw new Error('数据库未连接');
    }

    // 在 SQLite 中，通过执行 "BEGIN" 语句开始事务
    await this.execute('BEGIN');
    return new SQLiteTransaction(this.db);
  }
}

// SQLite 事务实现
class SQLiteTransaction implements Transaction {
  private db: sqlite3.Database;
  private completed: boolean = false;

  constructor(db: sqlite3.Database) {
    this.db = db;
  }

  async commit(): Promise<void> {
    if (this.completed) {
      throw new Error('事务已完成');
    }

    return new Promise((resolve, reject) => {
      this.db.run('COMMIT', (err) => {
        this.completed = true;
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }

  async rollback(): Promise<void> {
    if (this.completed) {
      throw new Error('事务已完成');
    }

    return new Promise((resolve, reject) => {
      this.db.run('ROLLBACK', (err) => {
        this.completed = true;
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }

  async query(sql: string, params?: any[]): Promise<any[]> {
    if (this.completed) {
      throw new Error('事务已完成');
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params || [], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async execute(sql: string, params?: any[]): Promise<any> {
    if (this.completed) {
      throw new Error('事务已完成');
    }

    return new Promise((resolve, reject) => {
      this.db.run(sql, params || [], function (err) {
        if (err) {
          reject(err);
        } else {
          resolve({ lastID: this.lastID, changes: this.changes });
        }
      });
    });
  }
}

// Redis 适配器
class RedisAdapter implements DatabaseAdapter {
  private client: RedisClientType | null = null;
  private readonly config: { host: string; port: number; password?: string };

  constructor(config: { host: string; port: number; password?: string }) {
    this.config = config;
  }

  async connect(): Promise<void> {
    this.client = createClient({
      socket: {
        host: this.config.host,
        port: this.config.port
      },
      password: this.config.password
    });

    await this.client.connect();
    console.log('Redis 连接成功');
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.disconnect();
      this.client = null;
      console.log('Redis 连接已关闭');
    }
  }

  async query(sql: string, params?: any[]): Promise<any[]> {
    // Redis 不支持 SQL 查询，这里需要特殊处理
    // 这只是一个示例，实际使用时需要根据具体需求实现
    if (!this.client) {
      throw new Error('Redis 未连接');
    }

    // 将 SQL 转换为 Redis 命令的逻辑需要根据具体需求实现
    // 这里仅作为示例
    console.warn('Redis 适配器不支持 SQL 查询');
    return [];
  }

  async execute(sql: string, params?: any[]): Promise<any> {
    // Redis 不支持 SQL 命令，这里需要特殊处理
    // 这只是一个示例，实际使用时需要根据具体需求实现
    if (!this.client) {
      throw new Error('Redis 未连接');
    }

    // 将 SQL 转换为 Redis 命令的逻辑需要根据具体需求实现
    // 这里仅作为示例
    console.warn('Redis 适配器不支持 SQL 命令');
    return {};
  }

  async beginTransaction(): Promise<Transaction> {
    // Redis 不支持传统事务，这里需要特殊处理
    // 可以使用 Redis 的 MULTI/EXEC 命令来模拟事务
    if (!this.client) {
      throw new Error('Redis 未连接');
    }

    return new RedisTransaction(this.client);
  }
}

// Redis 事务实现
class RedisTransaction implements Transaction {
  private client: RedisClientType;
  private multi: any; // Redis 的 MULTI 实例

  constructor(client: RedisClientType) {
    this.client = client;
    this.multi = this.client.multi();
  }

  async commit(): Promise<void> {
    await this.multi.exec();
  }

  async rollback(): Promise<void> {
    // Redis 的事务无法真正回滚，只能丢弃
    this.multi = this.client.multi();
  }

  async query(sql: string, params?: any[]): Promise<any[]> {
    // 在 Redis 事务中添加查询命令
    // 这需要将 SQL 转换为 Redis 命令
    console.warn('Redis 事务不支持 SQL 查询');
    return [];
  }

  async execute(sql: string, params?: any[]): Promise<any> {
    // 在 Redis 事务中添加命令
    // 这需要将 SQL 转换为 Redis 命令
    console.warn('Redis 事务不支持 SQL 命令');
    return {};
  }
}

// 数据库适配器工厂
export class DatabaseAdapterFactory {
  static createAdapter(type: 'sqlite' | 'redis', config: any): DatabaseAdapter {
    switch (type) {
      case 'sqlite':
        if (!config.sqlite) {
          throw new Error('缺少 SQLite 配置');
        }
        return new SQLiteAdapter(config.sqlite);
      case 'redis':
        if (!config.redis) {
          throw new Error('缺少 Redis 配置');
        }
        return new RedisAdapter(config.redis);
      default:
        throw new Error(`不支持的数据库类型: ${type}`);
    }
  }
}

export default {
  DatabaseAdapterFactory,
  SQLiteAdapter,
  RedisAdapter
};