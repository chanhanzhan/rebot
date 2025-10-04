/**
 * 控制台适配器类型定义
 */

import { AdapterConfig } from '../../core/type';

/**
 * 控制台适配器配置
 */
export interface ConsoleAdapterConfig extends AdapterConfig {
  type: 'console';
  settings: ConsoleAdapterSettings;
}

/**
 * 控制台适配器设置
 */
export interface ConsoleAdapterSettings {
  // 基础设置
  prompt?: string;
  enableColors?: boolean;
  enableHistory?: boolean;
  historySize?: number;

  // 命令设置
  commandPrefix?: string;
  exitCommands?: string[];

  // 显示设置
  welcomeMessage?: string;
  showTimestamp?: boolean;
  timestampFormat?: string;

  // 输入设置
  enableAutoComplete?: boolean;
  autoCompleteCommands?: string[];

  // 连接设置
  autoReconnect?: boolean;
  reconnectInterval?: number;
  maxReconnectAttempts?: number;
  heartbeatInterval?: number;
  timeout?: number;
}

/**
 * 控制台输入事件
 */
export interface ConsoleInputEvent {
  input: string;
  timestamp: number;
  isCommand: boolean;
  command?: string;
  args?: string[];
}

/**
 * 控制台输出选项
 */
export interface ConsoleOutputOptions {
  color?: string;
  prefix?: string;
  timestamp?: boolean;
  newLine?: boolean;
}

/**
 * 控制台适配器状态
 */
export interface ConsoleAdapterState {
  isInputEnabled: boolean;
  isConnected: boolean;
  currentPrompt: string;
  historyCount: number;
  lastActivity: number;
}

/**
 * 控制台颜色常量
 */
export const ConsoleColors = {
  RESET: '\x1b[0m',
  BRIGHT: '\x1b[1m',
  DIM: '\x1b[2m',

  // 前景色
  BLACK: '\x1b[30m',
  RED: '\x1b[31m',
  GREEN: '\x1b[32m',
  YELLOW: '\x1b[33m',
  BLUE: '\x1b[34m',
  MAGENTA: '\x1b[35m',
  CYAN: '\x1b[36m',
  WHITE: '\x1b[37m',

  // 背景色
  BG_BLACK: '\x1b[40m',
  BG_RED: '\x1b[41m',
  BG_GREEN: '\x1b[42m',
  BG_YELLOW: '\x1b[43m',
  BG_BLUE: '\x1b[44m',
  BG_MAGENTA: '\x1b[45m',
  BG_CYAN: '\x1b[46m',
  BG_WHITE: '\x1b[47m'
} as const;

/**
 * 控制台适配器事件类型
 */
export type ConsoleAdapterEventType =
  | 'input'
  | 'command'
  | 'exit'
  | 'clear'
  | 'history'
  | 'error';

export default {
  ConsoleAdapterConfig,
  ConsoleAdapterSettings,
  ConsoleInputEvent,
  ConsoleOutputOptions,
  ConsoleAdapterState,
  ConsoleColors,
  ConsoleAdapterEventType
};