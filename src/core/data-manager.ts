import * as fs from 'fs';
import * as path from 'path';
import { Logger } from './type';
import { OperationTracker, OperationType } from './tracker';
import { DataScopeManager } from './data-scope';

/**
 * 数据管理器配置接口
 */
export interface DataManagerConfig {
  publicDataDir: string;
  privateDataDir: string;
}

/**
 * 数据访问权限枚举
 */
export enum DataAccessPermission {
  READ = 'read',
  WRITE = 'write',
  DELETE = 'delete'
}

/**
 * 数据访问请求接口
 */
export interface DataAccessRequest {
  source: string;
  path: string;
  scope?: string;
  permission: DataAccessPermission;
}

/**
 * 数据管理器类
 */
export class DataManager {
  private static instance: DataManager;
  private logger: Logger;
  private tracker: OperationTracker;
  private dataScopeManager: DataScopeManager;
  private config: DataManagerConfig;

  private constructor(
    logger: Logger,
    tracker: OperationTracker,
    dataScopeManager: DataScopeManager,
    config: DataManagerConfig
  ) {
    this.logger = logger.child('data-manager');
    this.tracker = tracker;
    this.dataScopeManager = dataScopeManager;
    this.config = config;

    // 确保目录存在
    this.ensureDirectories();
  }

  /**
   * 获取数据管理器实例
   */
  public static getInstance(
    logger: Logger,
    tracker: OperationTracker,
    dataScopeManager: DataScopeManager,
    config: DataManagerConfig
  ): DataManager {
    if (!DataManager.instance) {
      DataManager.instance = new DataManager(logger, tracker, dataScopeManager, config);
    }
    return DataManager.instance;
  }

  /**
   * 确保目录存在
   */
  private ensureDirectories(): void {
    if (!fs.existsSync(this.config.publicDataDir)) {
      fs.mkdirSync(this.config.publicDataDir, { recursive: true });
      this.logger.debug(`创建公开数据目录: ${this.config.publicDataDir}`);
    }

    if (!fs.existsSync(this.config.privateDataDir)) {
      fs.mkdirSync(this.config.privateDataDir, { recursive: true });
      this.logger.debug(`创建私有数据目录: ${this.config.privateDataDir}`);
    }
  }

  /**
   * 获取公开数据目录路径
   */
  public getPublicDataPath(relativePath: string = ''): string {
    return path.join(this.config.publicDataDir, relativePath);
  }

  /**
   * 获取私有数据目录路径
   */
  public getPrivateDataPath(scope: string, relativePath: string = ''): string {
    return path.join(this.config.privateDataDir, scope, relativePath);
  }

  /**
   * 检查数据访问权限
   */
  private async checkPermission(request: DataAccessRequest): Promise<boolean> {
    const { source, path, scope, permission } = request;

    // 如果是访问公开数据，则允许
    if (!scope) {
      return true;
    }

    // 如果是访问自己的私有数据，则允许
    if (scope === source) {
      return true;
    }

    // 否则，检查是否有权限访问其他作用域的数据
    return this.dataScopeManager.checkPermission(source, scope, permission);
  }

  /**
   * 读取数据
   */
  public async readData(request: DataAccessRequest): Promise<Buffer> {
    const { source, path: dataPath, scope } = request;
    const operationId = this.tracker.startOperation(
      OperationType.DATA_ACCESS,
      source,
      scope || 'public',
      { path: dataPath, permission: DataAccessPermission.READ }
    );

    try {
      // 检查权限
      const hasPermission = await this.checkPermission({
        ...request,
        permission: DataAccessPermission.READ
      });

      if (!hasPermission) {
        const error = new Error(`没有权限读取数据: ${dataPath} (作用域: ${scope || 'public'})`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 获取文件路径
      const filePath = scope
        ? this.getPrivateDataPath(scope, dataPath)
        : this.getPublicDataPath(dataPath);

      // 检查文件是否存在
      if (!fs.existsSync(filePath)) {
        const error = new Error(`文件不存在: ${filePath}`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 读取文件
      const data = fs.readFileSync(filePath);

      this.logger.debug(`数据已读取: ${filePath}`);
      this.tracker.endOperation(operationId, 'success');

      return data;
    } catch (error) {
      this.logger.error(`读取数据失败 (${dataPath}):`, error);
      this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 写入数据
   */
  public async writeData(request: DataAccessRequest, data: Buffer | string): Promise<void> {
    const { source, path: dataPath, scope } = request;
    const operationId = this.tracker.startOperation(
      OperationType.DATA_ACCESS,
      source,
      scope || 'public',
      { path: dataPath, permission: DataAccessPermission.WRITE }
    );

    try {
      // 检查权限
      const hasPermission = await this.checkPermission({
        ...request,
        permission: DataAccessPermission.WRITE
      });

      if (!hasPermission) {
        const error = new Error(`没有权限写入数据: ${dataPath} (作用域: ${scope || 'public'})`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 获取文件路径
      const filePath = scope
        ? this.getPrivateDataPath(scope, dataPath)
        : this.getPublicDataPath(dataPath);

      // 确保目录存在
      const dirPath = path.dirname(filePath);
      if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
      }

      // 写入文件
      fs.writeFileSync(filePath, data);

      this.logger.debug(`数据已写入: ${filePath}`);
      this.tracker.endOperation(operationId, 'success');
    } catch (error) {
      this.logger.error(`写入数据失败 (${dataPath}):`, error);
      this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 删除数据
   */
  public async deleteData(request: DataAccessRequest): Promise<void> {
    const { source, path: dataPath, scope } = request;
    const operationId = this.tracker.startOperation(
      OperationType.DATA_ACCESS,
      source,
      scope || 'public',
      { path: dataPath, permission: DataAccessPermission.DELETE }
    );

    try {
      // 检查权限
      const hasPermission = await this.checkPermission({
        ...request,
        permission: DataAccessPermission.DELETE
      });

      if (!hasPermission) {
        const error = new Error(`没有权限删除数据: ${dataPath} (作用域: ${scope || 'public'})`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 获取文件路径
      const filePath = scope
        ? this.getPrivateDataPath(scope, dataPath)
        : this.getPublicDataPath(dataPath);

      // 检查文件是否存在
      if (!fs.existsSync(filePath)) {
        const error = new Error(`文件不存在: ${filePath}`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 删除文件
      fs.unlinkSync(filePath);

      this.logger.debug(`数据已删除: ${filePath}`);
      this.tracker.endOperation(operationId, 'success');
    } catch (error) {
      this.logger.error(`删除数据失败 (${dataPath}):`, error);
      this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 列出目录内容
   */
  public async listData(request: DataAccessRequest): Promise<string[]> {
    const { source, path: dataPath, scope } = request;
    const operationId = this.tracker.startOperation(
      OperationType.DATA_ACCESS,
      source,
      scope || 'public',
      { path: dataPath, permission: DataAccessPermission.READ }
    );

    try {
      // 检查权限
      const hasPermission = await this.checkPermission({
        ...request,
        permission: DataAccessPermission.READ
      });

      if (!hasPermission) {
        const error = new Error(`没有权限列出目录: ${dataPath} (作用域: ${scope || 'public'})`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 获取目录路径
      const dirPath = scope
        ? this.getPrivateDataPath(scope, dataPath)
        : this.getPublicDataPath(dataPath);

      // 检查目录是否存在
      if (!fs.existsSync(dirPath)) {
        const error = new Error(`目录不存在: ${dirPath}`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 列出目录内容
      const files = fs.readdirSync(dirPath);

      this.logger.debug(`目录内容已列出: ${dirPath}`);
      this.tracker.endOperation(operationId, 'success');

      return files;
    } catch (error) {
      this.logger.error(`列出目录失败 (${dataPath}):`, error);
      this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 检查文件是否存在
   */
  public async existsData(request: DataAccessRequest): Promise<boolean> {
    const { source, path: dataPath, scope } = request;
    const operationId = this.tracker.startOperation(
      OperationType.DATA_ACCESS,
      source,
      scope || 'public',
      { path: dataPath, permission: DataAccessPermission.READ }
    );

    try {
      // 检查权限
      const hasPermission = await this.checkPermission({
        ...request,
        permission: DataAccessPermission.READ
      });

      if (!hasPermission) {
        const error = new Error(`没有权限检查文件: ${dataPath} (作用域: ${scope || 'public'})`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 获取文件路径
      const filePath = scope
        ? this.getPrivateDataPath(scope, dataPath)
        : this.getPublicDataPath(dataPath);

      // 检查文件是否存在
      const exists = fs.existsSync(filePath);

      this.tracker.endOperation(operationId, 'success');
      return exists;
    } catch (error) {
      this.logger.error(`检查文件存在性失败 (${dataPath}):`, error);
      this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 创建目录
   */
  public async createDirectory(request: DataAccessRequest): Promise<void> {
    const { source, path: dataPath, scope } = request;
    const operationId = this.tracker.startOperation(
      OperationType.DATA_ACCESS,
      source,
      scope || 'public',
      { path: dataPath, permission: DataAccessPermission.WRITE }
    );

    try {
      // 检查权限
      const hasPermission = await this.checkPermission({
        ...request,
        permission: DataAccessPermission.WRITE
      });

      if (!hasPermission) {
        const error = new Error(`没有权限创建目录: ${dataPath} (作用域: ${scope || 'public'})`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 获取目录路径
      const dirPath = scope
        ? this.getPrivateDataPath(scope, dataPath)
        : this.getPublicDataPath(dataPath);

      // 创建目录
      fs.mkdirSync(dirPath, { recursive: true });

      this.logger.debug(`目录已创建: ${dirPath}`);
      this.tracker.endOperation(operationId, 'success');
    } catch (error) {
      this.logger.error(`创建目录失败 (${dataPath}):`, error);
      this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 获取文件状态
   */
  public async getFileStats(request: DataAccessRequest): Promise<fs.Stats> {
    const { source, path: dataPath, scope } = request;
    const operationId = this.tracker.startOperation(
      OperationType.DATA_ACCESS,
      source,
      scope || 'public',
      { path: dataPath, permission: DataAccessPermission.READ }
    );

    try {
      // 检查权限
      const hasPermission = await this.checkPermission({
        ...request,
        permission: DataAccessPermission.READ
      });

      if (!hasPermission) {
        const error = new Error(`没有权限获取文件状态: ${dataPath} (作用域: ${scope || 'public'})`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 获取文件路径
      const filePath = scope
        ? this.getPrivateDataPath(scope, dataPath)
        : this.getPublicDataPath(dataPath);

      // 获取文件状态
      const stats = fs.statSync(filePath);

      this.tracker.endOperation(operationId, 'success');
      return stats;
    } catch (error) {
      this.logger.error(`获取文件状态失败 (${dataPath}):`, error);
      this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 清理过期数据
   */
  public async cleanupExpiredData(maxAge: number = 30 * 24 * 60 * 60 * 1000): Promise<number> {
    const operationId = this.tracker.startOperation(
      OperationType.DATA_ACCESS,
      'DataManager',
      'cleanup'
    );

    try {
      let cleanedCount = 0;
      const cutoffTime = Date.now() - maxAge;

      // 清理公开数据
      cleanedCount += await this.cleanupDirectory(this.config.publicDataDir, cutoffTime);

      // 清理私有数据
      cleanedCount += await this.cleanupDirectory(this.config.privateDataDir, cutoffTime);

      this.logger.info(`数据清理完成，删除了 ${cleanedCount} 个过期文件`);
      this.tracker.endOperation(operationId, 'success');

      return cleanedCount;
    } catch (error) {
      this.logger.error('数据清理失败:', error);
      this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 清理目录中的过期文件
   */
  private async cleanupDirectory(dirPath: string, cutoffTime: number): Promise<number> {
    let cleanedCount = 0;

    if (!fs.existsSync(dirPath)) {
      return cleanedCount;
    }

    const entries = fs.readdirSync(dirPath, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);

      if (entry.isDirectory()) {
        cleanedCount += await this.cleanupDirectory(fullPath, cutoffTime);

        // 如果目录为空，删除它
        try {
          const dirEntries = fs.readdirSync(fullPath);
          if (dirEntries.length === 0) {
            fs.rmdirSync(fullPath);
            cleanedCount++;
          }
        } catch (error) {
          // 忽略删除目录时的错误
        }
      } else {
        try {
          const stats = fs.statSync(fullPath);
          if (stats.mtime.getTime() < cutoffTime) {
            fs.unlinkSync(fullPath);
            cleanedCount++;
          }
        } catch (error) {
          // 忽略删除文件时的错误
        }
      }
    }

    return cleanedCount;
  }
}