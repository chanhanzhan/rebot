/**
 * 适配器加载器
 * 负责动态加载和管理适配器模块
 */

import * as path from 'path';
import * as fs from 'fs/promises';
import {
  BaseAdapter,
  AdapterConfig,
  AdapterModule,
  AdapterModuleLoader,
  AdapterFactory,
  AdapterId,
  Logger,
  EventBus,
  AdapterError,
  DataScopeManager
} from '../core/type';
import { AbstractAdapter } from './base';
import { configManager } from '../config/config';
import { getLogger } from '../logger/loader';

/**
 * 适配器加载器实现
 */
export class AdapterLoader implements AdapterModuleLoader {
  private loadedModules = new Map<string, AdapterModule>();
  private loadedAdapters = new Map<AdapterId, BaseAdapter>();
  private logger: Logger;
  private eventBus?: EventBus;
  private dataScopeManager?: DataScopeManager;
  private adaptersPath: string;

  constructor(logger: Logger, eventBus?: EventBus, dataScopeManager?: DataScopeManager, adaptersPath = './src/adapter') {
    this.logger = logger.child('adapter-loader');
    this.eventBus = eventBus;
    this.dataScopeManager = dataScopeManager;
    this.adaptersPath = path.resolve(adaptersPath);
  }

  /**
   * 加载适配器模块
   */
  async loadModule(modulePath: string): Promise<AdapterModule> {
    try {
      this.logger.info('加载适配器模块', { modulePath });

      // 检查main.ts文件
      const mainPath = path.join(modulePath, 'main.ts');
      const mainExists = await this.fileExists(mainPath);

      if (!mainExists) {
        throw new Error(`适配器模块缺少main.ts文件: ${mainPath}`);
      }

      // 动态导入模块
      const moduleExports = await import(mainPath);

      if (!moduleExports.default || !moduleExports.default.factory) {
        throw new Error(`适配器模块格式错误: ${modulePath}`);
      }

      const adapterModule: AdapterModule = moduleExports.default;

      // 验证模块信息
      if (!this.validateModuleInfo(adapterModule)) {
        throw new Error(`适配器模块信息无效: ${modulePath}`);
      }

      // 缓存模块
      this.loadedModules.set(adapterModule.info.name, adapterModule);

      this.logger.info('适配器模块加载成功', {
        name: adapterModule.info.name,
        version: adapterModule.info.version,
        path: modulePath
      });

      return adapterModule;

    } catch (error) {
      this.logger.error('加载适配器模块失败', error as Error, { modulePath });
      throw error;
    }
  }

  /**
   * 卸载适配器模块
   */
  async unloadModule(moduleType: string): Promise<void> {
    try {
      this.logger.info(`卸载适配器模块`, { moduleType });

      // 停止所有使用此模块的适配器
      for (const [adapterId, adapter] of this.loadedAdapters) {
        if (adapter.type === moduleType) {
          await this.unloadAdapter(adapterId);
        }
      }

      // 移除模块缓存
      this.loadedModules.delete(moduleType);

      this.logger.info(`适配器模块卸载成功`, { moduleType });

    } catch (error) {
      this.logger.error(`卸载适配器模块失败`, error as Error, { moduleType });
      throw error;
    }
  }

  /**
   * 获取已加载的模块
   */
  getLoadedModules(): Map<string, AdapterModule> {
    return new Map(this.loadedModules);
  }

  /**
   * 检查模块是否已加载
   */
  isModuleLoaded(moduleType: string): boolean {
    return this.loadedModules.has(moduleType);
  }

  /**
   * 创建适配器实例
   */
  async createAdapter(config: AdapterConfig): Promise<BaseAdapter> {
    try {
      this.logger.info('创建适配器实例', { id: config.id, type: config.type });

      // 检查模块是否已加载
      let module = this.loadedModules.get(config.type);
      if (!module) {
        // 尝试自动加载模块
        const modulePath = path.join(this.adaptersPath, config.type);
        module = await this.loadModule(modulePath);
      }

      // 验证配置
      if (!module.factory.validateConfig(config)) {
        throw new AdapterError('适配器配置无效', config.id);
      }

      // 创建适配器实例
      const adapter = await module.factory.create(config, this.logger, this.eventBus, this.dataScopeManager);

      // 缓存适配器实例
      this.loadedAdapters.set(config.id, adapter);

      this.logger.info('适配器实例创建成功', { 
        id: config.id, 
        type: config.type,
        enabled: config.enabled
      });

      return adapter;

    } catch (error) {
      this.logger.error('创建适配器实例失败', error as Error, {
        id: config.id,
        type: config.type
      });
      throw error;
    }
  }

  /**
   * 卸载适配器实例
   */
  async unloadAdapter(adapterId: AdapterId): Promise<void> {
    try {
      this.logger.info(`卸载适配器实例`, { adapterId });

      const adapter = this.loadedAdapters.get(adapterId);
      if (!adapter) {
        this.logger.warn(`适配器实例不存在`, { adapterId });
        return;
      }

      // 停止并销毁适配器
      await adapter.stop();
      await adapter.destroy();

      // 移除缓存
      this.loadedAdapters.delete(adapterId);

      this.logger.info(`适配器实例卸载成功`, { adapterId });

    } catch (error) {
      this.logger.error(`卸载适配器实例失败`, error as Error, { adapterId });
      throw error;
    }
  }

  /**
   * 获取适配器实例
   */
  getAdapter(adapterId: AdapterId): BaseAdapter | null {
    return this.loadedAdapters.get(adapterId) || null;
  }

  /**
   * 获取所有适配器实例
   */
  getAllAdapters(): Map<AdapterId, BaseAdapter> {
    return new Map(this.loadedAdapters);
  }

  /**
   * 扫描并加载所有适配器模块
   */
  async loadAllAdapters(): Promise<void> {
    try {
      this.logger.info('扫描适配器目录', { path: this.adaptersPath });

      const adapterDirs = await this.getAdapterDirectories();
      this.logger.debug(`找到 ${adapterDirs.length} 个适配器目录`, {
        dirs: adapterDirs.map(d => path.basename(d))
      });

      const loadResults: { success: string[]; failed: Array<{ dir: string; error: string }> } = {
        success: [],
        failed: []
      };

      for (const dir of adapterDirs) {
        const dirName = path.basename(dir);
        try {
          this.logger.debug(`尝试加载适配器模块: ${dirName}`, { path: dir });
          await this.loadModule(dir);
          loadResults.success.push(dirName);
          this.logger.debug(`适配器模块加载成功: ${dirName}`);
        } catch (error) {
          const errorMsg = (error as Error).message;
          loadResults.failed.push({ dir: dirName, error: errorMsg });
          this.logger.warn('跳过无效适配器目录', { 
            dir: dirName, 
            error: errorMsg,
            stack: (error as Error).stack
          });
        }
      }

      this.logger.info('适配器模块扫描完成', {
        loaded: this.loadedModules.size,
        scanned: adapterDirs.length,
        success: loadResults.success,
        failed: loadResults.failed.length > 0 ? loadResults.failed : undefined
      });

      // 如果有失败的，显示详细信息
      if (loadResults.failed.length > 0) {
        this.logger.warn(`${loadResults.failed.length} 个适配器模块加载失败`, {
          details: loadResults.failed
        });
      }

    } catch (error) {
      this.logger.error('扫描适配器目录失败', error as Error, {
        path: this.adaptersPath
      });
      throw error;
    }
  }

  /**
   * 根据配置启动适配器
   */
  async startAdapters(configs: AdapterConfig[]): Promise<void> {
    for (const config of configs) {
      if (!config.enabled) {
        this.logger.debug('跳过禁用的适配器', { 
          id: config.id,
          type: config.type
        });
        continue;
      }

      try {
        const startTime = Date.now();
        const adapter = await this.createAdapter(config);
        await adapter.initialize();
        await adapter.start();
        const duration = Date.now() - startTime;

        this.logger.info('适配器启动成功', { 
          id: config.id,
          type: config.type,
          duration
        });

        // 检查是否需要自动登录
        if (config.autoLogin || config.settings?.autoLogin) {
          await this.performAutoLogin(adapter, config);
        }

      } catch (error) {
        this.logger.error('适配器启动失败', error as Error, { 
          id: config.id,
          type: config.type
        });
        // 继续启动其他适配器
      }
    }
  }

  /**
   * 执行适配器自动登录
   */
  private async performAutoLogin(adapter: BaseAdapter, config: AdapterConfig): Promise<void> {
    try {
      this.logger.info('执行自动登录', { id: config.id, type: config.type });

      // 检查适配器是否实现了 login 方法
      if (typeof (adapter as any).login === 'function') {
        const loginStart = Date.now();
        await (adapter as any).login();
        const loginDuration = Date.now() - loginStart;

        this.logger.info('自动登录成功', { 
          id: config.id, 
          type: config.type,
          duration: loginDuration
        });
      } else {
        this.logger.debug('适配器不支持自动登录', { 
          id: config.id, 
          type: config.type 
        });
      }

    } catch (error) {
      this.logger.error('自动登录失败', error as Error, { 
        id: config.id, 
        type: config.type 
      });
      // 不中断适配器运行
    }
  }

  /**
   * 停止所有适配器
   */
  async stopAllAdapters(): Promise<void> {
    const adapters = Array.from(this.loadedAdapters.values());

    await Promise.allSettled(
      adapters.map(async (adapter) => {
        try {
          await adapter.stop();
          await adapter.destroy();
        } catch (error) {
          this.logger.error(`停止适配器失败`, error as Error, { id: adapter.id });
        }
      })
    );

    this.loadedAdapters.clear();
    this.logger.info(`所有适配器已停止`);
  }

  /**
   * 自动启动所有已加载的适配器（容错模式）
   * 扫描并启动所有可用的适配器，失败时跳过该适配器继续运行
   */
  async autoStartAllAdapters(): Promise<{ started: string[]; failed: Array<{ id: string; error: string }> }> {
    const started: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];

    this.logger.info('开始自动启动所有适配器', {
      totalModules: this.loadedModules.size
    });

    for (const [moduleType, module] of this.loadedModules.entries()) {
      try {
        // 生成适配器ID
        const adapterId = `${moduleType}-auto-${Date.now()}`;
        
        // 创建默认配置
        const defaultConfig = module.factory.getDefaultConfig();
        const config: AdapterConfig = {
          id: adapterId,
          type: moduleType,
          enabled: true,
          settings: {
            ...defaultConfig?.settings,
            autoReconnect: true,
            reconnectInterval: 5000,
            maxReconnectAttempts: 3
          }
        };

        this.logger.info(`正在启动适配器: ${adapterId}`, { type: moduleType });

        // 创建、初始化并启动适配器
        const startTime = Date.now();
        const adapter = await this.createAdapter(config);
        
        // 使用超时保护
        const timeout = 30000; // 30秒超时
        await Promise.race([
          (async () => {
            await adapter.initialize();
            await adapter.start();
          })(),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error('适配器启动超时')), timeout)
          )
        ]);
        
        const duration = Date.now() - startTime;

        started.push(adapterId);
        this.logger.info(`适配器启动成功: ${adapterId}`, { duration });

        // 尝试自动登录（不阻塞）
        this.performAutoLogin(adapter, config).catch(loginError => {
          this.logger.warn(`适配器自动登录失败: ${adapterId}`, {
            error: (loginError as Error).message
          });
        });

      } catch (error) {
        const errorMsg = (error as Error).message;
        failed.push({ id: moduleType, error: errorMsg });
        
        this.logger.warn(`跳过无法启动的适配器: ${moduleType}`, {
          error: errorMsg,
          reason: '将继续启动其他适配器'
        });
        
        // 清理失败的适配器实例
        try {
          const failedAdapterId = Array.from(this.loadedAdapters.keys())
            .find(id => id.includes(moduleType));
          if (failedAdapterId) {
            await this.unloadAdapter(failedAdapterId);
          }
        } catch (cleanupError) {
          this.logger.debug('清理失败适配器时出错', cleanupError as Error);
        }
      }
    }

    // 输出启动总结
    this.logger.info('适配器自动启动完成', {
      total: this.loadedModules.size,
      started: started.length,
      failed: failed.length,
      successRate: `${((started.length / this.loadedModules.size) * 100).toFixed(1)}%`
    });

    if (failed.length > 0) {
      this.logger.warn('以下适配器启动失败', {
        failed: failed.map(f => `${f.id}: ${f.error}`)
      });
    }

    // 触发事件
    await this.eventBus?.emit('adapters:auto-start-complete', {
      started,
      failed,
      total: this.loadedModules.size
    });

    return { started, failed };
  }

  // ==================== 私有方法 ====================

  /**
   * 检查文件是否存在
   */
  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 获取适配器目录列表
   */
  private async getAdapterDirectories(): Promise<string[]> {
    try {
      const entries = await fs.readdir(this.adaptersPath, { withFileTypes: true });
      const directories: string[] = [];

      for (const entry of entries) {
        if (entry.isDirectory() && !entry.name.startsWith('.')) {
          const dirPath = path.join(this.adaptersPath, entry.name);
          const mainPath = path.join(dirPath, 'main.ts');

          if (await this.fileExists(mainPath)) {
            directories.push(dirPath);
          }
        }
      }

      return directories;

    } catch (error) {
      this.logger.warn(`读取适配器目录失败`, { error: (error as Error).message });
      return [];
    }
  }

  /**
   * 验证模块信息
   */
  private validateModuleInfo(module: AdapterModule): boolean {
    const { info, factory } = module;

    return !!(
      info &&
      info.name &&
      info.version &&
      info.description &&
      factory &&
      typeof factory.create === 'function' &&
      typeof factory.getType === 'function' &&
      typeof factory.validateConfig === 'function'
    );
  }
}

// 全局适配器加载器实例
let globalAdapterLoader: AdapterLoader | null = null;

/**
 * 初始化适配器加载器
 */
export function initializeAdapterLoader(logger: Logger, eventBus?: EventBus, dataScopeManager?: DataScopeManager): AdapterLoader {
  if (!globalAdapterLoader) {
    globalAdapterLoader = new AdapterLoader(logger, eventBus, dataScopeManager);
  }
  return globalAdapterLoader;
}

/**
 * 获取全局适配器加载器
 */
export function getAdapterLoader(): AdapterLoader {
  if (!globalAdapterLoader) {
    throw new Error('适配器加载器未初始化');
  }
  return globalAdapterLoader;
}

/**
 * 加载所有适配器（兼容旧接口）
 */
export async function loadAllAdapters(): Promise<void> {
  const loader = getAdapterLoader();
  await loader.loadAllAdapters();
}

export default AdapterLoader;