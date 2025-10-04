/**
 * 日志格式化器
 * 提供简洁美观的日志格式：时间 等级 消息 结果 耗时
 */

import { LogLevel } from '../core/type';

/**
 * 日志颜色配置 - 使用更鲜艳的颜色
 */
const COLORS = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  
  // 前景色 - 使用亮色版本
  black: '\x1b[30m',
  red: '\x1b[91m',        // 亮红色
  green: '\x1b[92m',      // 亮绿色
  yellow: '\x1b[93m',     // 亮黄色
  blue: '\x1b[94m',       // 亮蓝色
  magenta: '\x1b[95m',    // 亮洋红色
  cyan: '\x1b[96m',       // 亮青色
  white: '\x1b[97m',      // 亮白色
  gray: '\x1b[90m',       // 灰色
  
  // 原始颜色（用于特殊情况）
  darkRed: '\x1b[31m',
  darkGreen: '\x1b[32m',
  darkYellow: '\x1b[33m',
  darkBlue: '\x1b[34m',
  darkMagenta: '\x1b[35m',
  darkCyan: '\x1b[36m',
  
  // 背景色
  bgRed: '\x1b[41m',
  bgGreen: '\x1b[42m',
  bgYellow: '\x1b[43m',
  bgBlue: '\x1b[44m',
  bgMagenta: '\x1b[45m',
  bgCyan: '\x1b[46m',
};

/**
 * 日志级别对应的颜色和符号 - 使用更鲜艳的颜色
 */
const LEVEL_CONFIG = {
  0: { color: COLORS.gray, symbol: '·', name: 'TRACE' }, // TRACE - 灰色小点
  [LogLevel.DEBUG]: { color: COLORS.blue, symbol: '◉', name: 'DEBUG' }, // DEBUG - 亮蓝色双圆圈
  [LogLevel.INFO]: { color: COLORS.cyan, symbol: '●', name: 'INFO ' }, // INFO - 亮青色圆点
  [LogLevel.WARN]: { color: COLORS.yellow, symbol: '⚠', name: 'WARN ' }, // WARN - 亮黄色警告符
  [LogLevel.ERROR]: { color: COLORS.red, symbol: '✖', name: 'ERROR' }, // ERROR - 亮红色叉号
  [LogLevel.FATAL]: { color: COLORS.bright + COLORS.red + COLORS.bgRed, symbol: '☠', name: 'FATAL' }, // FATAL - 高亮红色+背景
};

/**
 * 格式化时间 - 使用更鲜艳的颜色
 */
function formatTime(timestamp: number = Date.now()): string {
  const date = new Date(timestamp);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${COLORS.magenta}${hours}:${minutes}:${seconds}${COLORS.dim}.${ms}${COLORS.reset}`;
}

/**
 * 格式化日志级别
 */
function formatLevel(level: LogLevel, enableColors: boolean = true): string {
  const config = LEVEL_CONFIG[level];
  if (!enableColors) {
    return `[${config.name}]`;
  }
  return `${config.color}${config.symbol} ${config.name}${COLORS.reset}`;
}

/**
 * 格式化耗时
 */
function formatDuration(ms: number, enableColors: boolean = true): string {
  let durationStr: string;
  let color = COLORS.green;

  if (ms < 10) {
    durationStr = `${ms.toFixed(2)}ms`;
  } else if (ms < 100) {
    durationStr = `${ms.toFixed(1)}ms`;
    color = COLORS.cyan;
  } else if (ms < 1000) {
    durationStr = `${ms.toFixed(0)}ms`;
    color = COLORS.yellow;
  } else {
    durationStr = `${(ms / 1000).toFixed(2)}s`;
    color = COLORS.red;
  }

  if (!enableColors) {
    return `(${durationStr})`;
  }
  return `${COLORS.dim}${color}${durationStr}${COLORS.reset}`;
}

/**
 * 格式化结果状态
 */
function formatResult(success: boolean, enableColors: boolean = true): string {
  if (!enableColors) {
    return success ? '[✓]' : '[✗]';
  }
  return success 
    ? `${COLORS.green}✓${COLORS.reset}` 
    : `${COLORS.red}✗${COLORS.reset}`;
}

/**
 * 格式化元数据 - 使用更鲜艳的颜色
 */
function formatMetadata(metadata?: Record<string, any>, enableColors: boolean = true): string {
  if (!metadata || Object.keys(metadata).length === 0) {
    return '';
  }

  const entries = Object.entries(metadata);
  const formattedEntries = entries.map(([key, value]) => {
    const keyStr = enableColors ? `${COLORS.yellow}${key}${COLORS.reset}` : key;
    let valueStr: string;

    if (typeof value === 'object') {
      valueStr = JSON.stringify(value);
    } else {
      valueStr = String(value);
    }

    if (enableColors) {
      // 根据值的类型使用不同颜色
      if (typeof value === 'number') {
        valueStr = `${COLORS.green}${valueStr}${COLORS.reset}`;
      } else if (typeof value === 'boolean') {
        valueStr = `${COLORS.magenta}${valueStr}${COLORS.reset}`;
      } else {
        valueStr = `${COLORS.cyan}${valueStr}${COLORS.reset}`;
      }
    }

    return `${keyStr}${COLORS.dim}=${COLORS.reset}${valueStr}`;
  });

  return `${COLORS.dim}[${formattedEntries.join(' ')}]${COLORS.reset}`;
}

/**
 * 简洁日志格式化
 * 格式：时间 等级 消息 [元数据] 结果 耗时
 */
export function formatLog(options: {
  level: LogLevel;
  message: string;
  metadata?: Record<string, any>;
  result?: { success: boolean; duration?: number };
  timestamp?: number;
  enableColors?: boolean;
  context?: string;
}): string {
  const {
    level,
    message,
    metadata,
    result,
    timestamp = Date.now(),
    enableColors = true,
    context
  } = options;

  const parts: string[] = [];

  // 时间
  parts.push(formatTime(timestamp));

  // 等级
  parts.push(formatLevel(level, enableColors));

  // 上下文（如果有）
  if (context) {
    const contextStr = enableColors 
      ? `${COLORS.dim}[${COLORS.blue}${context}${COLORS.dim}]${COLORS.reset}`
      : `[${context}]`;
    parts.push(contextStr);
  }

  // 消息
  parts.push(message);

  // 元数据（如果有）
  if (metadata && Object.keys(metadata).length > 0) {
    parts.push(formatMetadata(metadata, enableColors));
  }

  // 结果状态（如果有）
  if (result !== undefined) {
    parts.push(formatResult(result.success, enableColors));
    
    // 耗时（如果有）
    if (result.duration !== undefined) {
      parts.push(formatDuration(result.duration, enableColors));
    }
  }

  return parts.join(' ');
}

/**
 * 格式化错误信息
 */
export function formatError(error: Error, enableColors: boolean = true): string {
  const lines: string[] = [];

  // 错误类型和消息
  const errorType = enableColors 
    ? `${COLORS.red}${error.name}${COLORS.reset}` 
    : error.name;
  
  lines.push(`${errorType}: ${error.message}`);

  // 堆栈信息
  if (error.stack) {
    const stackLines = error.stack.split('\n').slice(1); // 跳过第一行（已显示）
    for (const line of stackLines) {
      const trimmed = line.trim();
      if (enableColors) {
        lines.push(`  ${COLORS.dim}${trimmed}${COLORS.reset}`);
      } else {
        lines.push(`  ${trimmed}`);
      }
    }
  }

  return lines.join('\n');
}

/**
 * 格式化进度信息
 */
export function formatProgress(options: {
  current: number;
  total: number;
  message?: string;
  enableColors?: boolean;
}): string {
  const { current, total, message, enableColors = true } = options;
  
  const percentage = Math.floor((current / total) * 100);
  const barLength = 20;
  const filledLength = Math.floor((current / total) * barLength);
  const emptyLength = barLength - filledLength;

  const filled = '█'.repeat(filledLength);
  const empty = '░'.repeat(emptyLength);

  let bar: string;
  if (enableColors) {
    bar = `${COLORS.green}${filled}${COLORS.dim}${empty}${COLORS.reset}`;
  } else {
    bar = `${filled}${empty}`;
  }

  const percentStr = `${String(percentage).padStart(3)}%`;
  const countStr = `${current}/${total}`;

  let result = `[${bar}] ${percentStr} ${countStr}`;
  if (message) {
    result += ` ${message}`;
  }

  return result;
}

/**
 * 格式化表格数据
 */
export function formatTable(data: Array<Record<string, any>>, enableColors: boolean = true): string {
  if (data.length === 0) {
    return '';
  }

  const keys = Object.keys(data[0]);
  const columnWidths = keys.map(key => {
    const maxValueWidth = Math.max(
      ...data.map(row => String(row[key]).length)
    );
    return Math.max(key.length, maxValueWidth) + 2;
  });

  const lines: string[] = [];

  // 表头
  const headerCells = keys.map((key, i) => 
    key.padEnd(columnWidths[i])
  );
  const header = enableColors
    ? `${COLORS.bright}${headerCells.join(' │ ')}${COLORS.reset}`
    : headerCells.join(' │ ');
  lines.push(header);

  // 分隔线
  const separator = columnWidths.map(width => '─'.repeat(width)).join('─┼─');
  lines.push(enableColors ? `${COLORS.dim}${separator}${COLORS.reset}` : separator);

  // 数据行
  for (const row of data) {
    const cells = keys.map((key, i) => 
      String(row[key]).padEnd(columnWidths[i])
    );
    lines.push(cells.join(' │ '));
  }

  return lines.join('\n');
}

/**
 * 简洁的加载动画符号
 */
export const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

/**
 * 创建加载动画
 */
export function createSpinner(message: string, enableColors: boolean = true): {
  update: (newMessage?: string) => void;
  stop: (finalMessage?: string) => void;
} {
  let frameIndex = 0;
  let interval: NodeJS.Timeout;

  const update = (newMessage?: string) => {
    const frame = SPINNER_FRAMES[frameIndex];
    const text = newMessage || message;
    const spinner = enableColors 
      ? `${COLORS.cyan}${frame}${COLORS.reset}` 
      : frame;
    
    process.stdout.write(`\r${spinner} ${text}  `);
    frameIndex = (frameIndex + 1) % SPINNER_FRAMES.length;
  };

  interval = setInterval(update, 80);

  const stop = (finalMessage?: string) => {
    clearInterval(interval);
    if (finalMessage) {
      const check = enableColors ? `${COLORS.green}✓${COLORS.reset}` : '✓';
      process.stdout.write(`\r${check} ${finalMessage}\n`);
    } else {
      process.stdout.write('\r\x1b[K'); // 清除行
    }
  };

  return { update, stop };
}

/**
 * 默认导出
 */
export default {
  formatLog,
  formatError,
  formatProgress,
  formatTable,
  formatDuration,
  formatResult,
  createSpinner,
  COLORS,
  SPINNER_FRAMES
};


