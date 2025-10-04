/**
 * 框架类型管理器
 * 管理全部的插件与适配器和资源类型处理和加载
 */

import { EventEmitter } from 'events';
import { TypeLoader, TypeDefinition } from './loader';
import { Logger } from '../core/type';

/**
 * 资源类型
 */
export enum ResourceType {
  ADAPTER = 'adapter',
  PLUGIN = 'plugin',
  TRANSPORT = 'transport',
  PROTOCOL = 'protocol',
  DATABASE = 'database',
  LOGGER = 'logger',
  CONFIG = 'config',
  CUSTOM = 'custom'
}

/**
 * 资源元数据
 */
export interface ResourceMetadata {
  id: string;
  type: ResourceType;
  name: string;
  version: string;
  description?: string;
  author?: string;
  dependencies?: string[];
  capabilities?: string[];
  tags?: string[];
  createdAt?: Date;
  updatedAt?: Date;
}

/**
 * 资源注册信息
 */
export interface ResourceRegistration {
  metadata: ResourceMetadata;
  factory: any;
  instance?: any;
  status: 'registered' | 'loaded' | 'unloaded' | 'error';
  error?: Error;
}

/**
 * 类型管理器配置
 */
export interface TypeManagerConfig {
  enableCache?: boolean;
  enableValidation?: boolean;
  autoLoad?: boolean;
  strict?: boolean;
}

/**
 * 框架类型管理器
 */
export class TypeManager extends EventEmitter {
  private typeLoader: TypeLoader;
  private logger?: Logger;
  private config: Required<TypeManagerConfig>;
  private resources = new Map<string, ResourceRegistration>();
  private resourcesByType = new Map<ResourceType, Set<string>>();

  constructor(config: TypeManagerConfig = {}, logger?: Logger) {
    super();
    this.typeLoader = new TypeLoader();
    this.logger = logger;
    this.config = {
      enableCache: true,
      enableValidation: true,
      autoLoad: false,
      strict: false,
      ...config
    };

    this.initializeResourceTypes();
  }

  /**
   * 初始化资源类型分类
   */
  private initializeResourceTypes(): void {
    for (const type of Object.values(ResourceType)) {
      this.resourcesByType.set(type, new Set());
    }
  }

  // ==================== 类型定义管理 ====================

  /**
   * 注册类型定义
   */
  registerTypeDefinition(definition: TypeDefinition): void {
    try {
      this.typeLoader.registerType(definition);
      this.logger?.debug(`Type definition registered: ${definition.id}`);
      this.emit('type:registered', { definition });
    } catch (error) {
      this.logger?.error('Failed to register type definition', error as Error, {
        definitionId: definition.id
      });
      throw error;
    }
  }

  /**
   * 获取类型定义
   */
  getTypeDefinition(typeId: string): TypeDefinition | null {
    return this.typeLoader.getType(typeId);
  }

  /**
   * 验证数据类型
   */
  validateType(typeId: string, data: any): { valid: boolean; errors: any[] } {
    if (!this.config.enableValidation) {
      return { valid: true, errors: [] };
    }

    return this.typeLoader.validate(typeId, data);
  }

  // ==================== 资源管理 ====================

  /**
   * 注册资源
   */
  registerResource(metadata: ResourceMetadata, factory: any): void {
    const { id, type } = metadata;

    // 检查是否已注册
    if (this.resources.has(id)) {
      if (this.config.strict) {
        throw new Error(`Resource ${id} is already registered`);
      }
      this.logger?.warn(`Resource ${id} already registered, overwriting`);
    }

    // 验证元数据
    if (this.config.enableValidation) {
      this.validateResourceMetadata(metadata);
    }

    // 创建注册信息
    const registration: ResourceRegistration = {
      metadata,
      factory,
      status: 'registered'
    };

    // 注册资源
    this.resources.set(id, registration);
    this.resourcesByType.get(type)?.add(id);

    this.logger?.info(`Resource registered: ${id} (${type})`);
    this.emit('resource:registered', { metadata });

    // 自动加载
    if (this.config.autoLoad) {
      this.loadResource(id).catch(error => {
        this.logger?.error('Failed to auto-load resource', error as Error, { resourceId: id });
      });
    }
  }

  /**
   * 注销资源
   */
  unregisterResource(resourceId: string): boolean {
    const registration = this.resources.get(resourceId);
    if (!registration) {
      return false;
    }

    // 如果资源已加载，先卸载
    if (registration.instance) {
      try {
        this.unloadResource(resourceId);
      } catch (error) {
        this.logger?.error('Failed to unload resource during unregister', error as Error, {
          resourceId
        });
      }
    }

    // 从分类中移除
    this.resourcesByType.get(registration.metadata.type)?.delete(resourceId);

    // 删除注册信息
    this.resources.delete(resourceId);

    this.logger?.info(`Resource unregistered: ${resourceId}`);
    this.emit('resource:unregistered', { resourceId });

    return true;
  }

  /**
   * 加载资源
   */
  async loadResource(resourceId: string, ...args: any[]): Promise<any> {
    const registration = this.resources.get(resourceId);
    if (!registration) {
      throw new Error(`Resource ${resourceId} not found`);
    }

    // 如果已加载且启用缓存，直接返回
    if (this.config.enableCache && registration.instance) {
      return registration.instance;
    }

    try {
      registration.status = 'loaded';

      // 使用工厂创建实例
      const instance = typeof registration.factory === 'function'
        ? await registration.factory(...args)
        : registration.factory;

      registration.instance = instance;

      this.logger?.debug(`Resource loaded: ${resourceId}`);
      this.emit('resource:loaded', {
        resourceId,
        metadata: registration.metadata
      });

      return instance;

    } catch (error) {
      registration.status = 'error';
      registration.error = error as Error;

      this.logger?.error('Failed to load resource', error as Error, { resourceId });
      this.emit('resource:error', {
        resourceId,
        error
      });

      throw error;
    }
  }

  /**
   * 卸载资源
   */
  unloadResource(resourceId: string): void {
    const registration = this.resources.get(resourceId);
    if (!registration || !registration.instance) {
      return;
    }

    try {
      // 如果实例有 destroy 方法，调用它
      if (typeof registration.instance.destroy === 'function') {
        registration.instance.destroy();
      }

      registration.instance = undefined;
      registration.status = 'unloaded';

      this.logger?.debug(`Resource unloaded: ${resourceId}`);
      this.emit('resource:unloaded', { resourceId });

    } catch (error) {
      this.logger?.error('Failed to unload resource', error as Error, { resourceId });
      throw error;
    }
  }

  /**
   * 获取资源实例
   */
  getResource(resourceId: string): any {
    const registration = this.resources.get(resourceId);
    return registration?.instance;
  }

  /**
   * 获取资源元数据
   */
  getResourceMetadata(resourceId: string): ResourceMetadata | null {
    const registration = this.resources.get(resourceId);
    return registration?.metadata || null;
  }

  /**
   * 获取资源注册信息
   */
  getResourceRegistration(resourceId: string): ResourceRegistration | null {
    return this.resources.get(resourceId) || null;
  }

  /**
   * 列出指定类型的所有资源
   */
  listResourcesByType(type: ResourceType): ResourceMetadata[] {
    const resourceIds = this.resourcesByType.get(type) || new Set();
    return Array.from(resourceIds)
      .map(id => this.getResourceMetadata(id))
      .filter(Boolean) as ResourceMetadata[];
  }

  /**
   * 列出所有资源
   */
  listAllResources(): ResourceMetadata[] {
    return Array.from(this.resources.values()).map(reg => reg.metadata);
  }

  /**
   * 搜索资源
   */
  searchResources(query: {
    type?: ResourceType;
    name?: string;
    tags?: string[];
    capabilities?: string[];
  }): ResourceMetadata[] {
    let results = this.listAllResources();

    if (query.type) {
      results = results.filter(meta => meta.type === query.type);
    }

    if (query.name) {
      const lowerName = query.name.toLowerCase();
      results = results.filter(meta =>
        meta.name.toLowerCase().includes(lowerName)
      );
    }

    if (query.tags && query.tags.length > 0) {
      results = results.filter(meta =>
        meta.tags && query.tags!.some(tag => meta.tags!.includes(tag))
      );
    }

    if (query.capabilities && query.capabilities.length > 0) {
      results = results.filter(meta =>
        meta.capabilities && query.capabilities!.every(cap =>
          meta.capabilities!.includes(cap)
        )
      );
    }

    return results;
  }

  // ==================== 批量操作 ====================

  /**
   * 批量注册资源
   */
  registerResources(resources: Array<{ metadata: ResourceMetadata; factory: any }>): void {
    for (const { metadata, factory } of resources) {
      try {
        this.registerResource(metadata, factory);
      } catch (error) {
        this.logger?.error('Failed to register resource', error as Error, {
          resourceId: metadata.id
        });
        if (this.config.strict) {
          throw error;
        }
      }
    }
  }

  /**
   * 批量加载资源
   */
  async loadResources(resourceIds: string[]): Promise<Map<string, any>> {
    const results = new Map<string, any>();

    for (const id of resourceIds) {
      try {
        const instance = await this.loadResource(id);
        results.set(id, instance);
      } catch (error) {
        this.logger?.error('Failed to load resource', error as Error, { resourceId: id });
        if (this.config.strict) {
          throw error;
        }
      }
    }

    return results;
  }

  /**
   * 批量卸载资源
   */
  unloadResources(resourceIds: string[]): void {
    for (const id of resourceIds) {
      try {
        this.unloadResource(id);
      } catch (error) {
        this.logger?.error('Failed to unload resource', error as Error, { resourceId: id });
        if (this.config.strict) {
          throw error;
        }
      }
    }
  }

  // ==================== 依赖管理 ====================

  /**
   * 解析资源依赖
   */
  resolveDependencies(resourceId: string): string[] {
    const metadata = this.getResourceMetadata(resourceId);
    if (!metadata || !metadata.dependencies) {
      return [];
    }

    const resolved: string[] = [];
    const visited = new Set<string>();

    const resolve = (id: string) => {
      if (visited.has(id)) {
        throw new Error(`Circular dependency detected: ${id}`);
      }

      visited.add(id);

      const meta = this.getResourceMetadata(id);
      if (meta && meta.dependencies) {
        for (const depId of meta.dependencies) {
          resolve(depId);
          if (!resolved.includes(depId)) {
            resolved.push(depId);
          }
        }
      }
    };

    resolve(resourceId);
    return resolved;
  }

  /**
   * 加载资源及其依赖
   */
  async loadWithDependencies(resourceId: string): Promise<any> {
    const dependencies = this.resolveDependencies(resourceId);

    // 先加载依赖
    for (const depId of dependencies) {
      if (!this.getResource(depId)) {
        await this.loadResource(depId);
      }
    }

    // 再加载资源本身
    return await this.loadResource(resourceId);
  }

  // ==================== 统计和信息 ====================

  /**
   * 获取统计信息
   */
  getStats() {
    const stats = {
      total: this.resources.size,
      byType: {} as Record<ResourceType, number>,
      byStatus: {
        registered: 0,
        loaded: 0,
        unloaded: 0,
        error: 0
      },
      typeDefinitions: this.typeLoader.getStats()
    };

    for (const type of Object.values(ResourceType)) {
      stats.byType[type] = this.resourcesByType.get(type)?.size || 0;
    }

    for (const registration of this.resources.values()) {
      stats.byStatus[registration.status]++;
    }

    return stats;
  }

  /**
   * 清空所有资源
   */
  clear(): void {
    // 卸载所有已加载的资源
    for (const [id, registration] of this.resources) {
      if (registration.instance) {
        try {
          this.unloadResource(id);
        } catch (error) {
          this.logger?.error('Failed to unload resource during clear', error as Error, {
            resourceId: id
          });
        }
      }
    }

    // 清空资源
    this.resources.clear();
    for (const set of this.resourcesByType.values()) {
      set.clear();
    }

    // 清空类型定义
    this.typeLoader.clear();

    this.emit('cleared');
  }

  /**
   * 销毁管理器
   */
  async destroy(): Promise<void> {
    this.clear();
    this.removeAllListeners();
  }

  // ==================== 私有方法 ====================

  /**
   * 验证资源元数据
   */
  private validateResourceMetadata(metadata: ResourceMetadata): void {
    if (!metadata.id) {
      throw new Error('Resource metadata must have an id');
    }
    if (!metadata.type) {
      throw new Error('Resource metadata must have a type');
    }
    if (!metadata.name) {
      throw new Error('Resource metadata must have a name');
    }
    if (!metadata.version) {
      throw new Error('Resource metadata must have a version');
    }

    // 验证依赖是否存在
    if (metadata.dependencies) {
      for (const depId of metadata.dependencies) {
        if (!this.resources.has(depId)) {
          if (this.config.strict) {
            throw new Error(`Dependency ${depId} not found for resource ${metadata.id}`);
          }
          this.logger?.warn(`Dependency ${depId} not found for resource ${metadata.id}`);
        }
      }
    }
  }
}

/**
 * 全局类型管理器实例
 */
let globalTypeManager: TypeManager | null = null;

/**
 * 获取全局类型管理器
 */
export function getGlobalTypeManager(): TypeManager {
  if (!globalTypeManager) {
    globalTypeManager = new TypeManager();
  }
  return globalTypeManager;
}

/**
 * 设置全局类型管理器
 */
export function setGlobalTypeManager(manager: TypeManager): void {
  globalTypeManager = manager;
}

/**
 * 创建类型管理器
 */
export function createTypeManager(config?: TypeManagerConfig, logger?: Logger): TypeManager {
  return new TypeManager(config, logger);
}

/**
 * 默认导出
 */
export default {
  TypeManager,
  ResourceType,
  getGlobalTypeManager,
  setGlobalTypeManager,
  createTypeManager
};
