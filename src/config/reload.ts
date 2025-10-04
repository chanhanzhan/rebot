import { configManager } from './config';

/**
 * 配置重载模块
 * 提供手动触发配置重载的功能
 */

/**
 * 手动重载配置
 * @param callback 重载完成后的回调函数（可选）
 */
export async function reloadConfiguration(callback?: (success: boolean, error?: Error) => void): Promise<void> {
  try {
    console.log('开始重载配置...');

    // 重新加载配置
    await configManager.load();

    // 验证配置
    const isValid = configManager.validate();

    if (!isValid) {
      throw new Error('重载后的配置验证失败');
    }

    console.log('配置重载成功');

    // 执行回调函数
    if (callback) {
      callback(true);
    }
  } catch (error) {
    console.error('配置重载失败:', error);

    // 执行回调函数
    if (callback) {
      callback(false, error as Error);
    }

    throw error;
  }
}

/**
 * 获取当前配置状态
 */
export function getConfigStatus() {
  return {
    isLoaded: true, // 配置始终是加载的
    lastReload: new Date().toISOString(),
    configPath: (configManager as any).configPath
  };
}

/**
 * 监听配置变更事件
 * @param event 事件名称
 * @param listener 事件监听器
 */
export function onConfigChange(event: string, listener: (...args: any[]) => void) {
  configManager.on(event, listener);
}

export default {
  reloadConfiguration,
  getConfigStatus,
  onConfigChange
};