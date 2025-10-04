/**
 * 控制台适配器工具函数
 */

import { ConsoleColors, ConsoleOutputOptions, ConsoleInputEvent } from './types';
import { Message, MessageType, CommandMessage, TextMessage } from '../../core/type';

/**
 * 控制台颜色工具
 */
export class ConsoleColorUtils {
  /**
   * 应用颜色到文本
   */
  static colorize(text: string, color: string, enableColors: boolean = true): string {
    if (!enableColors) {
      return text;
    }

    const colorCode = this.getColorCode(color);
    return `${colorCode}${text}${ConsoleColors.RESET}`;
  }

  /**
   * 获取颜色代码
   */
  static getColorCode(color: string): string {
    const upperColor = color.toUpperCase();
    return (ConsoleColors as any)[upperColor] || ConsoleColors.WHITE;
  }

  /**
   * 创建彩色前缀
   */
  static createColoredPrefix(prefix: string, color: string, enableColors: boolean = true): string {
    return this.colorize(`[${prefix}]`, color, enableColors);
  }

  /**
   * 根据消息类型获取颜色
   */
  static getMessageTypeColor(messageType: MessageType): string {
    switch (messageType) {
      case MessageType.COMMAND:
        return 'CYAN';
      case MessageType.TEXT:
        return 'GREEN';
      case MessageType.SYSTEM:
        return 'YELLOW';
      case MessageType.IMAGE:
      case MessageType.AUDIO:
      case MessageType.VIDEO:
      case MessageType.FILE:
        return 'MAGENTA';
      default:
        return 'WHITE';
    }
  }

  /**
   * 创建错误文本
   */
  static createErrorText(text: string, enableColors: boolean = true): string {
    return this.colorize(text, 'RED', enableColors);
  }

  /**
   * 创建成功文本
   */
  static createSuccessText(text: string, enableColors: boolean = true): string {
    return this.colorize(text, 'GREEN', enableColors);
  }

  /**
   * 创建警告文本
   */
  static createWarningText(text: string, enableColors: boolean = true): string {
    return this.colorize(text, 'YELLOW', enableColors);
  }

  /**
   * 创建信息文本
   */
  static createInfoText(text: string, enableColors: boolean = true): string {
    return this.colorize(text, 'CYAN', enableColors);
  }
}

/**
 * 控制台格式化工具
 */
export class ConsoleFormatUtils {
  /**
   * 格式化时间戳
   */
  static formatTimestamp(timestamp: number, format: string = 'HH:mm:ss'): string {
    const date = new Date(timestamp);

    switch (format) {
      case 'HH:mm:ss':
        return date.toLocaleTimeString('zh-CN', { hour12: false });
      case 'HH:mm':
        return date.toLocaleTimeString('zh-CN', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit'
        });
      case 'full':
        return date.toLocaleString('zh-CN');
      case 'iso':
        return date.toISOString();
      default:
        return date.toLocaleTimeString('zh-CN', { hour12: false });
    }
  }

  /**
   * 格式化消息
   */
  static formatMessage(
    message: Message,
    options: ConsoleOutputOptions = {}
  ): string {
    const {
      color,
      prefix,
      timestamp = true,
      newLine = true
    } = options;

    let formattedMessage = '';

    // 添加时间戳
    if (timestamp) {
      const timestampStr = this.formatTimestamp(message.timestamp);
      formattedMessage += `${timestampStr} `;
    }

    // 添加前缀
    if (prefix) {
      formattedMessage += `${prefix} `;
    }

    // 添加消息内容
    formattedMessage += message.content;

    // 应用颜色
    if (color) {
      formattedMessage = ConsoleColorUtils.colorize(formattedMessage, color);
    }

    // 添加换行符
    if (newLine) {
      formattedMessage += '\n';
    }

    return formattedMessage;
  }

  /**
   * 格式化命令消息
   */
  static formatCommandMessage(
    message: CommandMessage,
    enableColors: boolean = true
  ): string {
    const prefix = ConsoleColorUtils.createColoredPrefix('CMD', 'CYAN', enableColors);
    const timestamp = this.formatTimestamp(message.timestamp);

    return `${prefix} ${timestamp} ${message.command} ${message.args.join(' ')}`;
  }

  /**
   * 格式化文本消息
   */
  static formatTextMessage(
    message: TextMessage,
    enableColors: boolean = true
  ): string {
    const prefix = ConsoleColorUtils.createColoredPrefix('MSG', 'GREEN', enableColors);
    const timestamp = this.formatTimestamp(message.timestamp);

    return `${prefix} ${timestamp} ${message.content}`;
  }

  /**
   * 格式化错误消息
   */
  static formatErrorMessage(
    error: Error,
    enableColors: boolean = true
  ): string {
    const prefix = ConsoleColorUtils.createColoredPrefix('ERROR', 'RED', enableColors);
    const timestamp = this.formatTimestamp(Date.now());

    return `${prefix} ${timestamp} ${error.message}`;
  }

  /**
   * 格式化系统消息
   */
  static formatSystemMessage(
    message: string,
    enableColors: boolean = true
  ): string {
    const prefix = ConsoleColorUtils.createColoredPrefix('SYS', 'YELLOW', enableColors);
    const timestamp = this.formatTimestamp(Date.now());

    return `${prefix} ${timestamp} ${message}`;
  }

  /**
   * 创建分隔线
   */
  static createSeparator(
    length: number = 50,
    char: string = '-',
    color?: string,
    enableColors: boolean = true
  ): string {
    const separator = char.repeat(length);
    return color ? ConsoleColorUtils.colorize(separator, color, enableColors) : separator;
  }

  /**
   * 创建标题
   */
  static createTitle(
    title: string,
    color: string = 'CYAN',
    enableColors: boolean = true
  ): string {
    const separator = this.createSeparator(title.length + 4, '=', color, enableColors);
    const coloredTitle = ConsoleColorUtils.colorize(`  ${title}  `, color, enableColors);

    return `${separator}\n${coloredTitle}\n${separator}`;
  }
}

/**
 * 控制台输入解析工具
 */
export class ConsoleInputParser {
  /**
   * 解析用户输入
   */
  static parseInput(
    input: string,
    commandPrefix: string = '/'
  ): ConsoleInputEvent {
    const trimmedInput = input.trim();
    const timestamp = Date.now();

    // 检查是否为命令
    if (trimmedInput.startsWith(commandPrefix)) {
      const commandPart = trimmedInput.slice(commandPrefix.length);
      const parts = this.splitCommand(commandPart);
      const command = parts[0];
      const args = parts.slice(1);

      return {
        input: trimmedInput,
        timestamp,
        isCommand: true,
        command,
        args
      };
    } else {
      return {
        input: trimmedInput,
        timestamp,
        isCommand: false
      };
    }
  }

  /**
   * 分割命令字符串
   */
  static splitCommand(commandStr: string): string[] {
    const parts: string[] = [];
    let current = '';
    let inQuotes = false;
    let quoteChar = '';

    for (let i = 0; i < commandStr.length; i++) {
      const char = commandStr[i];

      if ((char === '"' || char === "'") && !inQuotes) {
        inQuotes = true;
        quoteChar = char;
      } else if (char === quoteChar && inQuotes) {
        inQuotes = false;
        quoteChar = '';
      } else if (char === ' ' && !inQuotes) {
        if (current) {
          parts.push(current);
          current = '';
        }
      } else {
        current += char;
      }
    }

    if (current) {
      parts.push(current);
    }

    return parts;
  }

  /**
   * 验证命令名称
   */
  static isValidCommandName(command: string): boolean {
    return /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(command);
  }

  /**
   * 提取命令帮助信息
   */
  static extractHelpInfo(command: string): { command: string; description?: string } {
    // 简单的帮助信息提取，可以扩展
    const helpMap: Record<string, string> = {
      'help': '显示帮助信息',
      'status': '显示系统状态',
      'history': '显示命令历史',
      'clear': '清除屏幕',
      'exit': '退出程序',
      'quit': '退出程序',
      'q': '退出程序'
    };

    return {
      command,
      description: helpMap[command]
    };
  }
}

/**
 * 控制台自动完成工具
 */
export class ConsoleAutoCompleteUtils {
  /**
   * 获取自动完成建议
   */
  static getCompletions(
    input: string,
    availableCommands: string[],
    commandPrefix: string = '/'
  ): string[] {
    if (!input.startsWith(commandPrefix)) {
      return [];
    }

    const commandPart = input.slice(commandPrefix.length);
    const completions = availableCommands
      .filter(cmd => cmd.startsWith(commandPart))
      .map(cmd => commandPrefix + cmd);

    return completions;
  }

  /**
   * 获取最佳匹配
   */
  static getBestMatch(
    input: string,
    availableCommands: string[],
    commandPrefix: string = '/'
  ): string | null {
    const completions = this.getCompletions(input, availableCommands, commandPrefix);
    return completions.length > 0 ? completions[0] : null;
  }

  /**
   * 获取公共前缀
   */
  static getCommonPrefix(strings: string[]): string {
    if (strings.length === 0) return '';
    if (strings.length === 1) return strings[0];

    let prefix = strings[0];
    for (let i = 1; i < strings.length; i++) {
      while (strings[i].indexOf(prefix) !== 0) {
        prefix = prefix.substring(0, prefix.length - 1);
        if (prefix === '') return '';
      }
    }

    return prefix;
  }
}

/**
 * 控制台历史记录工具
 */
export class ConsoleHistoryUtils {
  /**
   * 添加到历史记录
   */
  static addToHistory(
    history: string[],
    input: string,
    maxSize: number = 100
  ): string[] {
    // 避免重复的连续条目
    if (history.length > 0 && history[history.length - 1] === input) {
      return history;
    }

    const newHistory = [...history, input];

    // 限制历史记录大小
    if (newHistory.length > maxSize) {
      return newHistory.slice(-maxSize);
    }

    return newHistory;
  }

  /**
   * 搜索历史记录
   */
  static searchHistory(
    history: string[],
    query: string
  ): string[] {
    return history.filter(item =>
      item.toLowerCase().includes(query.toLowerCase())
    );
  }

  /**
   * 获取历史记录统计
   */
  static getHistoryStats(history: string[]): {
    total: number;
    commands: number;
    messages: number;
    mostUsed: string[];
  } {
    const commandCount = history.filter(item => item.startsWith('/')).length;
    const messageCount = history.length - commandCount;

    // 统计最常用的命令
    const commandFreq: Record<string, number> = {};
    history
      .filter(item => item.startsWith('/'))
      .forEach(item => {
        const command = item.split(' ')[0];
        commandFreq[command] = (commandFreq[command] || 0) + 1;
      });

    const mostUsed = Object.entries(commandFreq)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([command]) => command);

    return {
      total: history.length,
      commands: commandCount,
      messages: messageCount,
      mostUsed
    };
  }
}

export default {
  ConsoleColorUtils,
  ConsoleFormatUtils,
  ConsoleInputParser,
  ConsoleAutoCompleteUtils,
  ConsoleHistoryUtils
};