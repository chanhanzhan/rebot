import { logger, LoggerImpl, ConsoleTransport, FileTransport } from './logger';
import { LogLevel } from '../core/type';
import { configManager } from '../config/config';

/**
 * 日志加载器
 * 负责初始化和配置日志模块
 */

let isLoggerLoaded = false;

/**
 * 加载日志模块
 */
export async function loadLogger(): Promise<void> {
  if (isLoggerLoaded) {
    console.log('日志模块已加载，跳过重复加载');
    return;
  }

  try {
    console.log('开始加载日志模块...');

    // 从配置中获取日志级别
    const logLevelStr = configManager.get<string>('logger.level') || 'info';
    const logLevel = getLogLevelFromString(logLevelStr);
    logger.setLevel(logLevel);

    // 从配置中获取日志格式
    const logFormat = configManager.get<string>('logger.format') || 'simple';

    // 配置文件传输（如果需要）
    const logFilePath = configManager.get<string>('logger.file.path');
    if (logFilePath) {
      const fileTransport = new FileTransport(logFilePath);
      // 在实际实现中，这里需要初始化文件传输
      // await fileTransport.initialize();
      logger.addTransport(fileTransport);
    }

    isLoggerLoaded = true;
    console.log(`日志模块加载完成，当前级别: ${LogLevel[logLevel]}`);
  } catch (error) {
    console.error('日志模块加载失败:', error);
    throw error;
  }
}

/**
 * 获取日志记录器实例
 */
export function getLogger(): LoggerImpl {
  return logger;
}

/**
 * 重新加载日志配置
 */
export async function reloadLogger(): Promise<void> {
  try {
    // 从配置中获取新的日志级别
    const logLevelStr = configManager.get<string>('logger.level') || 'info';
    const logLevel = getLogLevelFromString(logLevelStr);
    logger.setLevel(logLevel);

    console.log(`日志配置已重新加载，当前级别: ${LogLevel[logLevel]}`);
  } catch (error) {
    console.error('重新加载日志配置失败:', error);
    throw error;
  }
}

/**
 * 将字符串转换为 LogLevel 枚举
 * @param level 日志级别字符串
 * @returns LogLevel 枚举值
 */
function getLogLevelFromString(level: string): LogLevel {
  switch (level.toLowerCase()) {
    case 'trace':
      return LogLevel.TRACE;
    case 'debug':
      return LogLevel.DEBUG;
    case 'info':
      return LogLevel.INFO;
    case 'warn':
    case 'warning':
      return LogLevel.WARN;
    case 'error':
      return LogLevel.ERROR;
    case 'fatal':
      return LogLevel.FATAL;
    default:
      return LogLevel.INFO;
  }
}

/**
 * 添加控制台传输
 */
export function addConsoleTransport(): void {
  logger.addTransport(new ConsoleTransport());
  console.log('已添加控制台日志传输');
}

/**
 * 添加文件传输
 * @param filePath 文件路径
 */
export function addFileTransport(filePath: string): void {
  const fileTransport = new FileTransport(filePath);
  logger.addTransport(fileTransport);
  console.log(`已添加文件日志传输: ${filePath}`);
}

/**
 * 检查日志模块是否已加载
 */
export function isLoaded(): boolean {
  return isLoggerLoaded;
}

export default {
  loadLogger,
  getLogger,
  reloadLogger,
  addConsoleTransport,
  addFileTransport,
  isLoaded
};