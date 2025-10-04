import { EventEmitter } from 'events';
import * as path from 'path';
import * as fs from 'fs';

/**
 * 核心模块加载器
 * 负责加载和管理框架的核心模块
 */

interface ModuleInfo {
  name: string;
  path: string;
  loaded: boolean;
  module?: any;
}

class CoreModuleLoader extends EventEmitter {
  private modules: Map<string, ModuleInfo> = new Map();
  private initialized: boolean = false;

  /**
   * 注册核心模块
   * @param name 模块名称
   * @param modulePath 模块路径
   */
  registerModule(name: string, modulePath: string): void {
    this.modules.set(name, {
      name,
      path: modulePath,
      loaded: false
    });
    console.log(`核心模块已注册: ${name}`);
  }

  /**
   * 加载所有已注册的模块
   */
  async loadModules(): Promise<void> {
    if (this.initialized) {
      console.log('核心模块已初始化，跳过重复加载');
      return;
    }

    try {
      console.log('开始加载核心模块...');

      for (const [name, moduleInfo] of this.modules) {
        await this.loadModule(name, moduleInfo.path);
      }

      this.initialized = true;
      console.log('所有核心模块加载完成');
      this.emit('modulesLoaded');
    } catch (error) {
      console.error('核心模块加载失败:', error);
      throw error;
    }
  }

  /**
   * 加载单个模块
   * @param name 模块名称
   * @param modulePath 模块路径
   */
  private async loadModule(name: string, modulePath: string): Promise<void> {
    const moduleInfo = this.modules.get(name);
    if (!moduleInfo) {
      throw new Error(`未注册的模块: ${name}`);
    }

    if (moduleInfo.loaded) {
      console.log(`模块 ${name} 已加载，跳过重复加载`);
      return;
    }

    try {
      console.log(`正在加载模块: ${name}`);

      // 检查模块文件是否存在
      if (!fs.existsSync(modulePath)) {
        throw new Error(`模块文件不存在: ${modulePath}`);
      }

      // 动态导入模块
      const module = await import(modulePath);
      moduleInfo.module = module;
      moduleInfo.loaded = true;

      // 如果模块有初始化方法，执行初始化
      if (module.initialize && typeof module.initialize === 'function') {
        await module.initialize();
      }

      console.log(`模块加载成功: ${name}`);
      this.emit('moduleLoaded', { name, module });
    } catch (error) {
      console.error(`模块加载失败 ${name}:`, error);
      throw error;
    }
  }

  /**
   * 获取已加载的模块
   * @param name 模块名称
   */
  getModule<T>(name: string): T | null {
    const moduleInfo = this.modules.get(name);
    if (!moduleInfo || !moduleInfo.loaded) {
      return null;
    }
    return moduleInfo.module;
  }

  /**
   * 获取所有模块信息
   */
  getModulesInfo(): { name: string; loaded: boolean }[] {
    return Array.from(this.modules.values()).map(({ name, loaded }) => ({
      name,
      loaded
    }));
  }

  /**
   * 卸载模块
   * @param name 模块名称
   */
  async unloadModule(name: string): Promise<void> {
    const moduleInfo = this.modules.get(name);
    if (!moduleInfo) {
      throw new Error(`未注册的模块: ${name}`);
    }

    if (moduleInfo.loaded && moduleInfo.module) {
      // 如果模块有销毁方法，执行销毁
      if (moduleInfo.module.destroy && typeof moduleInfo.module.destroy === 'function') {
        await moduleInfo.module.destroy();
      }

      moduleInfo.module = undefined;
      moduleInfo.loaded = false;
      console.log(`模块已卸载: ${name}`);
      this.emit('moduleUnloaded', { name });
    }
  }

  /**
   * 重新加载模块
   * @param name 模块名称
   */
  async reloadModule(name: string): Promise<void> {
    await this.unloadModule(name);
    const moduleInfo = this.modules.get(name);
    if (moduleInfo) {
      await this.loadModule(name, moduleInfo.path);
    }
  }
}

// 导出单例
export const coreModuleLoader = new CoreModuleLoader();

// 默认注册核心模块
coreModuleLoader.registerModule('config', path.resolve(__dirname, '../config/loader.ts'));
coreModuleLoader.registerModule('database', path.resolve(__dirname, '../database/loader.ts'));
coreModuleLoader.registerModule('logger', path.resolve(__dirname, '../logger/loader.ts'));
coreModuleLoader.registerModule('adapter', path.resolve(__dirname, '../adapter/loader.ts'));
coreModuleLoader.registerModule('type', path.resolve(__dirname, '../types/loader.ts'));

export default coreModuleLoader;