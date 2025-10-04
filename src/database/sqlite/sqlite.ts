import sqlite3 from 'sqlite3';
import { DatabaseAdapter, Transaction } from './type';

/**
 * SQLite 数据库适配器实现
 * 提供 SQLite 数据库的连接和操作功能
 */

// SQLite 适配器
export class SQLiteAdapter implements DatabaseAdapter {
  private db: sqlite3.Database | null = null;
  private readonly dbPath: string;

  constructor(config: { path: string }) {
    this.dbPath = config.path;
  }

  async connect(): Promise<void> {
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
export class SQLiteTransaction implements Transaction {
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

export default {
  SQLiteAdapter,
  SQLiteTransaction
};