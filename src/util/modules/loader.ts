/**
 * 模块动态加载器
 * 提供动态加载和管理模块的功能
 */

import * as path from 'path';
import * as fs from 'fs/promises';
import * as fsSync from 'fs';
import { EventEmitter } from 'events';
import { FileUtils } from '../common';

/**
 * 模块元数据
 */
export interface ModuleMetadata {
  id: string;
  name: string;
  version: string;
  description?: string;
  main: string;
  dependencies?: Record<string, string>;
  exports?: string[];
  author?: string;
  license?: string;
}

/**
 * 模块加载选项
 */
export interface ModuleLoadOptions {
  cache?: boolean;
  reload?: boolean;
  hotReload?: boolean;
  validate?: boolean;
  sandbox?: boolean;
}

/**
 * 模块加载结果
 */
export interface ModuleLoadResult {
  module: any;
  metadata: ModuleMetadata;
  path: string;
  loadTime: number;
  cached: boolean;
}

/**
 * 模块加载器接口
 */
export interface IModuleLoader {
  load(modulePath: string, options?: ModuleLoadOptions): Promise<ModuleLoadResult>;
  unload(moduleId: string): Promise<void>;
  reload(moduleId: string): Promise<ModuleLoadResult>;
  get(moduleId: string): any;
  has(moduleId: string): boolean;
  list(): ModuleMetadata[];
}

/**
 * 模块加载器实现
 */
export class ModuleLoader extends EventEmitter implements IModuleLoader {
  private modules = new Map<string, ModuleLoadResult>();
  private watchers = new Map<string, fsSync.FSWatcher>();
  private loadingModules = new Set<string>();

  /**
   * 加载模块
   */
  async load(modulePath: string, options: ModuleLoadOptions = {}): Promise<ModuleLoadResult> {
    const {
      cache = true,
      reload = false,
      hotReload = false,
      validate = true,
      sandbox = false
    } = options;

    const startTime = Date.now();
    const resolvedPath = this.resolvePath(modulePath);
    const moduleId = this.getModuleId(resolvedPath);

    // 检查是否正在加载
    if (this.loadingModules.has(moduleId)) {
      throw new Error(`Module ${moduleId} is already being loaded`);
    }

    // 检查缓存
    if (cache && !reload && this.modules.has(moduleId)) {
      const cached = this.modules.get(moduleId)!;
      this.emit('module:cached', { moduleId, path: resolvedPath });
      return { ...cached, cached: true };
    }

    this.loadingModules.add(moduleId);

    try {
      // 检查模块是否存在
      if (!await FileUtils.exists(resolvedPath)) {
        throw new Error(`Module not found: ${resolvedPath}`);
      }

      // 读取模块元数据
      const metadata = await this.loadMetadata(resolvedPath);

      // 验证模块
      if (validate) {
        await this.validateModule(metadata, resolvedPath);
      }

      // 加载模块内容
      const module = sandbox 
        ? await this.loadInSandbox(resolvedPath)
        : await this.loadDirect(resolvedPath);

      const loadTime = Date.now() - startTime;

      const result: ModuleLoadResult = {
        module,
        metadata,
        path: resolvedPath,
        loadTime,
        cached: false
      };

      // 缓存模块
      if (cache) {
        this.modules.set(moduleId, result);
      }

      // 启用热重载
      if (hotReload) {
        await this.enableHotReload(moduleId, resolvedPath);
      }

      this.emit('module:loaded', {
        moduleId,
        metadata,
        loadTime
      });

      return result;

    } catch (error) {
      this.emit('module:error', {
        moduleId,
        error,
        path: resolvedPath
      });
      throw error;
    } finally {
      this.loadingModules.delete(moduleId);
    }
  }

  /**
   * 卸载模块
   */
  async unload(moduleId: string): Promise<void> {
    if (!this.modules.has(moduleId)) {
      throw new Error(`Module ${moduleId} is not loaded`);
    }

    const result = this.modules.get(moduleId)!;

    // 停止文件监听
    if (this.watchers.has(moduleId)) {
      this.watchers.get(moduleId)!.close();
      this.watchers.delete(moduleId);
    }

    // 执行模块清理
    if (result.module && typeof result.module.destroy === 'function') {
      await result.module.destroy();
    }

    // 删除模块缓存
    this.modules.delete(moduleId);

    // 清除 require 缓存
    const resolvedPath = require.resolve(result.path);
    delete require.cache[resolvedPath];

    this.emit('module:unloaded', { moduleId });
  }

  /**
   * 重新加载模块
   */
  async reload(moduleId: string): Promise<ModuleLoadResult> {
    if (!this.modules.has(moduleId)) {
      throw new Error(`Module ${moduleId} is not loaded`);
    }

    const oldResult = this.modules.get(moduleId)!;
    
    this.emit('module:reloading', { moduleId });

    try {
      // 卸载旧模块
      await this.unload(moduleId);

      // 加载新模块
      const newResult = await this.load(oldResult.path, { reload: true });

      this.emit('module:reloaded', {
        moduleId,
        oldVersion: oldResult.metadata.version,
        newVersion: newResult.metadata.version
      });

      return newResult;

    } catch (error) {
      // 重新加载失败，恢复旧模块
      this.modules.set(moduleId, oldResult);
      throw error;
    }
  }

  /**
   * 获取已加载的模块
   */
  get(moduleId: string): any {
    const result = this.modules.get(moduleId);
    return result ? result.module : null;
  }

  /**
   * 检查模块是否已加载
   */
  has(moduleId: string): boolean {
    return this.modules.has(moduleId);
  }

  /**
   * 列出所有已加载的模块
   */
  list(): ModuleMetadata[] {
    return Array.from(this.modules.values()).map(result => result.metadata);
  }

  /**
   * 获取模块信息
   */
  getInfo(moduleId: string): ModuleLoadResult | null {
    return this.modules.get(moduleId) || null;
  }

  /**
   * 清空所有模块
   */
  async clear(): Promise<void> {
    const moduleIds = Array.from(this.modules.keys());
    for (const moduleId of moduleIds) {
      await this.unload(moduleId);
    }
  }

  /**
   * 销毁加载器
   */
  async destroy(): Promise<void> {
    await this.clear();
    this.removeAllListeners();
  }

  // ==================== 私有方法 ====================

  /**
   * 解析模块路径
   */
  private resolvePath(modulePath: string): string {
    if (path.isAbsolute(modulePath)) {
      return modulePath;
    }
    return path.resolve(process.cwd(), modulePath);
  }

  /**
   * 获取模块 ID
   */
  private getModuleId(modulePath: string): string {
    return path.basename(modulePath, path.extname(modulePath));
  }

  /**
   * 加载模块元数据
   */
  private async loadMetadata(modulePath: string): Promise<ModuleMetadata> {
    const dir = path.dirname(modulePath);
    const packagePath = path.join(dir, 'package.json');

    // 尝试读取 package.json
    if (await FileUtils.exists(packagePath)) {
      const packageData = await FileUtils.readJSON(packagePath);
      return {
        id: packageData.name || this.getModuleId(modulePath),
        name: packageData.name || this.getModuleId(modulePath),
        version: packageData.version || '0.0.0',
        description: packageData.description,
        main: packageData.main || 'index.js',
        dependencies: packageData.dependencies || {},
        exports: packageData.exports,
        author: packageData.author,
        license: packageData.license
      };
    }

    // 使用默认元数据
    return {
      id: this.getModuleId(modulePath),
      name: this.getModuleId(modulePath),
      version: '0.0.0',
      main: path.basename(modulePath)
    };
  }

  /**
   * 验证模块
   */
  private async validateModule(metadata: ModuleMetadata, modulePath: string): Promise<void> {
    // 验证必需字段
    if (!metadata.id || !metadata.name || !metadata.version) {
      throw new Error('Invalid module metadata: missing required fields');
    }

    // 验证文件存在
    if (!await FileUtils.exists(modulePath)) {
      throw new Error(`Module file not found: ${modulePath}`);
    }

    // 验证依赖
    if (metadata.dependencies) {
      for (const [dep, version] of Object.entries(metadata.dependencies)) {
        try {
          require.resolve(dep);
        } catch {
          throw new Error(`Missing dependency: ${dep}@${version}`);
        }
      }
    }
  }

  /**
   * 直接加载模块
   */
  private async loadDirect(modulePath: string): Promise<any> {
    // 清除缓存以确保重新加载
    const resolvedPath = require.resolve(modulePath);
    delete require.cache[resolvedPath];

    // 动态导入模块
    const module = require(modulePath);
    return module.default || module;
  }

  /**
   * 在沙箱中加载模块
   */
  private async loadInSandbox(modulePath: string): Promise<any> {
    // 创建沙箱环境
    const sandbox = {
      require,
      module: { exports: {} },
      exports: {},
      __filename: modulePath,
      __dirname: path.dirname(modulePath),
      console,
      process: {
        env: process.env,
        cwd: process.cwd
      }
    };

    // 读取模块代码
    const code = await fs.readFile(modulePath, 'utf-8');

    // 在沙箱中执行
    const vm = require('vm');
    const script = new vm.Script(code, {
      filename: modulePath
    });

    const context = vm.createContext(sandbox);
    script.runInContext(context);

    return sandbox.module.exports || sandbox.exports;
  }

  /**
   * 启用热重载
   */
  private async enableHotReload(moduleId: string, modulePath: string): Promise<void> {
    if (this.watchers.has(moduleId)) {
      return;
    }

    const watcher = fsSync.watch(modulePath, async (eventType: string) => {
      if (eventType === 'change') {
        try {
          await this.reload(moduleId);
          this.emit('module:hot-reloaded', { moduleId });
        } catch (error) {
          this.emit('module:hot-reload-error', { moduleId, error });
        }
      }
    });

    this.watchers.set(moduleId, watcher);
  }
}

/**
 * 模块工厂
 */
export class ModuleFactory {
  private static loaders = new Map<string, ModuleLoader>();

  /**
   * 创建模块加载器
   */
  static createLoader(name: string = 'default'): ModuleLoader {
    if (!ModuleFactory.loaders.has(name)) {
      ModuleFactory.loaders.set(name, new ModuleLoader());
    }
    return ModuleFactory.loaders.get(name)!;
  }

  /**
   * 获取加载器
   */
  static getLoader(name: string = 'default'): ModuleLoader | null {
    return ModuleFactory.loaders.get(name) || null;
  }

  /**
   * 销毁加载器
   */
  static async destroyLoader(name: string): Promise<void> {
    const loader = ModuleFactory.loaders.get(name);
    if (loader) {
      await loader.destroy();
      ModuleFactory.loaders.delete(name);
    }
  }

  /**
   * 销毁所有加载器
   */
  static async destroyAll(): Promise<void> {
    for (const [name] of ModuleFactory.loaders) {
      await ModuleFactory.destroyLoader(name);
    }
  }
}

/**
 * 默认导出
 */
export default ModuleLoader;

