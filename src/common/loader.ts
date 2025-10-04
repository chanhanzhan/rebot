/**
 * 通用加载器模块
 * 提供统一的加载器接口和通用加载逻辑
 */

import { EventEmitter } from 'events';
import * as path from 'path';
import { Logger } from '../core/type';
import { FileUtils } from '../util/common';
import { ModuleLoader } from '../util/modules/loader';

/**
 * 加载器状态
 */
export enum LoaderStatus {
  IDLE = 'idle',
  LOADING = 'loading',
  LOADED = 'loaded',
  UNLOADING = 'unloading',
  ERROR = 'error'
}

/**
 * 加载项目信息
 */
export interface LoadableItem {
  id: string;
  path: string;
  type: string;
  priority?: number;
  dependencies?: string[];
  config?: Record<string, any>;
}

/**
 * 加载结果
 */
export interface LoadResult<T = any> {
  item: LoadableItem;
  instance: T;
  loadTime: number;
  status: 'success' | 'failed';
  error?: Error;
}

/**
 * 加载器配置
 */
export interface LoaderConfig {
  basePath?: string;
  autoLoad?: boolean;
  parallel?: boolean;
  maxParallel?: number;
  timeout?: number;
  retry?: {
    enabled: boolean;
    maxAttempts: number;
    delay: number;
  };
}

/**
 * 通用加载器接口
 */
export interface ICommonLoader<T = any> {
  /**
   * 加载单个项目
   */
  load(item: LoadableItem): Promise<LoadResult<T>>;

  /**
   * 加载多个项目
   */
  loadMany(items: LoadableItem[]): Promise<LoadResult<T>[]>;

  /**
   * 卸载项目
   */
  unload(itemId: string): Promise<void>;

  /**
   * 卸载所有项目
   */
  unloadAll(): Promise<void>;

  /**
   * 获取已加载的项目
   */
  get(itemId: string): T | null;

  /**
   * 检查项目是否已加载
   */
  has(itemId: string): boolean;

  /**
   * 列出所有已加载的项目
   */
  list(): LoadableItem[];

  /**
   * 获取加载器状态
   */
  getStatus(): LoaderStatus;
}

/**
 * 通用加载器实现
 */
export class CommonLoader<T = any> extends EventEmitter implements ICommonLoader<T> {
  private status: LoaderStatus = LoaderStatus.IDLE;
  private loadedItems = new Map<string, LoadResult<T>>();
  private moduleLoader: ModuleLoader;
  protected logger?: Logger;
  protected config: Required<LoaderConfig>;

  constructor(config: LoaderConfig = {}, logger?: Logger) {
    super();
    this.logger = logger;
    this.config = {
      basePath: process.cwd(),
      autoLoad: false,
      parallel: false,
      maxParallel: 5,
      timeout: 30000,
      retry: {
        enabled: false,
        maxAttempts: 3,
        delay: 1000
      },
      ...config
    };
    this.moduleLoader = new ModuleLoader();
  }

  /**
   * 加载单个项目
   */
  async load(item: LoadableItem): Promise<LoadResult<T>> {
    const startTime = Date.now();

    try {
      this.logger?.debug(`Loading item: ${item.id}`, { type: item.type, path: item.path });
      this.status = LoaderStatus.LOADING;

      // 检查是否已加载
      if (this.loadedItems.has(item.id)) {
        this.logger?.warn(`Item ${item.id} is already loaded`);
        return this.loadedItems.get(item.id)!;
      }

      // 解析路径
      const resolvedPath = this.resolvePath(item.path);

      // 检查文件是否存在
      if (!await FileUtils.exists(resolvedPath)) {
        throw new Error(`Item file not found: ${resolvedPath}`);
      }

      // 加载依赖
      if (item.dependencies && item.dependencies.length > 0) {
        await this.loadDependencies(item.dependencies);
      }

      // 加载实例
      const instance = await this.loadInstance(item, resolvedPath);

      const loadTime = Date.now() - startTime;

      const result: LoadResult<T> = {
        item,
        instance,
        loadTime,
        status: 'success'
      };

      this.loadedItems.set(item.id, result);
      this.status = LoaderStatus.LOADED;

      this.logger?.info(`Item loaded successfully: ${item.id}`, { loadTime });
      this.emit('item:loaded', result);

      return result;

    } catch (error) {
      const loadTime = Date.now() - startTime;
      const result: LoadResult<T> = {
        item,
        instance: null as any,
        loadTime,
        status: 'failed',
        error: error as Error
      };

      this.status = LoaderStatus.ERROR;
      this.logger?.error(`Failed to load item: ${item.id}`, error as Error);
      this.emit('item:error', { item, error });

      // 重试逻辑
      if (this.config.retry.enabled) {
        return await this.retryLoad(item, 0);
      }

      throw error;
    }
  }

  /**
   * 加载多个项目
   */
  async loadMany(items: LoadableItem[]): Promise<LoadResult<T>[]> {
    this.logger?.info(`Loading ${items.length} items`, {
      parallel: this.config.parallel
    });

    // 按优先级排序
    const sortedItems = this.sortByPriority(items);

    if (this.config.parallel) {
      return await this.loadParallel(sortedItems);
    } else {
      return await this.loadSequential(sortedItems);
    }
  }

  /**
   * 卸载项目
   */
  async unload(itemId: string): Promise<void> {
    const result = this.loadedItems.get(itemId);
    if (!result) {
      this.logger?.warn(`Item ${itemId} is not loaded`);
      return;
    }

    try {
      this.status = LoaderStatus.UNLOADING;
      this.logger?.debug(`Unloading item: ${itemId}`);

      // 调用清理方法
      if (result.instance && typeof (result.instance as any).destroy === 'function') {
        await (result.instance as any).destroy();
      }

      this.loadedItems.delete(itemId);
      this.status = LoaderStatus.IDLE;

      this.logger?.info(`Item unloaded: ${itemId}`);
      this.emit('item:unloaded', { itemId });

    } catch (error) {
      this.status = LoaderStatus.ERROR;
      this.logger?.error(`Failed to unload item: ${itemId}`, error as Error);
      throw error;
    }
  }

  /**
   * 卸载所有项目
   */
  async unloadAll(): Promise<void> {
    const itemIds = Array.from(this.loadedItems.keys());
    
    this.logger?.info(`Unloading all items (${itemIds.length})`);

    for (const itemId of itemIds) {
      try {
        await this.unload(itemId);
      } catch (error) {
        this.logger?.error(`Failed to unload item: ${itemId}`, error as Error);
      }
    }

    this.loadedItems.clear();
    this.status = LoaderStatus.IDLE;
    this.emit('all:unloaded');
  }

  /**
   * 获取已加载的项目
   */
  get(itemId: string): T | null {
    const result = this.loadedItems.get(itemId);
    return result ? result.instance : null;
  }

  /**
   * 检查项目是否已加载
   */
  has(itemId: string): boolean {
    return this.loadedItems.has(itemId);
  }

  /**
   * 列出所有已加载的项目
   */
  list(): LoadableItem[] {
    return Array.from(this.loadedItems.values()).map(result => result.item);
  }

  /**
   * 获取加载器状态
   */
  getStatus(): LoaderStatus {
    return this.status;
  }

  /**
   * 获取加载结果
   */
  getResult(itemId: string): LoadResult<T> | null {
    return this.loadedItems.get(itemId) || null;
  }

  /**
   * 获取所有加载结果
   */
  getResults(): LoadResult<T>[] {
    return Array.from(this.loadedItems.values());
  }

  /**
   * 获取统计信息
   */
  getStats() {
    const results = this.getResults();
    const totalLoadTime = results.reduce((sum, r) => sum + r.loadTime, 0);
    const successCount = results.filter(r => r.status === 'success').length;
    const failedCount = results.filter(r => r.status === 'failed').length;

    return {
      total: this.loadedItems.size,
      success: successCount,
      failed: failedCount,
      averageLoadTime: results.length > 0 ? totalLoadTime / results.length : 0,
      status: this.status
    };
  }

  // ==================== 受保护方法 ====================

  /**
   * 加载实例（子类需要重写）
   */
  protected async loadInstance(item: LoadableItem, resolvedPath: string): Promise<T> {
    // 默认使用模块加载器
    const result = await this.moduleLoader.load(resolvedPath);
    return result.module as T;
  }

  /**
   * 解析路径
   */
  protected resolvePath(itemPath: string): string {
    if (path.isAbsolute(itemPath)) {
      return itemPath;
    }
    return path.resolve(this.config.basePath!, itemPath);
  }

  /**
   * 按优先级排序
   */
  protected sortByPriority(items: LoadableItem[]): LoadableItem[] {
    return items.sort((a, b) => {
      const priorityA = a.priority ?? 0;
      const priorityB = b.priority ?? 0;
      return priorityB - priorityA; // 高优先级在前
    });
  }

  /**
   * 顺序加载
   */
  protected async loadSequential(items: LoadableItem[]): Promise<LoadResult<T>[]> {
    const results: LoadResult<T>[] = [];

    for (const item of items) {
      try {
        const result = await this.load(item);
        results.push(result);
      } catch (error) {
        this.logger?.error(`Failed to load item: ${item.id}`, error as Error);
        results.push({
          item,
          instance: null as any,
          loadTime: 0,
          status: 'failed',
          error: error as Error
        });
      }
    }

    return results;
  }

  /**
   * 并行加载
   */
  protected async loadParallel(items: LoadableItem[]): Promise<LoadResult<T>[]> {
    const chunks = this.chunkArray(items, this.config.maxParallel!);
    const results: LoadResult<T>[] = [];

    for (const chunk of chunks) {
      const chunkResults = await Promise.all(
        chunk.map(item => this.load(item).catch(error => ({
          item,
          instance: null as any,
          loadTime: 0,
          status: 'failed' as const,
          error: error as Error
        })))
      );
      results.push(...chunkResults);
    }

    return results;
  }

  /**
   * 加载依赖
   */
  protected async loadDependencies(dependencies: string[]): Promise<void> {
    for (const depId of dependencies) {
      if (!this.has(depId)) {
        this.logger?.warn(`Dependency ${depId} not loaded, attempting to load`);
        // 这里可以根据需要实现依赖的自动加载
      }
    }
  }

  /**
   * 重试加载
   */
  protected async retryLoad(item: LoadableItem, attempt: number): Promise<LoadResult<T>> {
    if (attempt >= this.config.retry.maxAttempts) {
      throw new Error(`Failed to load ${item.id} after ${attempt} attempts`);
    }

    this.logger?.info(`Retrying load: ${item.id} (attempt ${attempt + 1}/${this.config.retry.maxAttempts})`);

    await new Promise(resolve => setTimeout(resolve, this.config.retry.delay));

    try {
      return await this.load(item);
    } catch (error) {
      return await this.retryLoad(item, attempt + 1);
    }
  }

  /**
   * 数组分块
   */
  protected chunkArray<U>(array: U[], chunkSize: number): U[][] {
    const chunks: U[][] = [];
    for (let i = 0; i < array.length; i += chunkSize) {
      chunks.push(array.slice(i, i + chunkSize));
    }
    return chunks;
  }

  /**
   * 销毁加载器
   */
  async destroy(): Promise<void> {
    await this.unloadAll();
    await this.moduleLoader.destroy();
    this.removeAllListeners();
  }
}

/**
 * 加载器工厂
 */
export class LoaderFactory {
  private static loaders = new Map<string, CommonLoader>();

  /**
   * 创建加载器
   */
  static create<T = any>(name: string, config?: LoaderConfig, logger?: Logger): CommonLoader<T> {
    if (LoaderFactory.loaders.has(name)) {
      return LoaderFactory.loaders.get(name) as CommonLoader<T>;
    }

    const loader = new CommonLoader<T>(config, logger);
    LoaderFactory.loaders.set(name, loader);
    return loader;
  }

  /**
   * 获取加载器
   */
  static get<T = any>(name: string): CommonLoader<T> | null {
    return LoaderFactory.loaders.get(name) as CommonLoader<T> || null;
  }

  /**
   * 销毁加载器
   */
  static async destroy(name: string): Promise<void> {
    const loader = LoaderFactory.loaders.get(name);
    if (loader) {
      await loader.destroy();
      LoaderFactory.loaders.delete(name);
    }
  }

  /**
   * 销毁所有加载器
   */
  static async destroyAll(): Promise<void> {
    for (const [name] of LoaderFactory.loaders) {
      await LoaderFactory.destroy(name);
    }
  }
}

/**
 * 默认导出
 */
export default CommonLoader;
