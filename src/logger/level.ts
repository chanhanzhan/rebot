/**
 * 日志级别定义
 */

// 从 core/type.ts 导入 LogLevel 枚举
export { LogLevel } from '../core/type';

// 日志级别工具函数
export class LogLevelUtils {
  /**
   * 将字符串转换为 LogLevel 枚举
   * @param level 日志级别字符串
   * @returns LogLevel 枚举值
   */
  static fromString(level: string): LogLevel {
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
        return LogLevel.INFO; // 默认级别
    }
  }

  /**
   * 将 LogLevel 枚举转换为字符串
   * @param level LogLevel 枚举值
   * @returns 日志级别字符串
   */
  static toString(level: LogLevel): string {
    return LogLevel[level];
  }

  /**
   * 检查日志级别是否有效
   * @param level LogLevel 枚举值
   * @returns 是否有效
   */
  static isValid(level: LogLevel): boolean {
    return level >= LogLevel.TRACE && level <= LogLevel.FATAL;
  }

  /**
   * 比较两个日志级别
   * @param level1 日志级别1
   * @param level2 日志级别2
   * @returns 0: 相等, -1: level1 < level2, 1: level1 > level2
   */
  static compare(level1: LogLevel, level2: LogLevel): number {
    if (level1 === level2) return 0;
    return level1 < level2 ? -1 : 1;
  }
}

export default LogLevelUtils;