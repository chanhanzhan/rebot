import { configManager } from './config';
import { EnhancedConfigManager, setGlobalConfigManager } from './enhanced-config';
import * as path from 'path';

/**
 * 配置加载器
 * 负责初始化配置管理器并加载配置
 */

let isConfigLoaded = false;
let enhancedConfigManager: EnhancedConfigManager | null = null;

/**
 * 转换配置格式
 * 将对象格式的adapters/plugins转换为数组格式
 */
function transformConfig(config: any): any {
  const transformed = { ...config };

  // 转换适配器配置：对象 -> 数组
  if (transformed.adapters && typeof transformed.adapters === 'object' && !Array.isArray(transformed.adapters)) {
    transformed.adapters = Object.entries(transformed.adapters).map(([id, adapterConfig]: [string, any]) => {
      const { enabled, ...restConfig } = adapterConfig;
      
      // 提取 settings 字段（如果存在）或将所有其他字段放入 settings
      let settings = adapterConfig.settings || {};
      
      // 如果没有显式的 settings 字段，将除了 enabled 外的所有字段作为 settings
      if (!adapterConfig.settings) {
        settings = restConfig;
      }
      
      return {
        id,
        type: id,
        enabled: enabled !== false, // 默认为 true
        settings
      };
    });
  }

  // 转换插件配置：对象 -> 数组（如果需要）
  if (transformed.plugins && typeof transformed.plugins === 'object' && !Array.isArray(transformed.plugins)) {
    // 跳过元数据字段（directory, autoLoad, hotReload等）
    const metadataFields = ['directory', 'autoLoad', 'hotReload', 'plugin_routes', 'post_message_format', 'enable_cors', 'cors_origin'];
    
    transformed.plugins = Object.entries(transformed.plugins)
      .filter(([id]) => !metadataFields.includes(id)) // 跳过元数据字段
      .map(([id, pluginConfig]: [string, any]) => {
        const { enabled, ...restConfig } = pluginConfig;
        
        // 提取 settings 字段（如果存在）或将所有其他字段放入 settings
        let settings = pluginConfig.settings || {};
        
        // 如果没有显式的 settings 字段，将除了 enabled 外的所有字段作为 settings
        if (!pluginConfig.settings) {
          settings = restConfig;
        }
        
        return {
          id,
          name: id,
          enabled: enabled !== false, // 默认为 true
          settings
        };
      });
  }

  return transformed;
}

/**
 * 加载配置
 * @param configPath 配置文件路径（可选）
 */
export async function loadConfig(configPath?: string): Promise<void> {
  if (isConfigLoaded) {
    console.log('配置已经加载，跳过重复加载');
    return;
  }

  try {
    // 使用增强配置管理器加载所有配置文件
    enhancedConfigManager = new EnhancedConfigManager({
      configDir: './config/config',
      defaultConfigDir: './config/default_config',
      enableWatch: false, // 在初始化时禁用监听
      enableEnvOverride: true,
      validateOnLoad: true
    });

    // 加载所有配置
    await enhancedConfigManager.loadAll();

    // 转换配置格式以兼容框架
    const allConfig = enhancedConfigManager.getAll();
    const transformedConfig = transformConfig(allConfig);
    
    // 同步到旧的 configManager 以保持兼容性
    (configManager as any).config = transformedConfig;

    // 设置为全局配置管理器
    setGlobalConfigManager(enhancedConfigManager);

    isConfigLoaded = true;
    console.log('配置加载器初始化完成');
  } catch (error) {
    console.error('配置加载失败:', error);
    throw error;
  }
}

/**
 * 获取配置管理器实例（兼容性）
 */
export function getConfigManager() {
  return enhancedConfigManager || configManager;
}

/**
 * 获取增强配置管理器
 */
export function getEnhancedConfigManager() {
  return enhancedConfigManager;
}

/**
 * 重新加载配置
 */
export async function reloadConfig(): Promise<void> {
  try {
    if (enhancedConfigManager) {
      await enhancedConfigManager.loadAll();
      // 转换并同步到旧的 configManager
      const allConfig = enhancedConfigManager.getAll();
      const transformedConfig = transformConfig(allConfig);
      (configManager as any).config = transformedConfig;
      console.log('配置重新加载成功');
    } else {
      await configManager.load();
      console.log('配置重新加载成功');
    }
  } catch (error) {
    console.error('配置重新加载失败:', error);
    throw error;
  }
}

// 在模块加载时自动初始化配置
// 注意：在实际应用中，可能需要根据具体情况决定是否自动初始化
// 如果需要手动控制初始化时机，可以注释掉以下代码
/*
(async () => {
  try {
    await loadConfig();
  } catch (error) {
    console.error('自动初始化配置失败:', error);
  }
})();
*/

export default {
  loadConfig,
  getConfigManager,
  getEnhancedConfigManager,
  reloadConfig
};