/**
 * 数据作用域管理系统
 * 实现公开/私有数据域的分离和权限控制
 */

import * as path from 'path';
import * as fs from 'fs/promises';
import { EventEmitter } from 'events';
import { Logger, PermissionManager } from './type';

/**
 * 数据作用域类型
 */
export enum DataScope {
  PUBLIC = 'public',    // 公开数据域 - 框架级别共享
  PRIVATE = 'private'   // 私有数据域 - 组件内部独立
}

/**
 * 数据访问权限
 */
export enum DataPermission {
  READ = 'read',
  WRITE = 'write',
  DELETE = 'delete',
  ADMIN = 'admin'
}

/**
 * 数据访问请求
 */
export interface DataAccessRequest {
  requesterId: string;        // 请求者ID（插件ID或适配器ID）
  targetScope: DataScope;     // 目标数据域
  targetId?: string;          // 目标组件ID（私有域时需要）
  path: string;               // 数据路径
  permission: DataPermission; // 请求的权限
  reason?: string;            // 访问原因
}

/**
 * 数据访问响应
 */
export interface DataAccessResponse {
  granted: boolean;           // 是否授权
  reason?: string;            // 拒绝原因
  data?: any;                 // 返回的数据（读取时）
  metadata?: {
    accessTime: number;
    expiresAt?: number;
  };
}

/**
 * 数据访问规则
 */
export interface DataAccessRule {
  id: string;
  sourceId: string;           // 源组件ID
  targetScope: DataScope;     // 目标数据域
  targetId?: string;          // 目标组件ID
  permissions: DataPermission[]; // 允许的权限
  pathPatterns: string[];     // 允许访问的路径模式
  expiresAt?: number;         // 规则过期时间
  enabled: boolean;
}

/**
 * 数据作用域管理器
 */
export class DataScopeManager extends EventEmitter {
  private logger: Logger;
  private publicDataPath: string;
  private permissionManager: PermissionManager;
  private accessRules = new Map<string, DataAccessRule>();
  private accessLog: Array<{
    timestamp: number;
    request: DataAccessRequest;
    response: DataAccessResponse;
  }> = [];

  constructor(logger: Logger, permissionManager: PermissionManager, publicDataPath = './data') {
    super();
    this.logger = logger.child('data-scope');
    this.permissionManager = permissionManager;
    this.publicDataPath = path.resolve(publicDataPath);
  }

  /**
   * 初始化数据作用域管理器
   */
  async initialize(): Promise<void> {
    try {
      // 确保公开数据目录存在
      await this.ensureDirectory(this.publicDataPath);

      this.logger.info('数据作用域管理器初始化完成', {
        publicDataPath: this.publicDataPath
      });
    } catch (error) {
      this.logger.error('数据作用域管理器初始化失败', error as Error);
      throw error;
    }
  }

  /**
   * 请求数据访问
   */
  async requestAccess(request: DataAccessRequest): Promise<DataAccessResponse> {
    const startTime = Date.now();

    try {
      this.logger.debug('收到数据访问请求', request);

      // 验证请求
      const validationResult = this.validateRequest(request);
      if (!validationResult.valid) {
        const response: DataAccessResponse = {
          granted: false,
          reason: validationResult.reason
        };

        this.logAccess(request, response);
        return response;
      }

      // 检查权限
      const permissionResult = await this.checkPermission(request);
      if (!permissionResult.granted) {
        this.logAccess(request, permissionResult);
        return permissionResult;
      }

      // 执行数据操作
      const operationResult = await this.executeDataOperation(request);

      // 记录访问日志
      this.logAccess(request, operationResult);

      // 发送访问事件
      this.emit('data:accessed', {
        request,
        response: operationResult,
        duration: Date.now() - startTime
      });

      return operationResult;

    } catch (error) {
      const errorResponse: DataAccessResponse = {
        granted: false,
        reason: `数据访问操作失败: ${(error as Error).message}`
      };

      this.logAccess(request, errorResponse);
      this.logger.error('数据访问操作失败', error as Error, request);

      return errorResponse;
    }
  }

  /**
   * 添加数据访问规则
   */
  addAccessRule(rule: DataAccessRule): void {
    this.accessRules.set(rule.id, rule);

    this.logger.info('添加数据访问规则', {
      ruleId: rule.id,
      sourceId: rule.sourceId,
      targetScope: rule.targetScope,
      permissions: rule.permissions
    });

    this.emit('rule:added', rule);
  }

  /**
   * 移除数据访问规则
   */
  removeAccessRule(ruleId: string): boolean {
    const removed = this.accessRules.delete(ruleId);

    if (removed) {
      this.logger.info('移除数据访问规则', { ruleId });
      this.emit('rule:removed', { ruleId });
    }

    return removed;
  }

  /**
   * 获取组件的私有数据路径
   */
  getPrivateDataPath(componentId: string): string {
    // 私有数据存储在组件目录内的data文件夹
    return path.resolve(`./src/adapter/${componentId}/data`);
  }

  /**
   * 获取公开数据路径
   */
  getPublicDataPath(): string {
    return this.publicDataPath;
  }

  /**
   * 获取访问日志
   */
  getAccessLog(limit = 100): Array<{
    timestamp: number;
    request: DataAccessRequest;
    response: DataAccessResponse;
  }> {
    return this.accessLog.slice(-limit);
  }

  /**
   * 清理过期的访问规则
   */
  cleanupExpiredRules(): void {
    const now = Date.now();
    let cleanedCount = 0;

    for (const [ruleId, rule] of this.accessRules) {
      if (rule.expiresAt && rule.expiresAt < now) {
        this.accessRules.delete(ruleId);
        cleanedCount++;
      }
    }

    if (cleanedCount > 0) {
      this.logger.info('清理过期访问规则', { cleanedCount });
      this.emit('rules:cleaned', { cleanedCount });
    }
  }

  // ==================== 私有方法 ====================

  /**
   * 验证访问请求
   */
  private validateRequest(request: DataAccessRequest): { valid: boolean; reason?: string } {
    if (!request.requesterId) {
      return { valid: false, reason: '请求者ID不能为空' };
    }

    if (!request.path) {
      return { valid: false, reason: '数据路径不能为空' };
    }

    if (request.targetScope === DataScope.PRIVATE && !request.targetId) {
      return { valid: false, reason: '访问私有数据域时必须指定目标组件ID' };
    }

    // 检查路径安全性
    if (this.isUnsafePath(request.path)) {
      return { valid: false, reason: '不安全的数据路径' };
    }

    return { valid: true };
  }

  /**
   * 检查访问权限
   */
  private async checkPermission(request: DataAccessRequest): Promise<DataAccessResponse> {
    try {
      // 构建权限资源标识符
      const resource = request.targetScope === DataScope.PUBLIC
        ? 'data.public'
        : `data.private.${request.targetId || 'self'}`;

      const action = request.permission;

      // 使用权限管理器检查权限
      const hasPermission = await this.permissionManager.hasPermission(
        request.requesterId,
        resource,
        action
      );

      if (!hasPermission) {
        return {
          granted: false,
          reason: `权限不足: 无法对资源 ${resource} 执行 ${action} 操作`
        };
      }

      // 如果权限检查通过，进行额外的数据域特定检查
      if (request.targetScope === DataScope.PUBLIC) {
        return this.checkPublicDataPermission(request);
      } else {
        return this.checkPrivateDataPermission(request);
      }

    } catch (error) {
      this.logger.error('权限检查失败', error as Error, request);
      return {
        granted: false,
        reason: `权限检查失败: ${(error as Error).message}`
      };
    }
  }

  /**
   * 检查公开数据权限
   */
  private checkPublicDataPermission(request: DataAccessRequest): DataAccessResponse {
    // 公开数据域默认允许所有组件读取
    if (request.permission === DataPermission.READ) {
      return { granted: true };
    }

    // 写入和删除需要特殊权限
    const hasWriteRule = this.hasMatchingRule(request);
    if (!hasWriteRule) {
      return {
        granted: false,
        reason: '没有公开数据域的写入权限'
      };
    }

    return { granted: true };
  }

  /**
   * 检查私有数据权限
   */
  private checkPrivateDataPermission(request: DataAccessRequest): DataAccessResponse {
    // 访问自己的私有数据
    if (request.requesterId === request.targetId) {
      return { granted: true };
    }

    // 访问其他组件的私有数据需要明确的规则
    const hasRule = this.hasMatchingRule(request);
    if (!hasRule) {
      return {
        granted: false,
        reason: '没有访问目标组件私有数据的权限'
      };
    }

    return { granted: true };
  }

  /**
   * 检查是否有匹配的访问规则
   */
  private hasMatchingRule(request: DataAccessRequest): boolean {
    for (const rule of this.accessRules.values()) {
      if (!rule.enabled) continue;
      if (rule.expiresAt && rule.expiresAt < Date.now()) continue;

      // 检查源组件
      if (rule.sourceId !== request.requesterId) continue;

      // 检查目标域
      if (rule.targetScope !== request.targetScope) continue;

      // 检查目标组件（私有域时）
      if (request.targetScope === DataScope.PRIVATE && rule.targetId !== request.targetId) {
        continue;
      }

      // 检查权限
      if (!rule.permissions.includes(request.permission)) continue;

      // 检查路径模式
      if (!this.matchesPathPattern(request.path, rule.pathPatterns)) continue;

      return true;
    }

    return false;
  }

  /**
   * 执行数据操作
   */
  private async executeDataOperation(request: DataAccessRequest): Promise<DataAccessResponse> {
    const basePath = request.targetScope === DataScope.PUBLIC
      ? this.publicDataPath
      : this.getPrivateDataPath(request.targetId!);

    const fullPath = path.join(basePath, request.path);

    // 确保路径在允许的范围内
    if (!fullPath.startsWith(basePath)) {
      return {
        granted: false,
        reason: '路径超出允许范围'
      };
    }

    switch (request.permission) {
      case DataPermission.READ:
        return this.readData(fullPath);

      case DataPermission.WRITE:
        return this.writeData(fullPath, request);

      case DataPermission.DELETE:
        return this.deleteData(fullPath);

      default:
        return {
          granted: false,
          reason: '不支持的操作类型'
        };
    }
  }

  /**
   * 读取数据
   */
  private async readData(filePath: string): Promise<DataAccessResponse> {
    try {
      const data = await fs.readFile(filePath, 'utf8');
      return {
        granted: true,
        data: JSON.parse(data),
        metadata: {
          accessTime: Date.now()
        }
      };
    } catch (error) {
      if ((error as any).code === 'ENOENT') {
        return {
          granted: true,
          data: null,
          metadata: {
            accessTime: Date.now()
          }
        };
      }

      return {
        granted: false,
        reason: `读取数据失败: ${(error as Error).message}`
      };
    }
  }

  /**
   * 写入数据
   */
  private async writeData(filePath: string, request: DataAccessRequest): Promise<DataAccessResponse> {
    try {
      // 确保目录存在
      await this.ensureDirectory(path.dirname(filePath));

      // 写入数据
      const dataToWrite = typeof request === 'object' && 'data' in request
        ? JSON.stringify((request as any).data, null, 2)
        : '';

      await fs.writeFile(filePath, dataToWrite, 'utf8');

      return {
        granted: true,
        metadata: {
          accessTime: Date.now()
        }
      };
    } catch (error) {
      return {
        granted: false,
        reason: `写入数据失败: ${(error as Error).message}`
      };
    }
  }

  /**
   * 删除数据
   */
  private async deleteData(filePath: string): Promise<DataAccessResponse> {
    try {
      await fs.unlink(filePath);
      return {
        granted: true,
        metadata: {
          accessTime: Date.now()
        }
      };
    } catch (error) {
      if ((error as any).code === 'ENOENT') {
        return { granted: true }; // 文件不存在，视为删除成功
      }

      return {
        granted: false,
        reason: `删除数据失败: ${(error as Error).message}`
      };
    }
  }

  /**
   * 记录访问日志
   */
  private logAccess(request: DataAccessRequest, response: DataAccessResponse): void {
    this.accessLog.push({
      timestamp: Date.now(),
      request,
      response
    });

    // 限制日志大小
    if (this.accessLog.length > 1000) {
      this.accessLog = this.accessLog.slice(-500);
    }

    // 记录到日志系统
    if (response.granted) {
      this.logger.debug('数据访问成功', {
        requesterId: request.requesterId,
        targetScope: request.targetScope,
        path: request.path,
        permission: request.permission
      });
    } else {
      this.logger.warn('数据访问被拒绝', {
        requesterId: request.requesterId,
        targetScope: request.targetScope,
        path: request.path,
        permission: request.permission,
        reason: response.reason
      });
    }
  }

  /**
   * 检查路径是否安全
   */
  private isUnsafePath(path: string): boolean {
    // 禁止路径遍历
    if (path.includes('..') || path.includes('~')) {
      return true;
    }

    // 禁止绝对路径
    if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) {
      return true;
    }

    return false;
  }

  /**
   * 检查路径是否匹配模式
   */
  private matchesPathPattern(path: string, patterns: string[]): boolean {
    for (const pattern of patterns) {
      // 简单的通配符匹配
      const regex = new RegExp(
        '^' + pattern.replace(/\*/g, '.*').replace(/\?/g, '.') + '$'
      );

      if (regex.test(path)) {
        return true;
      }
    }

    return false;
  }

  /**
   * 确保目录存在
   */
  private async ensureDirectory(dirPath: string): Promise<void> {
    try {
      await fs.mkdir(dirPath, { recursive: true });
    } catch (error) {
      // 忽略目录已存在的错误
      if ((error as any).code !== 'EEXIST') {
        throw error;
      }
    }
  }
}

/**
 * 数据访问接口 - 提供给组件使用的高级API
 */
export class DataAccessAPI {
  private scopeManager: DataScopeManager;
  private componentId: string;

  constructor(scopeManager: DataScopeManager, componentId: string) {
    this.scopeManager = scopeManager;
    this.componentId = componentId;
  }

  /**
   * 读取公开数据
   */
  async readPublicData(path: string): Promise<any> {
    const response = await this.scopeManager.requestAccess({
      requesterId: this.componentId,
      targetScope: DataScope.PUBLIC,
      path,
      permission: DataPermission.READ
    });

    if (!response.granted) {
      throw new Error(`读取公开数据失败: ${response.reason}`);
    }

    return response.data;
  }

  /**
   * 写入公开数据
   */
  async writePublicData(path: string, data: any): Promise<void> {
    const response = await this.scopeManager.requestAccess({
      requesterId: this.componentId,
      targetScope: DataScope.PUBLIC,
      path,
      permission: DataPermission.WRITE,
      data
    } as any);

    if (!response.granted) {
      throw new Error(`写入公开数据失败: ${response.reason}`);
    }
  }

  /**
   * 读取私有数据
   */
  async readPrivateData(path: string): Promise<any> {
    const response = await this.scopeManager.requestAccess({
      requesterId: this.componentId,
      targetScope: DataScope.PRIVATE,
      targetId: this.componentId,
      path,
      permission: DataPermission.READ
    });

    if (!response.granted) {
      throw new Error(`读取私有数据失败: ${response.reason}`);
    }

    return response.data;
  }

  /**
   * 写入私有数据
   */
  async writePrivateData(path: string, data: any): Promise<void> {
    const response = await this.scopeManager.requestAccess({
      requesterId: this.componentId,
      targetScope: DataScope.PRIVATE,
      targetId: this.componentId,
      path,
      permission: DataPermission.WRITE,
      data
    } as any);

    if (!response.granted) {
      throw new Error(`写入私有数据失败: ${response.reason}`);
    }
  }

  /**
   * 请求访问其他组件的私有数据
   */
  async requestPrivateDataAccess(
    targetComponentId: string,
    path: string,
    permission: DataPermission,
    reason?: string
  ): Promise<any> {
    const response = await this.scopeManager.requestAccess({
      requesterId: this.componentId,
      targetScope: DataScope.PRIVATE,
      targetId: targetComponentId,
      path,
      permission,
      reason
    });

    if (!response.granted) {
      throw new Error(`访问私有数据失败: ${response.reason}`);
    }

    return response.data;
  }
}

export default DataScopeManager;