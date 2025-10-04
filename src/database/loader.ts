import { databaseManager } from './sqlite/db';
import { Logger } from '../core/type';

/**
 * 数据库加载器
 * 负责初始化和加载数据库模块
 */

let isDatabaseLoaded = false;

/**
 * 加载数据库模块
 * @param logger 日志记录器
 */
export async function loadDatabase(logger?: Logger): Promise<void> {
  if (isDatabaseLoaded) {
    console.log('数据库模块已加载，跳过重复加载');
    return;
  }

  try {
    console.log('开始加载数据库模块...');

    // 初始化数据库管理器
    await databaseManager.initialize(logger);

    isDatabaseLoaded = true;
    console.log('数据库模块加载完成');
  } catch (error) {
    console.error('数据库模块加载失败:', error);
    throw error;
  }
}

/**
 * 获取数据库管理器实例
 */
export function getDatabaseManager() {
  return databaseManager;
}

/**
 * 关闭数据库连接
 */
export async function closeDatabase(): Promise<void> {
  try {
    await databaseManager.close();
    isDatabaseLoaded = false;
    console.log('数据库连接已关闭');
  } catch (error) {
    console.error('关闭数据库连接失败:', error);
    throw error;
  }
}

/**
 * 检查数据库模块是否已加载
 */
export function isLoaded(): boolean {
  return isDatabaseLoaded;
}

/**
 * 获取数据库状态
 */
export function getDatabaseStatus() {
  return databaseManager.getStatus();
}

export default {
  loadDatabase,
  getDatabaseManager,
  closeDatabase,
  isLoaded,
  getDatabaseStatus
};