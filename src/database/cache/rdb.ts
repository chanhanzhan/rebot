import { DatabaseAdapterFactory } from './type';
import { databaseManager } from './db';

/**
 * 关系型数据库模块
 * 提供关系型数据库的高级操作功能
 */

// 实体接口
export interface Entity {
  id: string;
  createdAt: Date;
  updatedAt: Date;
}

// 查询条件接口
export interface QueryOptions {
  where?: Record<string, any>;
  limit?: number;
  offset?: number;
  orderBy?: { field: string; direction: 'ASC' | 'DESC' }[];
}

// 关系型数据库操作接口
export interface RDBObject {
  find<T extends Entity>(table: string, options?: QueryOptions): Promise<T[]>;
  findById<T extends Entity>(table: string, id: string): Promise<T | null>;
  create<T extends Entity>(table: string, data: Partial<T>): Promise<T>;
  update<T extends Entity>(table: string, id: string, data: Partial<T>): Promise<T>;
  delete(table: string, id: string): Promise<boolean>;
  count(table: string, options?: QueryOptions): Promise<number>;
}

// 关系型数据库实现
class RDB implements RDBObject {
  /**
   * 查询数据
   * @param table 表名
   * @param options 查询选项
   */
  async find<T extends Entity>(table: string, options?: QueryOptions): Promise<T[]> {
    const adapter = databaseManager.getAdapter();
    if (!adapter) {
      throw new Error('数据库适配器未初始化');
    }

    // 构建 SQL 查询语句
    let sql = `SELECT * FROM ${table}`;
    const params: any[] = [];

    if (options?.where) {
      const whereConditions = Object.keys(options.where).map((key, index) => {
        params.push(options.where![key]);
        return `${key} = ?`;
      });
      if (whereConditions.length > 0) {
        sql += ` WHERE ${whereConditions.join(' AND ')}`;
      }
    }

    if (options?.orderBy && options.orderBy.length > 0) {
      const orderConditions = options.orderBy.map(order => `${order.field} ${order.direction}`).join(', ');
      sql += ` ORDER BY ${orderConditions}`;
    }

    if (options?.limit) {
      sql += ` LIMIT ?`;
      params.push(options.limit);
    }

    if (options?.offset) {
      sql += ` OFFSET ?`;
      params.push(options.offset);
    }

    try {
      const results = await adapter.query(sql, params);
      return results as T[];
    } catch (error) {
      console.error(`查询数据失败: ${error}`);
      throw error;
    }
  }

  /**
   * 根据 ID 查询数据
   * @param table 表名
   * @param id 数据 ID
   */
  async findById<T extends Entity>(table: string, id: string): Promise<T | null> {
    const results = await this.find<T>(table, { where: { id }, limit: 1 });
    return results.length > 0 ? results[0] : null;
  }

  /**
   * 创建数据
   * @param table 表名
   * @param data 数据对象
   */
  async create<T extends Entity>(table: string, data: Partial<T>): Promise<T> {
    const adapter = databaseManager.getAdapter();
    if (!adapter) {
      throw new Error('数据库适配器未初始化');
    }

    // 处理时间戳
    const now = new Date();
    const entityData = {
      ...data,
      createdAt: now,
      updatedAt: now
    };

    // 构建 SQL 插入语句
    const fields = Object.keys(entityData);
    const placeholders = fields.map(() => '?').join(', ');
    const sql = `INSERT INTO ${table} (${fields.join(', ')}) VALUES (${placeholders})`;
    const params = fields.map(field => (entityData as any)[field]);

    try {
      const result = await adapter.execute(sql, params);
      // 返回创建的数据，包括生成的 ID（如果有的话）
      return {
        id: (result as any).lastID?.toString() || '',
        ...entityData
      } as T;
    } catch (error) {
      console.error(`创建数据失败: ${error}`);
      throw error;
    }
  }

  /**
   * 更新数据
   * @param table 表名
   * @param id 数据 ID
   * @param data 更新数据
   */
  async update<T extends Entity>(table: string, id: string, data: Partial<T>): Promise<T> {
    const adapter = databaseManager.getAdapter();
    if (!adapter) {
      throw new Error('数据库适配器未初始化');
    }

    // 处理时间戳
    const updateData = {
      ...data,
      updatedAt: new Date()
    };

    // 构建 SQL 更新语句
    const fields = Object.keys(updateData);
    const setClause = fields.map(field => `${field} = ?`).join(', ');
    const sql = `UPDATE ${table} SET ${setClause} WHERE id = ?`;
    const params = [...fields.map(field => (updateData as any)[field]), id];

    try {
      await adapter.execute(sql, params);
      // 返回更新后的数据
      const updated = await this.findById<T>(table, id);
      if (!updated) {
        throw new Error('更新数据后无法找到记录');
      }
      return updated;
    } catch (error) {
      console.error(`更新数据失败: ${error}`);
      throw error;
    }
  }

  /**
   * 删除数据
   * @param table 表名
   * @param id 数据 ID
   */
  async delete(table: string, id: string): Promise<boolean> {
    const adapter = databaseManager.getAdapter();
    if (!adapter) {
      throw new Error('数据库适配器未初始化');
    }

    const sql = `DELETE FROM ${table} WHERE id = ?`;
    const params = [id];

    try {
      const result = await adapter.execute(sql, params);
      return (result as any).changes > 0;
    } catch (error) {
      console.error(`删除数据失败: ${error}`);
      throw error;
    }
  }

  /**
   * 统计数据数量
   * @param table 表名
   * @param options 查询选项
   */
  async count(table: string, options?: QueryOptions): Promise<number> {
    const adapter = databaseManager.getAdapter();
    if (!adapter) {
      throw new Error('数据库适配器未初始化');
    }

    // 构建 SQL 统计语句
    let sql = `SELECT COUNT(*) as count FROM ${table}`;
    const params: any[] = [];

    if (options?.where) {
      const whereConditions = Object.keys(options.where).map((key, index) => {
        params.push(options.where![key]);
        return `${key} = ?`;
      });
      if (whereConditions.length > 0) {
        sql += ` WHERE ${whereConditions.join(' AND ')}`;
      }
    }

    try {
      const results = await adapter.query(sql, params);
      return results.length > 0 ? parseInt((results[0] as any).count, 10) : 0;
    } catch (error) {
      console.error(`统计数据数量失败: ${error}`);
      throw error;
    }
  }
}

// 导出单例关系型数据库操作对象
export const rdb = new RDB();

export default rdb;