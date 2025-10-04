/**
 * 控制台适配器实现
 * 提供控制台交互功能
 */

import * as readline from 'readline';
import {
  AdapterConfig,
  AdapterId,
  Message,
  MessageType,
  TextMessage,
  CommandMessage,
  Logger,
  EventBus,
  DataScopeManager
} from '../../../core/type';
import { AbstractAdapter } from '../../base';

/**
 * 控制台适配器
 */
export class ConsoleAdapter extends AbstractAdapter {
  private readline?: readline.Interface;
  private history: string[] = [];
  private isInteractive = false;

  constructor(
    id: AdapterId,
    type: string,
    config: AdapterConfig,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ) {
    super(id, type, config, logger, eventBus, dataScopeManager);
  }

  // ==================== 生命周期实现 ====================

  /**
   * 初始化适配器
   */
  protected async onInitialize(): Promise<void> {
    this.logger.info('初始化控制台适配器');

    // 验证配置
    this.validateSettings();

    // 初始化历史记录
    this.history = [];

    this.logger.info('控制台适配器初始化完成');
  }

  /**
   * 连接适配器
   */
  protected async onConnect(): Promise<void> {
    this.logger.info('连接控制台适配器');

    // 创建 readline 接口
    this.readline = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: this.getPrompt(),
      historySize: this.config.settings.historySize || 100
    });

    // 设置事件监听器
    this.setupReadlineEvents();

    // 显示欢迎消息
    this.showWelcomeMessage();

    // 开始交互模式
    this.startInteractiveMode();

    this.logger.info('控制台适配器连接成功');
  }

  /**
   * 断开连接
   */
  protected async onDisconnect(): Promise<void> {
    this.logger.info('断开控制台适配器连接');

    if (this.readline) {
      // 暂停输入
      this.readline.pause();
      // 移除所有监听器
      this.readline.removeAllListeners();
      // 关闭readline
      this.readline.close();
      this.readline = undefined;
    }

    this.isInteractive = false;

    this.logger.info('控制台适配器连接已断开');
  }

  /**
   * 发送消息
   */
  protected async onSendMessage(message: Message): Promise<void> {
    if (!this.readline) {
      throw new Error('控制台适配器未连接');
    }

    const formattedMessage = this.formatOutputMessage(message);

    // 暂停输入，输出消息，然后恢复输入
    this.readline.pause();
    console.log(formattedMessage);
    this.readline.resume();
    this.readline.prompt();
  }

  /**
   * 销毁适配器
   */
  protected async onDestroy(): Promise<void> {
    this.logger.info('销毁控制台适配器');

    // 清理资源
    this.history = [];

    if (this.readline) {
      // 暂停输入
      this.readline.pause();
      // 移除所有监听器
      this.readline.removeAllListeners();
      // 关闭readline
      this.readline.close();
      this.readline = undefined;
    }

    this.isInteractive = false;

    this.logger.info('控制台适配器已销毁');
  }

  /**
   * 心跳检测
   */
  protected async onHeartbeat(): Promise<void> {
    // 控制台适配器不需要心跳检测
  }

  // ==================== 私有方法 ====================

  /**
   * 验证设置
   */
  private validateSettings(): void {
    const settings = this.config.settings;

    if (!settings.prompt) {
      settings.prompt = '> ';
    }

    if (!settings.welcomeMessage) {
      settings.welcomeMessage = '欢迎使用控制台适配器！';
    }

    if (!settings.exitCommands) {
      settings.exitCommands = ['exit', 'quit', 'q'];
    }

    if (!settings.historySize) {
      settings.historySize = 100;
    }
  }

  /**
   * 设置 readline 事件监听器
   */
  private setupReadlineEvents(): void {
    if (!this.readline) return;

    // 监听输入行
    this.readline.on('line', async (input: string) => {
      await this.handleInput(input.trim());
    });

    // 监听关闭事件
    this.readline.on('close', () => {
      this.logger.info('控制台输入已关闭');
      this.isInteractive = false;
    });

    // 监听 SIGINT (Ctrl+C)
    this.readline.on('SIGINT', () => {
      this.logger.info('接收到 SIGINT 信号');
      this.readline?.question('确定要退出吗? (y/n) ', (answer) => {
        if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
          this.readline?.close();
        } else {
          this.readline?.prompt();
        }
      });
    });
  }

  /**
   * 显示欢迎消息
   */
  private showWelcomeMessage(): void {
    const welcomeMessage = this.config.settings.welcomeMessage;
    if (welcomeMessage) {
      console.log(this.formatSystemMessage(welcomeMessage));
    }
  }

  /**
   * 开始交互模式
   */
  private startInteractiveMode(): void {
    if (!this.readline) return;

    this.isInteractive = true;
    this.readline.prompt();
  }

  /**
   * 处理用户输入
   */
  private async handleInput(input: string): Promise<void> {
    if (!input) {
      this.readline?.prompt();
      return;
    }

    // 添加到历史记录
    this.addToHistory(input);

    // 检查是否为退出命令
    if (this.isExitCommand(input)) {
      await this.handleExitCommand();
      return;
    }

    // 检查是否为内置命令
    if (await this.handleBuiltinCommand(input)) {
      this.readline?.prompt();
      return;
    }

    // 创建消息对象
    const message = this.createMessage(input);

    try {
      // 处理接收到的消息
      await this.handleReceivedMessage(message);
    } catch (error) {
      this.logger.error('处理输入消息失败', error as Error);
      console.log(this.formatErrorMessage(`处理消息失败: ${(error as Error).message}`));
    }

    this.readline?.prompt();
  }

  /**
   * 创建消息对象
   */
  private createMessage(input: string): Message {
    const messageId = this.generateMessageId();
    const timestamp = Date.now();
    const userId = 'console-user';

    // 检查是否为命令
    if (input.startsWith('/')) {
      const parts = input.slice(1).split(/\s+/);
      const command = parts[0];
      const args = parts.slice(1);

      return {
        id: messageId,
        timestamp,
        userId,
        content: input,
        type: MessageType.COMMAND,
        command,
        args,
        rawContent: input
      } as CommandMessage;
    } else {
      return {
        id: messageId,
        timestamp,
        userId,
        content: input,
        type: MessageType.TEXT
      } as TextMessage;
    }
  }

  /**
   * 生成消息ID
   */
  private generateMessageId(): string {
    return `console_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 检查是否为退出命令
   */
  private isExitCommand(input: string): boolean {
    const exitCommands = this.config.settings.exitCommands || ['exit', 'quit', 'q'];
    return exitCommands.includes(input.toLowerCase());
  }

  /**
   * 处理退出命令
   */
  private async handleExitCommand(): Promise<void> {
    console.log(this.formatSystemMessage('再见！'));
    this.readline?.close();
  }

  /**
   * 处理内置命令
   */
  private async handleBuiltinCommand(input: string): Promise<boolean> {
    const command = input.toLowerCase();

    switch (command) {
      case '/help':
        this.showHelp();
        return true;

      case '/history':
        this.showHistory();
        return true;

      case '/clear':
        console.clear();
        return true;

      case '/status':
        this.showStatus();
        return true;

      default:
        return false;
    }
  }

  /**
   * 显示帮助信息
   */
  private showHelp(): void {
    const helpText = `
可用命令:
  /help     - 显示此帮助信息
  /history  - 显示命令历史
  /clear    - 清屏
  /status   - 显示适配器状态
  exit      - 退出程序
  quit      - 退出程序
  q         - 退出程序

其他输入将作为消息发送给框架处理。
    `.trim();

    console.log(this.formatSystemMessage(helpText));
  }

  /**
   * 显示历史记录
   */
  private showHistory(): void {
    if (this.history.length === 0) {
      console.log(this.formatSystemMessage('暂无历史记录'));
      return;
    }

    console.log(this.formatSystemMessage('命令历史:'));
    this.history.forEach((item, index) => {
      console.log(`  ${index + 1}. ${item}`);
    });
  }

  /**
   * 显示状态信息
   */
  private showStatus(): void {
    const stats = this.getStats();
    const statusText = `
适配器状态:
  ID: ${this.id}
  类型: ${this.type}
  连接状态: ${stats.connectionStatus}
  运行时间: ${Math.floor(stats.uptime / 1000)}秒
  发送消息数: ${stats.messagesSent}
  接收消息数: ${stats.messagesReceived}
  错误数: ${stats.errors}
    `.trim();

    console.log(this.formatSystemMessage(statusText));
  }

  /**
   * 添加到历史记录
   */
  private addToHistory(input: string): void {
    this.history.push(input);

    // 限制历史记录大小
    const maxSize = this.config.settings.historySize || 100;
    if (this.history.length > maxSize) {
      this.history = this.history.slice(-maxSize);
    }
  }

  /**
   * 获取提示符
   */
  private getPrompt(): string {
    const prompt = this.config.settings.prompt || '> ';
    const showTimestamp = this.config.settings.showTimestamp;

    if (showTimestamp) {
      const timestamp = this.formatTimestamp();
      return `[${timestamp}] ${prompt}`;
    }

    return prompt;
  }

  /**
   * 格式化时间戳
   */
  private formatTimestamp(): string {
    const now = new Date();
    const format = this.config.settings.timestampFormat || 'HH:mm:ss';

    // 简单的时间格式化
    const hours = now.getHours().toString().padStart(2, '0');
    const minutes = now.getMinutes().toString().padStart(2, '0');
    const seconds = now.getSeconds().toString().padStart(2, '0');

    return format
      .replace('HH', hours)
      .replace('mm', minutes)
      .replace('ss', seconds);
  }

  /**
   * 格式化输出消息
   */
  private formatOutputMessage(message: Message): string {
    const timestamp = this.config.settings.showTimestamp ?
      `[${this.formatTimestamp()}] ` : '';

    const prefix = `${timestamp}[Bot]`;

    if (this.config.settings.colorOutput) {
      return `\x1b[32m${prefix}\x1b[0m ${message.content}`;
    }

    return `${prefix} ${message.content}`;
  }

  /**
   * 格式化系统消息
   */
  private formatSystemMessage(message: string): string {
    if (this.config.settings.colorOutput) {
      return `\x1b[36m[System]\x1b[0m ${message}`;
    }

    return `[System] ${message}`;
  }

  /**
   * 格式化错误消息
   */
  private formatErrorMessage(message: string): string {
    if (this.config.settings.colorOutput) {
      return `\x1b[31m[Error]\x1b[0m ${message}`;
    }

    return `[Error] ${message}`;
  }
}